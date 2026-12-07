// EC2 Dashboard, laid out like the real console's EC2 landing page: resource counts for the Region,
// launch, service health, zones, instance alarms, scheduled events and account attributes.
import React from 'react'
import ContentLayout from '@cloudscape-design/components/content-layout'
import Header from '@cloudscape-design/components/header'
import Container from '@cloudscape-design/components/container'
import Grid from '@cloudscape-design/components/grid'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import ButtonDropdown from '@cloudscape-design/components/button-dropdown'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Table from '@cloudscape-design/components/table'
import Spinner from '@cloudscape-design/components/spinner'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs'
import { aws, tagName, useData } from '../lib/kit.jsx'
import { status } from '../api.js'
import { useHelp } from '../shell.jsx'

const REGION = 'us-east-1'
const REGION_NAME = 'US East (N. Virginia)'
const count = (p) => p.then((x) => x).catch(() => null)

const notes = (
  <div>
    <h3>EC2 Dashboard</h3>
    <p>The landing page for EC2 in one Region: how many of each resource you have, where to launch, and account-wide settings.</p>
    <ul>
      <li>Everything here is <b>per Region</b>. Switch Region and the counts change.</li>
      <li><b>Default VPC</b>: every Region has one (a /16 with a public subnet per AZ) unless you deleted it.</li>
      <li><b>EBS encryption by default</b> is a per-Region account setting: new volumes and snapshot copies are encrypted with your chosen KMS key.</li>
      <li><b>Zone names</b> (us-east-1a) are shuffled per account; <b>Zone IDs</b> (use1-az1) are the same physical zone for everyone. Use Zone IDs to line up resources across accounts.</li>
      <li><b>Scheduled events</b>: AWS-planned reboots or retirements of the underlying host. Stop and start the instance to move it to new hardware.</li>
    </ul>
  </div>
)

async function load() {
  const [inst, asgs, caps, hosts, eips, keys, lbs, pgs, sgs, snaps, vols, azs, vpcs, ebsEnc, alarms, statuses, health, runner] = await Promise.all([
    aws('ec2', 'DescribeInstances').then((r) => (r.Reservations || []).flatMap((x) => x.Instances || [])),
    count(aws('autoscaling', 'DescribeAutoScalingGroups').then((r) => (r.AutoScalingGroups || []).length)),
    count(aws('ec2', 'DescribeCapacityReservations').then((r) => (r.CapacityReservations || []).filter((c) => c.State === 'active').length)),
    count(aws('ec2', 'DescribeHosts').then((r) => (r.Hosts || []).filter((h) => !/released/.test(h.State)).length)),
    count(aws('ec2', 'DescribeAddresses').then((r) => (r.Addresses || []).length)),
    count(aws('ec2', 'DescribeKeyPairs').then((r) => (r.KeyPairs || []).length)),
    count(aws('elbv2', 'DescribeLoadBalancers').then((r) => (r.LoadBalancers || []).length)),
    count(aws('ec2', 'DescribePlacementGroups').then((r) => (r.PlacementGroups || []).length)),
    count(aws('ec2', 'DescribeSecurityGroups').then((r) => (r.SecurityGroups || []).length)),
    count(aws('ec2', 'DescribeSnapshots', { OwnerIds: ['self'] }).then((r) => (r.Snapshots || []).length)),
    count(aws('ec2', 'DescribeVolumes').then((r) => (r.Volumes || []).length)),
    aws('ec2', 'DescribeAvailabilityZones').then((r) => r.AvailabilityZones || []).catch(() => []),
    aws('ec2', 'DescribeVpcs').then((r) => r.Vpcs || []).catch(() => []),
    aws('ec2', 'GetEbsEncryptionByDefault').then((r) => r.EbsEncryptionByDefault).catch(() => null),
    aws('cloudwatch', 'DescribeAlarms').then((r) => (r.MetricAlarms || []).filter((a) => (a.Dimensions || []).some((d) => d.Name === 'InstanceId'))).catch(() => []),
    aws('ec2', 'DescribeInstanceStatus', { IncludeAllInstances: true }).then((r) => r.InstanceStatuses || []).catch(() => []),
    status().catch(() => ({ ok: false })),
    fetch('/api/ec2-runner').then((r) => r.json()).catch(() => null)
  ])
  const live = inst.filter((i) => i.State?.Name !== 'terminated')
  const events = statuses.flatMap((s) => (s.Events || []).map((e) => ({ ...e, InstanceId: s.InstanceId })))
  return {
    resources: [
      { label: 'Instances (running)', value: inst.filter((i) => i.State?.Name === 'running').length, href: '#/ec2' },
      { label: 'Auto Scaling Groups', value: asgs, href: '#/asg' },
      { label: 'Capacity Reservations', value: caps },
      { label: 'Dedicated Hosts', value: hosts },
      { label: 'Elastic IPs', value: eips, href: '#/ec2/eips' },
      { label: 'Instances', value: live.length, href: '#/ec2' },
      { label: 'Key pairs', value: keys, href: '#/ec2/keys' },
      { label: 'Load balancers', value: lbs, href: '#/elb' },
      { label: 'Placement groups', value: pgs, href: '#/ec2/placement' },
      { label: 'Security groups', value: sgs, href: '#/vpc/sgs' },
      { label: 'Snapshots', value: snaps, href: '#/ec2/snapshots' },
      { label: 'Volumes', value: vols, href: '#/ec2/volumes' }
    ],
    azs,
    defaultVpc: vpcs.find((v) => v.IsDefault),
    ebsEnc,
    alarms: { alarm: alarms.filter((a) => a.StateValue === 'ALARM').length, ok: alarms.filter((a) => a.StateValue === 'OK').length, insufficient: alarms.filter((a) => a.StateValue === 'INSUFFICIENT_DATA').length },
    events,
    health,
    runner: runner && { online: runner.online, running: Object.values(runner.instances || {}).filter((x) => x.status === 'running').length, max: runner.maxRunning }
  }
}

function Resources({ d, reload }) {
  return (
    <Container header={<Header variant="h2" description={`You are using the following Amazon EC2 resources in the ${REGION_NAME} Region:`} actions={<Button iconName="refresh" ariaLabel="Refresh resources" onClick={reload} />}>Resources</Header>}>
      <ColumnLayout columns={3} variant="text-grid">
        {[0, 1, 2].map((col) => (
          <SpaceBetween key={col} size="s">
            {d.resources.slice(col * 4, col * 4 + 4).map((r) => (
              <div key={r.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                {r.href ? <Link href={r.href}>{r.label}</Link> : <Box>{r.label}</Box>}
                <Box fontWeight="bold">{r.value == null ? '-' : r.href ? <Link href={r.href}>{r.value}</Link> : r.value}</Box>
              </div>
            ))}
          </SpaceBetween>
        ))}
      </ColumnLayout>
    </Container>
  )
}

export default function Ec2Dashboard() {
  useHelp('Exam notes: EC2 Dashboard', notes)
  const { data: d, reload } = useData(load)
  if (!d) return <ContentLayout header={<Header variant="h1">EC2 Dashboard</Header>}><Spinner size="large" /></ContentLayout>

  return (
    <ContentLayout header={<Header variant="h1" description={`Region: ${REGION_NAME} (${REGION}) · local emulator`}>EC2 Dashboard</Header>}>
      <SpaceBetween size="l">
        <Resources d={d} reload={reload} />
        <Grid gridDefinition={[{ colspan: { default: 12, m: 8 } }, { colspan: { default: 12, m: 4 } }]}>
          <SpaceBetween size="l">
            <ColumnLayout columns={2}>
              <Container header={<Header variant="h2">Launch instance</Header>}>
                <SpaceBetween size="m">
                  <Box>To get started, launch an Amazon EC2 instance, which is a virtual server in the cloud.</Box>
                  <ButtonDropdown variant="primary" mainAction={{ text: 'Launch instance', href: '#/ec2/launch' }} items={[{ id: 'tpl', text: 'Launch instance from template', href: '#/ec2/templates' }]} ariaLabel="More launch options" />
                  <Box variant="small" color="text-body-secondary">Note: Your instances will launch in the {REGION_NAME} Region.</Box>
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2" description="Is the service you are using working?">Service health</Header>}>
                <KeyValuePairs columns={1} items={[
                  { label: 'Region', value: REGION_NAME },
                  { label: 'Status', value: d.health?.ok ? <StatusIndicator type="success">This service is operating normally</StatusIndicator> : <StatusIndicator type="error">The local emulator is not answering</StatusIndicator> }
                ]} />
              </Container>
            </ColumnLayout>
            <ColumnLayout columns={2}>
              <Container header={<Header variant="h2" description="Alarms on instance metrics.">Instance alarms</Header>}>
                <ColumnLayout columns={3} variant="text-grid">
                  <div><Box variant="awsui-key-label">In alarm</Box><Link href="#/cloudwatch/alarms" fontSize="heading-xl">{d.alarms.alarm}</Link></div>
                  <div><Box variant="awsui-key-label">OK</Box><Link href="#/cloudwatch/alarms" fontSize="heading-xl">{d.alarms.ok}</Link></div>
                  <div><Box variant="awsui-key-label">Insufficient data</Box><Link href="#/cloudwatch/alarms" fontSize="heading-xl">{d.alarms.insufficient}</Link></div>
                </ColumnLayout>
              </Container>
              <Container header={<Header variant="h2" description="Planned maintenance on the hosts under your instances.">Scheduled events</Header>}>
                {d.events.length ? (
                  <SpaceBetween size="xs">{d.events.map((e, i) => <Box key={i}><Link href={`#/ec2/${e.InstanceId}`}>{e.InstanceId}</Link>: {e.Code} {e.NotBefore ? `from ${new Date(e.NotBefore).toLocaleString()}` : ''}</Box>)}</SpaceBetween>
                ) : <Box color="text-body-secondary">No scheduled events</Box>}
              </Container>
            </ColumnLayout>
            <Table
              header={<Header variant="h2" counter={`(${d.azs.length})`} description="Zone names are mapped per account; Zone IDs are the same physical zone in every account.">Zones</Header>}
              items={d.azs} trackBy="ZoneName" variant="container"
              columnDefinitions={[
                { id: 'n', header: 'Zone name', cell: (z) => z.ZoneName },
                { id: 'i', header: 'Zone ID', cell: (z) => z.ZoneId || '-' },
                { id: 't', header: 'Type', cell: (z) => z.ZoneType || 'availability-zone' },
                { id: 's', header: 'State', cell: (z) => <StatusIndicator type={z.State === 'available' ? 'success' : 'warning'}>{z.State}</StatusIndicator> }
              ]}
              empty={<Box textAlign="center">No zones</Box>}
            />
          </SpaceBetween>
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Account attributes</Header>}>
              <KeyValuePairs columns={1} items={[
                { label: 'Default VPC', value: d.defaultVpc ? <Link href="#/vpc">{d.defaultVpc.VpcId}</Link> : 'None (deleted)' },
                { label: <Link href="#/ec2/settings">Data protection and security</Link>, value: d.ebsEnc == null ? '-' : d.ebsEnc ? <StatusIndicator type="success">EBS encryption by default: on</StatusIndicator> : <StatusIndicator type="stopped">EBS encryption by default: off</StatusIndicator> },
                { label: 'Zones', value: `${d.azs.length} in ${REGION}` },
                { label: 'EC2 Serial Console', value: 'Off (not in the emulator)' },
                { label: 'Default credit specification', value: 'T2: standard · T3/T3a/T4g: unlimited' }
              ]} />
            </Container>
            <Container header={<Header variant="h2" description="Instances tagged ec2-runner = on boot as real Linux machines on this laptop.">Real machines (EC2 runner)</Header>}>
              {d.runner?.online ? (
                <KeyValuePairs columns={1} items={[
                  { label: 'Runner', value: <StatusIndicator type="success">Running</StatusIndicator> },
                  { label: 'Machines running', value: `${d.runner.running} of ${d.runner.max} allowed` }
                ]} />
              ) : (
                <SpaceBetween size="xs">
                  <StatusIndicator type="stopped">Runner not running</StatusIndicator>
                  <Box variant="small">Start it in WSL: <Box variant="code">~/aws-practice-console/runner/start.sh</Box></Box>
                </SpaceBetween>
              )}
            </Container>
            <Container header={<Header variant="h2">Explore AWS</Header>}>
              <SpaceBetween size="s">
                <Link href="#/ec2/types">Instance types: pick the family that matches the bottleneck</Link>
                <Link href="#/ec2/templates">Launch templates: one place for AMI, type, network and user data</Link>
                <Link href="#/asg">Auto Scaling: keep the right number of instances running</Link>
                <Link external href="https://docs.aws.amazon.com/ec2/latest/userguide/concepts.html">Amazon EC2 User Guide</Link>
              </SpaceBetween>
            </Container>
          </SpaceBetween>
        </Grid>
      </SpaceBetween>
    </ContentLayout>
  )
}
