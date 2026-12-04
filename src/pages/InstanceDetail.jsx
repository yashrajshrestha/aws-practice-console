import React, { useCallback, useEffect, useState } from 'react'
import ContentLayout from '@cloudscape-design/components/content-layout'
import Header from '@cloudscape-design/components/header'
import Container from '@cloudscape-design/components/container'
import SpaceBetween from '@cloudscape-design/components/space-between'
import BreadcrumbGroup from '@cloudscape-design/components/breadcrumb-group'
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs'
import Tabs from '@cloudscape-design/components/tabs'
import Table from '@cloudscape-design/components/table'
import Button from '@cloudscape-design/components/button'
import ButtonDropdown from '@cloudscape-design/components/button-dropdown'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import Badge from '@cloudscape-design/components/badge'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Spinner from '@cloudscape-design/components/spinner'
import Toggle from '@cloudscape-design/components/toggle'
import { aws, tagName } from '../api.js'
import { useHelp, useNotify } from '../App.jsx'
import { explain, tableFor } from './Network.jsx'
import InstanceTerminal from './InstanceTerminal.jsx'

const STATE = { running: 'success', stopped: 'stopped', terminated: 'stopped', pending: 'in-progress', stopping: 'in-progress', 'shutting-down': 'in-progress' }

const notes = (
  <div>
    <h3>Ways to log in</h3>
    <ul>
      <li><b>EC2 Instance Connect</b>: SSH from the browser. Needs a <b>public IP</b> and a security group that allows <b>port 22</b>.</li>
      <li><b>Session Manager</b> (Systems Manager): no open ports, no SSH keys, no bastion. Needs the SSM agent, a role with <b>AmazonSSMManagedInstanceCore</b>, and a route to the SSM endpoints (internet, NAT or interface endpoints).</li>
      <li><b>EC2 Instance Connect Endpoint</b>: Instance Connect for private instances, without a public IP.</li>
    </ul>
    <h3>Instance metadata</h3>
    <p>At 169.254.169.254 an instance can read its own ID, IPs and temporary role credentials. <b>IMDSv2</b> requires a session token, which blocks many SSRF attacks.</p>
    <h3>Security groups</h3>
    <p>Stateful: if inbound is allowed, the reply is allowed automatically. Allow-only rules; no deny.</p>
  </div>
)

const ruleText = (r) => {
  const port = r.IpProtocol === '-1' ? 'All traffic' : r.FromPort === r.ToPort ? `${r.IpProtocol.toUpperCase()} ${r.FromPort}` : `${r.IpProtocol.toUpperCase()} ${r.FromPort}-${r.ToPort}`
  const from = [...(r.IpRanges || []).map((x) => x.CidrIp), ...(r.Ipv6Ranges || []).map((x) => x.CidrIpv6), ...(r.UserIdGroupPairs || []).map((x) => x.GroupId)].join(', ') || '-'
  return { port, from }
}
// Port open to an IP range (a rule that only names another security group does not let the internet in).
const allowsPort = (rules, port) =>
  rules.some(
    (r) =>
      ((r.IpRanges || []).length || (r.Ipv6Ranges || []).length) &&
      (r.IpProtocol === '-1' || ((r.IpProtocol === 'tcp' || r.IpProtocol === '6') && r.FromPort <= port && port <= r.ToPort))
  )

async function loadEverything(id) {
  const inst = (await aws('ec2', 'DescribeInstances', { InstanceIds: [id] })).Reservations?.[0]?.Instances?.[0]
  if (!inst) throw Object.assign(new Error(`Instance ${id} not found`), { name: 'NotFound' })
  const byVpc = [{ Name: 'vpc-id', Values: [inst.VpcId] }]
  const [subnets, vpcs, tables, groups, volumes, endpoints, profile] = await Promise.all([
    inst.SubnetId ? aws('ec2', 'DescribeSubnets', { SubnetIds: [inst.SubnetId] }).then((r) => r.Subnets) : [],
    inst.VpcId ? aws('ec2', 'DescribeVpcs', { VpcIds: [inst.VpcId] }).then((r) => r.Vpcs) : [],
    inst.VpcId ? aws('ec2', 'DescribeRouteTables', { Filters: byVpc }).then((r) => r.RouteTables) : [],
    (inst.SecurityGroups || []).length ? aws('ec2', 'DescribeSecurityGroups', { GroupIds: inst.SecurityGroups.map((g) => g.GroupId) }).then((r) => r.SecurityGroups) : [],
    aws('ec2', 'DescribeVolumes', { Filters: [{ Name: 'attachment.instance-id', Values: [id] }] }).then((r) => r.Volumes || []).catch(() => []),
    inst.VpcId ? aws('ec2', 'DescribeVpcEndpoints', { Filters: byVpc }).then((r) => r.VpcEndpoints || []).catch(() => []) : [],
    inst.IamInstanceProfile ? aws('iam', 'GetInstanceProfile', { InstanceProfileName: inst.IamInstanceProfile.Arn.split('/').pop() }).then((r) => r.InstanceProfile).catch(() => null) : null
  ])
  const subnet = subnets[0]
  const vpc = vpcs[0]
  const route = subnet ? explain(subnet, tables) : { kind: 'Private', why: 'No subnet' }
  const table = subnet ? tableFor(subnet, tables) : null
  // The real default VPC always has an internet gateway; the emulator's does not, so treat it as public.
  const publicSubnet = route.kind === 'Public' || !!vpc?.IsDefault
  const inbound = groups.flatMap((g) => g.IpPermissions || [])
  const net = {
    publicSubnet,
    defaultVpc: !!vpc?.IsDefault,
    hasPublicIp: !!inst.PublicIpAddress,
    nat: route.kind === 'Private (NAT)',
    internet: (publicSubnet && !!inst.PublicIpAddress) || route.kind === 'Private (NAT)',
    s3Endpoint: !!table?.Routes?.some((r) => r.GatewayId?.startsWith('vpce-')) || endpoints.some((e) => e.VpcEndpointType === 'Gateway' && /\.s3$/.test(e.ServiceName)),
    ssmEndpoints: ['ssm', 'ssmmessages', 'ec2messages'].every((s) => endpoints.some((e) => e.ServiceName?.endsWith(`.${s}`))),
    port22: allowsPort(inbound, 22),
    routeWhy: route.why,
    routeKind: vpc?.IsDefault && route.kind !== 'Public' ? 'Public (default VPC)' : route.kind
  }
  const role = profile?.Roles?.[0] || null
  return { inst, subnet, vpc, groups, volumes, net, role }
}

const RUNNER_STATUS = { running: 'success', starting: 'in-progress', waiting: 'pending', stopped: 'stopped', off: 'stopped', deleted: 'stopped', 'not run': 'warning', 'not created': 'stopped' }

// The EC2 runner (runner/ec2-runner.js) boots a real LXD container for instances tagged ec2-runner=on.
function RealMachine({ inst, onChange }) {
  const notify = useNotify()
  const [runner, setRunner] = useState(null)
  const [busy, setBusy] = useState(false)
  const id = inst.InstanceId
  const on = /^(on|true|yes)$/i.test(inst.Tags?.find((t) => t.Key === 'ec2-runner')?.Value || '')

  useEffect(() => {
    let alive = true
    const load = () => fetch('/api/ec2-runner').then((r) => r.json()).then((r) => alive && setRunner(r)).catch(() => {})
    load()
    const t = setInterval(load, 4000)
    return () => { alive = false; clearInterval(t) }
  }, [])

  async function toggle(checked) {
    setBusy(true)
    try {
      if (checked) await aws('ec2', 'CreateTags', { Resources: [id], Tags: [{ Key: 'ec2-runner', Value: 'on' }] })
      else await aws('ec2', 'DeleteTags', { Resources: [id], Tags: [{ Key: 'ec2-runner' }] })
      notify('success', checked ? `${id} will boot on this laptop in a few seconds.` : `${id} is back to settings only; its container is removed.`)
      onChange()
    } catch (e) {
      notify('error', e.message)
    }
    setBusy(false)
  }

  const r = runner?.instances?.[id]
  const status = !runner?.online ? 'runner offline' : r?.status || (on ? 'starting' : 'off')
  return (
    <Container
      header={
        <Header
          variant="h2"
          description="Boots a real Linux container on this laptop for this instance. User data runs, SSH works with the key pair, 169.254.169.254 answers, and the security group rules are enforced."
          actions={<Toggle checked={on} disabled={busy || inst.State?.Name === 'terminated'} onChange={({ detail }) => toggle(detail.checked)}>Run on this laptop</Toggle>}
        >
          Real machine (EC2 runner)
        </Header>
      }
    >
      {!runner?.online ? (
        <Box color="text-status-warning">
          The EC2 runner is not running{runner?.error ? `: ${runner.error}` : ''}. Start it in WSL: <Box variant="code">~/aws-practice-console/runner/start.sh</Box>
        </Box>
      ) : (
        <KeyValuePairs
          columns={3}
          items={[
            { label: 'Machine', value: <StatusIndicator type={RUNNER_STATUS[status] || 'info'}>{status}</StatusIndicator> },
            { label: 'Machine IP (on this laptop)', value: r?.ip || '-' },
            { label: 'SSH', value: r?.ssh ? <Box variant="code">{`ssh -i <your-private-key> ${r.ssh.replace('ssh ', '')}`}</Box> : r?.ip ? 'No key pair: SSH not possible (like AWS)' : '-' },
            { label: 'Security groups enforced', value: r?.firewall || '-' },
            { label: 'CPU (last minute)', value: r?.cpu ? `${r.cpu} · CloudWatch Runner/EC2` : '-' },
            { label: 'Note', value: r?.error ? <Box color="text-status-error">{r.error}</Box> : r?.note || (r?.userData ? 'User data runs at first boot (as root)' : '-') }
          ]}
        />
      )}
    </Container>
  )
}

export default function InstanceDetail({ id }) {
  const notify = useNotify()
  useHelp('Exam notes: connecting to EC2', notes)
  const [d, setD] = useState(null)
  const [missing, setMissing] = useState(false)
  const [tab, setTab] = useState('details')

  const load = useCallback(async () => {
    try {
      setD(await loadEverything(id))
    } catch (e) {
      if (e.name === 'NotFound' || /InvalidInstanceID/i.test(e.name + e.message)) setMissing(true)
      else notify('error', e.message)
    }
  }, [id, notify])

  useEffect(() => {
    load()
  }, [load])

  async function setState(action) {
    const command = { start: 'StartInstances', stop: 'StopInstances', reboot: 'RebootInstances', terminate: 'TerminateInstances' }[action]
    try {
      await aws('ec2', command, { InstanceIds: [id] })
      notify('success', `${command.replace('Instances', '')} requested for ${id}.`)
      load()
    } catch (e) {
      notify('error', e.message)
    }
  }

  const crumbs = <BreadcrumbGroup items={[{ text: 'EC2', href: '#/ec2' }, { text: 'Instances', href: '#/ec2' }, { text: id, href: `#/ec2/${id}` }]} />
  if (missing) return <SpaceBetween size="m">{crumbs}<Box variant="h2">Instance {id} was not found.</Box></SpaceBetween>
  if (!d) return <SpaceBetween size="m">{crumbs}<Spinner size="large" /></SpaceBetween>

  const { inst, subnet, vpc, groups, volumes, net, role } = d
  const state = inst.State?.Name
  const name = tagName(inst.Tags)

  return (
    <ContentLayout
      header={
        <SpaceBetween size="m">
          {crumbs}
          <Header
            variant="h1"
            description={`Instance summary for ${id}${name ? ` (${name})` : ''}`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={load} />
                <Button disabled={state !== 'running'} onClick={() => setTab('connect')}>Connect</Button>
                <ButtonDropdown
                  onItemClick={({ detail }) => setState(detail.id)}
                  items={[
                    { id: 'start', text: 'Start instance', disabled: state !== 'stopped' },
                    { id: 'stop', text: 'Stop instance', disabled: state !== 'running' },
                    { id: 'reboot', text: 'Reboot instance', disabled: state !== 'running' },
                    { id: 'terminate', text: 'Terminate instance', disabled: state === 'terminated' }
                  ]}
                >
                  Instance state
                </ButtonDropdown>
              </SpaceBetween>
            }
          >
            {name || id}
          </Header>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Instance summary</Header>}>
          <KeyValuePairs
            columns={3}
            items={[
              { label: 'Instance ID', value: inst.InstanceId },
              { label: 'Public IPv4 address', value: inst.PublicIpAddress || '-' },
              { label: 'Private IPv4 address', value: inst.PrivateIpAddress || '-' },
              { label: 'Instance state', value: <StatusIndicator type={STATE[state] || 'info'}>{state}</StatusIndicator> },
              { label: 'Instance type', value: inst.InstanceType },
              { label: 'Public DNS', value: inst.PublicDnsName || '-' },
              { label: 'VPC ID', value: <Link href="#/vpc">{vpc ? `${vpc.VpcId}${tagName(vpc.Tags) ? ` (${tagName(vpc.Tags)})` : ''}` : inst.VpcId || '-'}</Link> },
              { label: 'Subnet ID', value: <Link href="#/vpc">{subnet ? `${subnet.SubnetId}${tagName(subnet.Tags) ? ` (${tagName(subnet.Tags)})` : ''}` : inst.SubnetId || '-'}</Link> },
              { label: 'IAM role', value: role ? <Link href={`#/iam/roles/${encodeURIComponent(role.RoleName)}`}>{role.RoleName}</Link> : 'None' }
            ]}
          />
        </Container>

        <RealMachine inst={inst} onChange={load} />

        <Tabs
          activeTabId={tab}
          onChange={({ detail }) => setTab(detail.activeTabId)}
          tabs={[
            {
              id: 'details',
              label: 'Details',
              content: (
                <Container>
                  <KeyValuePairs
                    columns={3}
                    items={[
                      { label: 'AMI ID', value: inst.ImageId },
                      { label: 'Platform', value: inst.PlatformDetails || 'Linux/UNIX' },
                      { label: 'Architecture', value: inst.Architecture || '-' },
                      { label: 'Launch time', value: inst.LaunchTime ? new Date(inst.LaunchTime).toLocaleString() : '-' },
                      { label: 'Availability Zone', value: inst.Placement?.AvailabilityZone || '-' },
                      { label: 'Tenancy', value: inst.Placement?.Tenancy || 'default' },
                      { label: 'Private DNS', value: inst.PrivateDnsName || '-' },
                      { label: 'Monitoring', value: inst.Monitoring?.State === 'enabled' ? 'Detailed (1 minute)' : 'Basic (5 minutes)' },
                      { label: 'IMDS version', value: inst.MetadataOptions?.HttpTokens === 'required' ? 'IMDSv2 only (token required)' : 'IMDSv1 and v2 (token optional)' }
                    ]}
                  />
                </Container>
              )
            },
            {
              id: 'security',
              label: 'Security',
              content: (
                <SpaceBetween size="l">
                  <Container header={<Header variant="h2">Security details</Header>}>
                    <KeyValuePairs
                      columns={2}
                      items={[
                        { label: 'IAM role', value: role ? role.RoleName : 'None: aws commands on this server have no credentials' },
                        { label: 'Security groups', value: groups.map((g) => `${g.GroupId} (${g.GroupName})`).join(', ') || '-' }
                      ]}
                    />
                  </Container>
                  <Table
                    header={<Header counter={`(${groups.flatMap((g) => g.IpPermissions || []).length})`} description="Who may connect in. Replies are allowed automatically (stateful).">Inbound rules</Header>}
                    items={groups.flatMap((g) => (g.IpPermissions || []).map((r, i) => ({ key: `${g.GroupId}-${i}`, group: g.GroupId, ...ruleText(r) })))}
                    trackBy="key"
                    columnDefinitions={[
                      { id: 'group', header: 'Security group', cell: (r) => r.group },
                      { id: 'port', header: 'Port', cell: (r) => r.port },
                      { id: 'from', header: 'Source', cell: (r) => r.from }
                    ]}
                    empty={<Box textAlign="center">No inbound rules: nothing can connect in.</Box>}
                  />
                </SpaceBetween>
              )
            },
            {
              id: 'networking',
              label: 'Networking',
              content: (
                <Container header={<Header variant="h2">Networking details</Header>}>
                  <KeyValuePairs
                    columns={2}
                    items={[
                      { label: 'Subnet type', value: <Badge color={net.publicSubnet ? 'green' : net.nat ? 'blue' : 'grey'}>{net.routeKind}</Badge> },
                      { label: 'Why', value: net.defaultVpc && !/Public$/.test(net.routeKind) ? 'Default VPC: in real AWS its subnets route to an internet gateway.' : net.routeWhy },
                      { label: 'Outbound internet', value: <StatusIndicator type={net.internet ? 'success' : 'stopped'}>{net.internet ? (net.nat ? 'Yes, through a NAT gateway' : 'Yes, through the internet gateway') : 'No'}</StatusIndicator> },
                      { label: 'Private path to S3', value: <StatusIndicator type={net.s3Endpoint ? 'success' : 'stopped'}>{net.s3Endpoint ? 'Yes, S3 gateway endpoint' : 'No gateway endpoint'}</StatusIndicator> },
                      { label: 'Private IPv4', value: inst.PrivateIpAddress || '-' },
                      { label: 'Public IPv4', value: inst.PublicIpAddress || 'None' }
                    ]}
                  />
                </Container>
              )
            },
            {
              id: 'storage',
              label: 'Storage',
              content: (
                <Table
                  header={<Header description="EBS volumes stay in one Availability Zone.">Block devices</Header>}
                  items={(inst.BlockDeviceMappings || []).map((b) => ({ ...b, vol: volumes.find((v) => v.VolumeId === b.Ebs?.VolumeId) }))}
                  trackBy="DeviceName"
                  columnDefinitions={[
                    { id: 'vol', header: 'Volume ID', cell: (b) => b.Ebs?.VolumeId || '-' },
                    { id: 'dev', header: 'Device name', cell: (b) => b.DeviceName + (b.DeviceName === inst.RootDeviceName ? ' (root)' : '') },
                    { id: 'size', header: 'Size', cell: (b) => (b.vol?.Size ? `${b.vol.Size} GiB` : '-') },
                    { id: 'type', header: 'Type', cell: (b) => b.vol?.VolumeType || '-' },
                    { id: 'enc', header: 'Encrypted', cell: (b) => (b.vol ? (b.vol.Encrypted ? 'Yes' : 'No') : '-') },
                    { id: 'del', header: 'Delete on termination', cell: (b) => (b.Ebs?.DeleteOnTermination ? 'Yes' : 'No') }
                  ]}
                  empty={<Box textAlign="center">No block devices</Box>}
                />
              )
            },
            {
              id: 'tags',
              label: 'Tags',
              content: (
                <Table
                  items={inst.Tags || []}
                  trackBy="Key"
                  columnDefinitions={[
                    { id: 'k', header: 'Key', cell: (t) => t.Key },
                    { id: 'v', header: 'Value', cell: (t) => t.Value }
                  ]}
                  empty={<Box textAlign="center">No tags</Box>}
                />
              )
            },
            {
              id: 'connect',
              label: 'Connect',
              content: <InstanceTerminal key={inst.InstanceId + state} inst={inst} role={role} net={net} onChange={load} />
            }
          ]}
        />
      </SpaceBetween>
    </ContentLayout>
  )
}
