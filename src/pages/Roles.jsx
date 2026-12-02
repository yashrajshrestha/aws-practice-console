import React, { useCallback, useEffect, useState } from 'react'
import Table from '@cloudscape-design/components/table'
import Header from '@cloudscape-design/components/header'
import Button from '@cloudscape-design/components/button'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Modal from '@cloudscape-design/components/modal'
import Input from '@cloudscape-design/components/input'
import FormField from '@cloudscape-design/components/form-field'
import Alert from '@cloudscape-design/components/alert'
import TextFilter from '@cloudscape-design/components/text-filter'
import { aws } from '../api.js'
import { useHelp, useNotify } from '../App.jsx'
import { deleteRoleFully, roleNotes, trustedEntities } from './iam.jsx'

export default function Roles() {
  const notify = useNotify()
  useHelp('Exam notes: IAM roles', roleNotes)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState([])
  const [filter, setFilter] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setItems((await aws('iam', 'ListRoles')).Roles || [])
    } catch (e) {
      notify('error', e.message)
    }
    setLoading(false)
  }, [notify])

  useEffect(() => {
    load()
  }, [load])

  const role = selected[0]
  const shown = items.filter((r) => r.RoleName.toLowerCase().includes(filter.toLowerCase()))

  async function remove() {
    setBusy(true)
    try {
      await deleteRoleFully(role.RoleName)
      notify('success', `Deleted role ${role.RoleName}.`)
      setSelected([])
      setConfirm(false)
      load()
    } catch (e) {
      notify('error', e.message)
    }
    setBusy(false)
  }

  return (
    <>
      <Table
        variant="full-page"
        stickyHeader
        loading={loading}
        loadingText="Loading roles"
        items={shown}
        trackBy="RoleName"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        filter={<TextFilter filteringText={filter} filteringPlaceholder="Search roles" onChange={({ detail }) => setFilter(detail.filteringText)} />}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={`(${items.length})`}
            description="An IAM role is an identity with permissions that can be assumed by a person, an application or an AWS service. Roles have no long-term keys."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={load} />
                <Button disabled={!role} onClick={() => { setTyped(''); setConfirm(true) }}>Delete</Button>
                <Button variant="primary" href="#/iam/roles/create">Create role</Button>
              </SpaceBetween>
            }
          >
            Roles
          </Header>
        }
        columnDefinitions={[
          { id: 'name', header: 'Role name', cell: (r) => <Link href={`#/iam/roles/${encodeURIComponent(r.RoleName)}`}>{r.RoleName}</Link> },
          { id: 'trusted', header: 'Trusted entities', cell: (r) => trustedEntities(r.AssumeRolePolicyDocument).join(', ') || '-' },
          { id: 'desc', header: 'Description', cell: (r) => r.Description || '-' },
          { id: 'created', header: 'Created', cell: (r) => (r.CreateDate ? new Date(r.CreateDate).toLocaleString() : '-') }
        ]}
        empty={
          <Box textAlign="center" margin={{ vertical: 'l' }}>
            <SpaceBetween size="s">
              <b>No roles</b>
              <Button href="#/iam/roles/create">Create role</Button>
            </SpaceBetween>
          </Box>
        }
      />
      <Modal
        visible={confirm}
        onDismiss={() => setConfirm(false)}
        header={`Delete ${role?.RoleName}?`}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setConfirm(false)}>Cancel</Button>
              <Button variant="primary" loading={busy} disabled={typed !== role?.RoleName} onClick={remove}>Delete</Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <Alert type="warning">
            This detaches its policies, removes it from instance profiles and deletes it. Any EC2 instance using it
            loses those permissions.
          </Alert>
          <FormField label={`To confirm, type the role name: ${role?.RoleName}`}>
            <Input value={typed} onChange={({ detail }) => setTyped(detail.value)} />
          </FormField>
        </SpaceBetween>
      </Modal>
    </>
  )
}
