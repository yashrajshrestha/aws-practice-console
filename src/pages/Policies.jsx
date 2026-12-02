import React, { useCallback, useEffect, useState } from 'react'
import Table from '@cloudscape-design/components/table'
import Header from '@cloudscape-design/components/header'
import Button from '@cloudscape-design/components/button'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import SegmentedControl from '@cloudscape-design/components/segmented-control'
import TextFilter from '@cloudscape-design/components/text-filter'
import { aws } from '../api.js'
import { useHelp, useNotify } from '../App.jsx'
import { deletePolicyFully, policyNotes } from './iam.jsx'

export default function Policies() {
  const notify = useNotify()
  useHelp('Exam notes: IAM policies', policyNotes)
  const [scope, setScope] = useState('Local')
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState([])
  const [filter, setFilter] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await aws('iam', 'ListPolicies', { Scope: scope, MaxItems: 1000 })
      setItems((r.Policies || []).sort((a, b) => a.PolicyName.localeCompare(b.PolicyName)))
    } catch (e) {
      notify('error', e.message)
    }
    setLoading(false)
  }, [scope, notify])

  useEffect(() => {
    setSelected([])
    load()
  }, [load])

  async function remove() {
    const p = selected[0]
    if (!window.confirm(`Delete policy ${p.PolicyName}? It is detached from every role, user and group first.`)) return
    try {
      await deletePolicyFully(p.Arn)
      notify('success', `Deleted policy ${p.PolicyName}.`)
      setSelected([])
      load()
    } catch (e) {
      notify('error', e.message)
    }
  }

  const mine = scope === 'Local'
  const shown = items.filter((p) => p.PolicyName.toLowerCase().includes(filter.toLowerCase()))

  return (
    <Table
      variant="full-page"
      stickyHeader
      loading={loading}
      loadingText="Loading policies"
      items={shown}
      trackBy="Arn"
      selectionType={mine ? 'single' : undefined}
      selectedItems={selected}
      onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
      filter={
        <SpaceBetween direction="horizontal" size="s">
          <SegmentedControl
            selectedId={scope}
            onChange={({ detail }) => setScope(detail.selectedId)}
            options={[{ id: 'Local', text: 'Customer managed' }, { id: 'AWS', text: 'AWS managed' }]}
          />
          <TextFilter filteringText={filter} filteringPlaceholder="Search policies" onChange={({ detail }) => setFilter(detail.filteringText)} />
        </SpaceBetween>
      }
      header={
        <Header
          variant="awsui-h1-sticky"
          counter={`(${items.length})`}
          description="A policy is a JSON document that allows or denies actions on resources. Write your own and test it before you attach it."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={load} />
              <Button disabled={!selected.length} onClick={remove}>Delete</Button>
              <Button variant="primary" href="#/iam/policies/create">Create policy</Button>
            </SpaceBetween>
          }
        >
          Policies
        </Header>
      }
      columnDefinitions={[
        {
          id: 'name',
          header: 'Policy name',
          cell: (p) => (mine ? <Link href={`#/iam/policies/${encodeURIComponent(p.PolicyName)}`}>{p.PolicyName}</Link> : <Link href={`#/iam/policies/create?from=${encodeURIComponent(p.Arn)}`}>{p.PolicyName}</Link>)
        },
        { id: 'type', header: 'Type', cell: () => (mine ? 'Customer managed' : 'AWS managed') },
        { id: 'used', header: 'Attached entities', cell: (p) => p.AttachmentCount ?? 0 },
        { id: 'version', header: 'Default version', cell: (p) => p.DefaultVersionId || '-' }
      ]}
      empty={
        <Box textAlign="center" margin={{ vertical: 'l' }}>
          <SpaceBetween size="s">
            <b>No customer managed policies yet</b>
            <Button href="#/iam/policies/create">Create policy</Button>
          </SpaceBetween>
        </Box>
      }
    />
  )
}
