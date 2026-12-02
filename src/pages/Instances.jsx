import React, { useCallback, useEffect, useState } from 'react'
import Table from '@cloudscape-design/components/table'
import Header from '@cloudscape-design/components/header'
import Button from '@cloudscape-design/components/button'
import ButtonDropdown from '@cloudscape-design/components/button-dropdown'
import SpaceBetween from '@cloudscape-design/components/space-between'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import { aws, tagName } from '../api.js'
import { useHelp, useNotify } from '../App.jsx'

const STATE = { running: 'success', stopped: 'stopped', terminated: 'stopped', pending: 'in-progress', stopping: 'in-progress', 'shutting-down': 'in-progress' }

const ACTIONS = {
  start: { command: 'StartInstances', done: 'Started' },
  stop: { command: 'StopInstances', done: 'Stopped' },
  terminate: { command: 'TerminateInstances', done: 'Terminated' }
}

const notes = (
  <div>
    <h3>Stop vs terminate</h3>
    <p><b>Stop</b>: the server is off but kept. Its EBS disk stays, and you still pay for that disk. Start it again later.</p>
    <p><b>Terminate</b>: the server is deleted. By default its root disk is deleted too.</p>
    <h3>IP addresses</h3>
    <p>A <b>private IP</b> stays with the instance. A <b>public IP</b> changes after stop and start, unless you attach an <b>Elastic IP</b>.</p>
    <h3>No public IP?</h3>
    <p>That is normal in a private subnet. It reaches the internet through a <b>NAT gateway</b>, and S3 through a <b>gateway endpoint</b>.</p>
  </div>
)

export default function Instances() {
  const notify = useNotify()
  useHelp('Exam notes: EC2 instances', notes)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState([])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await aws('ec2', 'DescribeInstances')
      setItems(res.Reservations.flatMap((r) => r.Instances))
    } catch (e) {
      notify('error', e.message)
    }
    setLoading(false)
  }, [notify])

  useEffect(() => {
    load()
  }, [load])

  async function run(id) {
    const action = ACTIONS[id]
    const ids = selected.map((i) => i.InstanceId)
    try {
      await aws('ec2', action.command, { InstanceIds: ids })
      notify('success', `${action.done}: ${ids.join(', ')}`)
      setSelected([])
      load()
    } catch (e) {
      notify('error', e.message)
    }
  }

  const states = selected.map((i) => i.State?.Name)
  const none = selected.length === 0

  return (
    <Table
      variant="full-page"
      stickyHeader
      loading={loading}
      loadingText="Loading instances"
      items={items}
      trackBy="InstanceId"
      selectionType="multi"
      selectedItems={selected}
      onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
      header={
        <Header
          variant="awsui-h1-sticky"
          counter={`(${items.length})`}
          description="Virtual servers in the emulator."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={load} />
              <ButtonDropdown
                disabled={none}
                onItemClick={({ detail }) => run(detail.id)}
                items={[
                  { id: 'start', text: 'Start instance', disabled: !states.every((s) => s === 'stopped') },
                  { id: 'stop', text: 'Stop instance', disabled: !states.every((s) => s === 'running') },
                  { id: 'terminate', text: 'Terminate instance', disabled: states.some((s) => s === 'terminated') }
                ]}
              >
                Instance state
              </ButtonDropdown>
              <Button variant="primary" href="#/ec2/launch">Launch instance</Button>
            </SpaceBetween>
          }
        >
          Instances
        </Header>
      }
      columnDefinitions={[
        { id: 'name', header: 'Name', cell: (i) => tagName(i.Tags) || '-' },
        { id: 'id', header: 'Instance ID', cell: (i) => <Link href={`#/ec2/${i.InstanceId}`}>{i.InstanceId}</Link> },
        { id: 'state', header: 'State', cell: (i) => <StatusIndicator type={STATE[i.State?.Name] || 'info'}>{i.State?.Name}</StatusIndicator> },
        { id: 'type', header: 'Type', cell: (i) => i.InstanceType },
        { id: 'az', header: 'Availability Zone', cell: (i) => i.Placement?.AvailabilityZone || '-' },
        { id: 'private', header: 'Private IP', cell: (i) => i.PrivateIpAddress || '-' },
        { id: 'public', header: 'Public IP', cell: (i) => i.PublicIpAddress || '-' },
        { id: 'role', header: 'IAM role', cell: (i) => i.IamInstanceProfile?.Arn?.split('/').pop() || '-' }
      ]}
      empty={
        <Box textAlign="center" margin={{ vertical: 'l' }}>
          <SpaceBetween size="s">
            <b>No instances</b>
            <Box color="text-body-secondary">You have not launched a server yet.</Box>
            <Button href="#/ec2/launch">Launch instance</Button>
          </SpaceBetween>
        </Box>
      }
    />
  )
}
