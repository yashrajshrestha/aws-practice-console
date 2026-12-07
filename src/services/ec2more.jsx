// The rest of the real EC2 console's left menu: Global View, Events, Spot Requests, Savings Plans,
// Reserved Instances, Dedicated Hosts, Capacity Reservations, UltraServers, Capacity Manager,
// AMI Catalog, Lifecycle Manager, Network Interfaces, Trust Stores and Settings.
// Also exports EC2_NAV: the EC2-only side navigation, in the same order as the real console.
import React, { useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Badge from '@cloudscape-design/components/badge'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import Alert from '@cloudscape-design/components/alert'
import Table from '@cloudscape-design/components/table'
import Toggle from '@cloudscape-design/components/toggle'
import Select from '@cloudscape-design/components/select'
import ContentLayout from '@cloudscape-design/components/content-layout'
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import Tabs from '@cloudscape-design/components/tabs'
import Checkbox from '@cloudscape-design/components/checkbox'
import RadioGroup from '@cloudscape-design/components/radio-group'
import FormField from '@cloudscape-design/components/form-field'
import BreadcrumbGroup from '@cloudscape-design/components/breadcrumb-group'
import { useHelp, useNotify } from '../shell.jsx'
import { aws, tagName, fmtDate, State, ResourceTable, CreateForm, useData, loaders, crumbs } from '../lib/kit.jsx'

const errText = (e) => `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
const EC2 = ['EC2', '#/ec2/dashboard']
const NEW = <Badge color="green">New</Badge>
const TYPES = ['t3.micro', 't3.small', 't3.medium', 'm5.large', 'c5.large', 'r5.large'].map((t) => ({ value: t, label: t }))

// ---------------------------------------------------------------- side navigation (EC2 only)
export const EC2_NAV = [
  { type: 'link', text: 'Dashboard', href: '#/ec2/dashboard' },
  { type: 'link', text: 'AWS Global View', href: '#/ec2/global' },
  { type: 'link', text: 'Events', href: '#/ec2/events' },
  { type: 'section', text: 'Instances', items: [
    { type: 'link', text: 'Instances', href: '#/ec2' },
    { type: 'link', text: 'Instance Types', href: '#/ec2/types' },
    { type: 'link', text: 'Launch Templates', href: '#/ec2/templates' },
    { type: 'link', text: 'Spot Requests', href: '#/ec2/spot' },
    { type: 'link', text: 'Savings Plans', href: '#/ec2/savings-plans' },
    { type: 'link', text: 'Reserved Instances', href: '#/ec2/reserved' },
    { type: 'link', text: 'Dedicated Hosts', href: '#/ec2/hosts' },
    { type: 'link', text: 'Capacity Reservations', href: '#/ec2/capacity-reservations' },
    { type: 'link', text: 'UltraServers', href: '#/ec2/ultraservers', info: NEW },
    { type: 'link', text: 'Capacity Manager', href: '#/ec2/capacity-manager', info: NEW }
  ] },
  { type: 'section', text: 'Images', items: [
    { type: 'link', text: 'AMIs', href: '#/ec2/amis' },
    { type: 'link', text: 'AMI Catalog', href: '#/ec2/ami-catalog' }
  ] },
  { type: 'section', text: 'Elastic Block Store', items: [
    { type: 'link', text: 'Volumes', href: '#/ec2/volumes' },
    { type: 'link', text: 'Snapshots', href: '#/ec2/snapshots' },
    { type: 'link', text: 'Lifecycle Manager', href: '#/ec2/lifecycle' }
  ] },
  { type: 'section', text: 'Network & Security', items: [
    { type: 'link', text: 'Security Groups', href: '#/vpc/sgs' },
    { type: 'link', text: 'Elastic IPs', href: '#/ec2/eips' },
    { type: 'link', text: 'Placement Groups', href: '#/ec2/placement' },
    { type: 'link', text: 'Key Pairs', href: '#/ec2/keys' },
    { type: 'link', text: 'Network Interfaces', href: '#/ec2/enis' }
  ] },
  { type: 'section', text: 'Load Balancing', items: [
    { type: 'link', text: 'Load Balancers', href: '#/elb', info: NEW },
    { type: 'link', text: 'Target Groups', href: '#/elb/tg' },
    { type: 'link', text: 'Trust Stores', href: '#/elb/trust' }
  ] },
  { type: 'section', text: 'Auto Scaling', items: [
    { type: 'link', text: 'Auto Scaling Groups', href: '#/asg' }
  ] },
  { type: 'divider' },
  { type: 'link', text: 'Settings', href: '#/ec2/settings' },
  { type: 'divider' },
  { type: 'link', text: 'All services', href: '#/' }
]

// ---------------------------------------------------------------- AWS Global View
const globalNotes = { title: 'Exam notes: AWS Global View', body: <div><ul><li>One table of EC2 and VPC resources across <b>every Region</b>: find forgotten instances, unused Elastic IPs, default VPCs.</li><li>Most EC2 resources are <b>Regional</b> (instances, volumes, AMIs, security groups, key pairs). IAM, Route 53 and CloudFront are global.</li><li>Lock unused Regions with an <b>SCP</b> (aws:RequestedRegion) to stop surprise spend.</li></ul></div> }

function GlobalView() {
  useHelp(globalNotes.title, globalNotes.body)
  const { data, reload } = useData(async () => {
    const regions = ((await aws('ec2', 'DescribeRegions')).Regions || []).map((x) => x.RegionName).sort()
    return Promise.all(regions.map(async (rg) => {
      const n = (p) => p.catch(() => null)
      const [inst, vpcs, sgs, vols, eips] = await Promise.all([
        n(aws('ec2', 'DescribeInstances', {}, rg).then((x) => (x.Reservations || []).flatMap((y) => y.Instances || []).filter((i) => i.State?.Name !== 'terminated').length)),
        n(aws('ec2', 'DescribeVpcs', {}, rg).then((x) => (x.Vpcs || []).length)),
        n(aws('ec2', 'DescribeSecurityGroups', {}, rg).then((x) => (x.SecurityGroups || []).length)),
        // The emulator returns every volume and Elastic IP whatever the Region; count only this Region's.
        n(aws('ec2', 'DescribeVolumes', {}, rg).then((x) => (x.Volumes || []).filter((v) => (v.AvailabilityZone || '').startsWith(rg)).length)),
        n(aws('ec2', 'DescribeAddresses', {}, rg).then((x) => (x.Addresses || []).filter((a) => (a.NetworkBorderGroup || 'us-east-1') === rg).length))
      ])
      return { region: rg, inst, vpcs, sgs, vols, eips }
    }))
  })
  const rows = data || []
  const total = (k) => rows.reduce((a, x) => a + (x[k] || 0), 0)
  return (
    <ContentLayout header={<Header variant="h1" description="EC2 and VPC resources in every Region, in one place.">AWS Global View</Header>}>
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Resource summary</Header>}>
          <KeyValuePairs columns={5} items={[{ label: 'Regions', value: rows.length }, { label: 'Instances', value: total('inst') }, { label: 'VPCs', value: total('vpcs') }, { label: 'Security groups', value: total('sgs') }, { label: 'Volumes', value: total('vols') }]} />
        </Container>
        <Table
          header={<Header counter={`(${rows.length})`} actions={<Button iconName="refresh" ariaLabel="Refresh" onClick={reload} />}>Regions</Header>}
          loading={!data} loadingText="Asking every Region" items={rows} trackBy="region"
          columnDefinitions={[
            { id: 'r', header: 'Region', cell: (x) => (x.region === 'us-east-1' ? <b>{x.region} (this console)</b> : x.region) },
            { id: 'i', header: 'Instances', cell: (x) => (x.inst ? <b>{x.inst}</b> : x.inst ?? '-') },
            { id: 'v', header: 'VPCs', cell: (x) => x.vpcs ?? '-' },
            { id: 's', header: 'Security groups', cell: (x) => x.sgs ?? '-' },
            { id: 'vo', header: 'Volumes', cell: (x) => x.vols ?? '-' },
            { id: 'e', header: 'Elastic IPs', cell: (x) => x.eips ?? '-' }
          ]}
        />
      </SpaceBetween>
    </ContentLayout>
  )
}

// ---------------------------------------------------------------- Events
function Events() {
  useHelp('Exam notes: scheduled events', <div><ul><li>AWS schedules <b>instance-reboot</b>, <b>system-reboot</b>, <b>system-maintenance</b> and <b>instance-retirement</b> events when the host needs work or fails.</li><li>For retirement or degraded hardware: <b>stop and start</b> (not reboot) moves an EBS-backed instance to a new host.</li><li>Get notified with the AWS Health Dashboard / EventBridge (aws.health).</li></ul></div>)
  return (
    <ResourceTable
      title="Events" description="Scheduled events for your instances (reboots, maintenance, retirement)."
      load={async () => ((await aws('ec2', 'DescribeInstanceStatus', { IncludeAllInstances: true })).InstanceStatuses || []).flatMap((s) => (s.Events || []).map((e, i) => ({ ...e, id: `${s.InstanceId}-${i}`, InstanceId: s.InstanceId })))}
      trackBy="id" nameOf={(e) => e.id} selection={null}
      emptyText="No scheduled events. AWS creates these when a host needs maintenance."
      columns={[{ id: 'i', header: 'Instance', cell: (e) => <Link href={`#/ec2/${e.InstanceId}`}>{e.InstanceId}</Link> }, { id: 'c', header: 'Event type', cell: (e) => e.Code }, { id: 'd', header: 'Description', cell: (e) => e.Description }, { id: 's', header: 'Start', cell: (e) => fmtDate(e.NotBefore) }]}
    />
  )
}

// ---------------------------------------------------------------- Spot Requests
const spotNotes = { title: 'Exam notes: Spot', body: <div><ul><li>Spare capacity at up to <b>90% off</b>. AWS can take it back with a <b>2-minute warning</b> (instance metadata spot/instance-action, EventBridge).</li><li>Good for stateless, fault-tolerant, flexible work: batch, CI, big data, containers. Not for databases.</li><li>Use <b>Spot Fleet / EC2 Fleet / Auto Scaling mixed instances</b> with many instance types and the <b>price-capacity-optimized</b> strategy.</li><li>One-time vs persistent requests; interruption behaviour terminate, stop or hibernate.</li></ul></div> }

function SpotRequests() {
  useHelp(spotNotes.title, spotNotes.body)
  const { data: prices } = useData(async () => ((await aws('ec2', 'DescribeSpotPriceHistory', { InstanceTypes: ['t3.micro', 'm5.large', 'c5.large'], ProductDescriptions: ['Linux/UNIX'], MaxResults: 12 })).SpotPriceHistory || []).filter((p, i, a) => a.findIndex((q) => q.InstanceType === p.InstanceType && q.AvailabilityZone === p.AvailabilityZone) === i))
  return (
    <SpaceBetween size="l">
      <ResourceTable
        title="Spot Requests" description="Requests for spare EC2 capacity at a discount." help={spotNotes}
        load={async () => (await aws('ec2', 'DescribeSpotInstanceRequests')).SpotInstanceRequests || []}
        trackBy="SpotInstanceRequestId" nameOf={(s) => s.SpotInstanceRequestId} what="Spot request" deleteText="Cancel request"
        deleteWarning="Cancelling the request does not terminate an instance it already started."
        remove={(s) => aws('ec2', 'CancelSpotInstanceRequests', { SpotInstanceRequestIds: [s.SpotInstanceRequestId] })}
        createHref="#/ec2/spot/create" createText="Request Spot Instances"
        columns={[{ id: 'i', header: 'Request ID', cell: (s) => s.SpotInstanceRequestId }, { id: 's', header: 'State', cell: (s) => <State value={s.State} /> }, { id: 'c', header: 'Status', cell: (s) => s.Status?.Code || '-' }, { id: 't', header: 'Type', cell: (s) => s.Type }, { id: 'it', header: 'Instance type', cell: (s) => s.LaunchSpecification?.InstanceType }, { id: 'in', header: 'Instance', cell: (s) => (s.InstanceId ? <Link href={`#/ec2/${s.InstanceId}`}>{s.InstanceId}</Link> : '-') }, { id: 'p', header: 'Max price', cell: (s) => (s.SpotPrice ? `$${s.SpotPrice}` : 'On-Demand price') }, { id: 'd', header: 'Created', cell: (s) => fmtDate(s.CreateTime) }]}
      />
      <Table header={<Header variant="h2" description="Latest Spot price per type and Availability Zone (Linux).">Spot pricing</Header>} items={prices || []} loading={!prices} trackBy={(p) => `${p.InstanceType}${p.AvailabilityZone}`} columnDefinitions={[{ id: 't', header: 'Instance type', cell: (p) => p.InstanceType }, { id: 'z', header: 'Availability Zone', cell: (p) => p.AvailabilityZone }, { id: 'p', header: 'Price per hour', cell: (p) => `$${Number(p.SpotPrice).toFixed(4)}` }, { id: 'd', header: 'Since', cell: (p) => fmtDate(p.Timestamp) }]} />
    </SpaceBetween>
  )
}

function CreateSpot() {
  return (
    <CreateForm
      crumbs={crumbs(EC2, ['Spot Requests', '#/ec2/spot'], ['Request', '#/ec2/spot/create'])} title="Request Spot Instances" help={spotNotes} successText="Spot request submitted."
      sections={[{ title: 'Request', fields: [
        { id: 'ami', label: 'AMI', type: 'select', required: true, loadOptions: async () => ((await aws('ec2', 'DescribeImages', { Owners: ['amazon'] })).Images || []).slice(0, 20).map((i) => ({ value: i.ImageId, label: i.Name || i.ImageId, description: i.ImageId })) },
        { id: 'type', label: 'Instance type', type: 'select', default: 't3.micro', options: TYPES },
        { id: 'count', label: 'Number of instances', type: 'number', default: 1 },
        { id: 'kind', label: 'Request type', type: 'radio', default: 'one-time', options: [{ value: 'one-time', label: 'One-time', description: 'Ends when the instance is interrupted.' }, { value: 'persistent', label: 'Persistent', description: 'Asks again after an interruption.' }] },
        { id: 'price', label: 'Maximum price per hour (optional)', placeholder: 'Leave empty for the On-Demand price (recommended)' }
      ] }]}
      submitText="Request"
      onSubmit={async (v) => {
        await aws('ec2', 'RequestSpotInstances', { InstanceCount: Number(v.count) || 1, Type: v.kind, ...(v.price ? { SpotPrice: String(v.price) } : {}), LaunchSpecification: { ImageId: v.ami, InstanceType: v.type } })
        return '#/ec2/spot'
      }}
    />
  )
}

// ---------------------------------------------------------------- Savings Plans and Reserved Instances
const ritNotes = { title: 'Exam notes: Savings Plans and Reserved Instances', body: <div><ul><li>Commit for <b>1 or 3 years</b> to save up to 72%. All upfront saves most, no upfront least.</li><li><b>Compute Savings Plans</b>: $/hour commitment for any Region, family, size, OS, tenancy; also Fargate and Lambda. Most flexible.</li><li><b>EC2 Instance Savings Plans</b>: one family in one Region, bigger discount.</li><li><b>Reserved Instances</b>: Standard (bigger discount, can sell on the Marketplace) vs Convertible (can change family). Zonal RIs also <b>reserve capacity</b>; Regional RIs do not.</li><li>Need guaranteed capacity without a term? <b>On-Demand Capacity Reservations</b>.</li></ul></div> }

function SavingsPlans() {
  useHelp(ritNotes.title, ritNotes.body)
  return (
    <SpaceBetween size="l">
      <ResourceTable
        title="Savings Plans" description="Commitments of $ per hour for 1 or 3 years." help={ritNotes} selection={null}
        load={async () => (await aws('savingsplans', 'DescribeSavingsPlans', {})).savingsPlans || []}
        trackBy="savingsPlanId" nameOf={(s) => s.savingsPlanId}
        emptyText="No Savings Plans. Buying one is a real 1-3 year commitment, so this console only lists them."
        columns={[{ id: 'i', header: 'ID', cell: (s) => s.savingsPlanId }, { id: 't', header: 'Type', cell: (s) => s.savingsPlanType }, { id: 's', header: 'State', cell: (s) => <State value={s.state} /> }, { id: 'c', header: 'Commitment', cell: (s) => `$${s.commitment}/h` }, { id: 'e', header: 'Ends', cell: (s) => s.end }]}
      />
    </SpaceBetween>
  )
}

function ReservedInstances() {
  useHelp(ritNotes.title, ritNotes.body)
  return (
    <ResourceTable
      title="Reserved Instances" description="1 or 3 year reservations of an instance type." help={ritNotes} selection={null}
      load={async () => (await aws('ec2', 'DescribeReservedInstances')).ReservedInstances || []}
      trackBy="ReservedInstancesId" nameOf={(x) => x.ReservedInstancesId} createHref="#/ec2/reserved/purchase" createText="Purchase Reserved Instances"
      columns={[{ id: 'i', header: 'ID', cell: (x) => x.ReservedInstancesId }, { id: 't', header: 'Instance type', cell: (x) => x.InstanceType }, { id: 's', header: 'State', cell: (x) => <State value={x.State} /> }, { id: 'c', header: 'Count', cell: (x) => x.InstanceCount }, { id: 'o', header: 'Offering', cell: (x) => `${x.OfferingClass || ''} · ${x.OfferingType || ''}` }, { id: 'sc', header: 'Scope', cell: (x) => (x.Scope === 'Availability Zone' ? `Zonal (${x.AvailabilityZone}): reserves capacity` : 'Regional') }, { id: 'e', header: 'Ends', cell: (x) => fmtDate(x.End) }]}
    />
  )
}

function PurchaseRi() {
  return (
    <CreateForm
      crumbs={crumbs(EC2, ['Reserved Instances', '#/ec2/reserved'], ['Purchase', '#/ec2/reserved/purchase'])} title="Purchase Reserved Instances" help={ritNotes} successText="Reserved Instance purchased (in the emulator only: nothing is charged)."
      info={<Alert type="info">This only runs against the local emulator. On real AWS this would be a binding 1 or 3 year commitment.</Alert>}
      sections={[{ title: 'Offering', fields: [
        { id: 'type', label: 'Instance type', type: 'select', default: 't3.micro', options: TYPES },
        { id: 'offer', label: 'Offering', type: 'select', required: true, description: 'Pick the instance type above first; offerings load for t3.micro.', loadOptions: async () => ((await aws('ec2', 'DescribeReservedInstancesOfferings', { InstanceType: 't3.micro', ProductDescription: 'Linux/UNIX', MaxResults: 20 })).ReservedInstancesOfferings || []).map((o) => ({ value: o.ReservedInstancesOfferingId, label: `${o.OfferingClass} · ${o.OfferingType} · ${Math.round(o.Duration / 31536000)} yr`, description: `$${o.FixedPrice} upfront + $${o.UsagePrice}/h · ${o.Scope || 'Region'}${o.AvailabilityZone ? ` ${o.AvailabilityZone}` : ''}` })) },
        { id: 'count', label: 'Quantity', type: 'number', default: 1 }
      ] }]}
      submitText="Purchase"
      onSubmit={async (v) => { await aws('ec2', 'PurchaseReservedInstancesOffering', { ReservedInstancesOfferingId: v.offer, InstanceCount: Number(v.count) || 1 }); return '#/ec2/reserved' }}
    />
  )
}

// ---------------------------------------------------------------- Dedicated Hosts and Capacity Reservations
const hostNotes = { title: 'Exam notes: Dedicated Hosts', body: <div><ul><li>A whole physical server for you. Needed for <b>bring-your-own-license</b> software licensed per socket/core (Windows Server, SQL Server, Oracle) and for some compliance rules.</li><li><b>Dedicated Instances</b> also run on hardware only you use, but you cannot see or control the host.</li><li>Host affinity and auto-placement decide which host an instance lands on.</li></ul></div> }

function Hosts() {
  return (
    <ResourceTable
      title="Dedicated Hosts" description="Physical servers allocated to your account." help={hostNotes}
      load={async () => ((await aws('ec2', 'DescribeHosts')).Hosts || []).filter((h) => h.State !== 'released')}
      trackBy="HostId" nameOf={(h) => h.HostId} what="Dedicated Host" deleteText="Release host"
      remove={(h) => aws('ec2', 'ReleaseHosts', { HostIds: [h.HostId] })}
      createHref="#/ec2/hosts/allocate" createText="Allocate Dedicated Host"
      columns={[{ id: 'i', header: 'Host ID', cell: (h) => h.HostId }, { id: 't', header: 'Instance type', cell: (h) => h.HostProperties?.InstanceType || h.HostProperties?.InstanceFamily }, { id: 's', header: 'State', cell: (h) => <State value={h.State} /> }, { id: 'z', header: 'Availability Zone', cell: (h) => h.AvailabilityZone }, { id: 'a', header: 'Auto-placement', cell: (h) => h.AutoPlacement }, { id: 'n', header: 'Instances', cell: (h) => (h.Instances || []).length }]}
    />
  )
}

function AllocateHost() {
  return (
    <CreateForm
      crumbs={crumbs(EC2, ['Dedicated Hosts', '#/ec2/hosts'], ['Allocate', '#/ec2/hosts/allocate'])} title="Allocate Dedicated Host" help={hostNotes} successText="Dedicated Host allocated."
      sections={[{ title: 'Host', fields: [
        { id: 'type', label: 'Instance type', type: 'select', default: 'm5.large', options: TYPES.filter((t) => !t.value.startsWith('t')) },
        { id: 'az', label: 'Availability Zone', type: 'select', required: true, loadOptions: loaders.azs },
        { id: 'auto', label: 'Instance auto-placement', type: 'toggle', default: false },
        { id: 'qty', label: 'Quantity', type: 'number', default: 1 }
      ] }]}
      submitText="Allocate"
      onSubmit={async (v) => { await aws('ec2', 'AllocateHosts', { InstanceType: v.type, AvailabilityZone: v.az, AutoPlacement: v.auto ? 'on' : 'off', Quantity: Number(v.qty) || 1 }); return '#/ec2/hosts' }}
    />
  )
}

const crNotes = { title: 'Exam notes: Capacity Reservations', body: <div><ul><li><b>On-Demand Capacity Reservations</b> guarantee capacity for an instance type in one AZ, with <b>no term</b>; you pay On-Demand price whether you use it or not.</li><li>Combine with Savings Plans or Regional RIs for the discount. Use for disaster recovery and events with known peaks.</li><li>Capacity Blocks for ML reserve GPU instances for a future window.</li></ul></div> }

function CapacityReservations() {
  return (
    <ResourceTable
      title="Capacity Reservations" description="Guaranteed capacity in one Availability Zone." help={crNotes}
      load={async () => ((await aws('ec2', 'DescribeCapacityReservations')).CapacityReservations || []).filter((c) => c.State !== 'cancelled')}
      trackBy="CapacityReservationId" nameOf={(c) => c.CapacityReservationId} what="Capacity Reservation" deleteText="Cancel reservation"
      remove={(c) => aws('ec2', 'CancelCapacityReservation', { CapacityReservationId: c.CapacityReservationId })}
      createHref="#/ec2/capacity-reservations/create" createText="Create Capacity Reservation"
      columns={[{ id: 'i', header: 'ID', cell: (c) => c.CapacityReservationId }, { id: 't', header: 'Instance type', cell: (c) => c.InstanceType }, { id: 's', header: 'State', cell: (c) => <State value={c.State} /> }, { id: 'z', header: 'Availability Zone', cell: (c) => c.AvailabilityZone }, { id: 'u', header: 'Used / total', cell: (c) => `${(c.TotalInstanceCount || 0) - (c.AvailableInstanceCount || 0)} / ${c.TotalInstanceCount}` }, { id: 'e', header: 'Ends', cell: (c) => (c.EndDateType === 'unlimited' ? 'Manually cancelled' : fmtDate(c.EndDate)) }]}
    />
  )
}

function CreateCapacityReservation() {
  return (
    <CreateForm
      crumbs={crumbs(EC2, ['Capacity Reservations', '#/ec2/capacity-reservations'], ['Create', '#/ec2/capacity-reservations/create'])} title="Create Capacity Reservation" help={crNotes}
      sections={[{ title: 'Capacity', fields: [
        { id: 'type', label: 'Instance type', type: 'select', default: 't3.micro', options: TYPES },
        { id: 'platform', label: 'Platform', type: 'select', default: 'Linux/UNIX', options: [{ value: 'Linux/UNIX', label: 'Linux/UNIX' }, { value: 'Windows', label: 'Windows' }] },
        { id: 'az', label: 'Availability Zone', type: 'select', required: true, loadOptions: loaders.azs },
        { id: 'count', label: 'Quantity', type: 'number', default: 2 },
        { id: 'match', label: 'Instance eligibility', type: 'radio', default: 'open', options: [{ value: 'open', label: 'Any instance with matching details (open)' }, { value: 'targeted', label: 'Only instances that name this reservation (targeted)' }] }
      ] }]}
      submitText="Create"
      onSubmit={async (v) => { await aws('ec2', 'CreateCapacityReservation', { InstanceType: v.type, InstancePlatform: v.platform, AvailabilityZone: v.az, InstanceCount: Number(v.count) || 1, InstanceMatchCriteria: v.match, EndDateType: 'unlimited' }); return '#/ec2/capacity-reservations' }}
    />
  )
}

// ---------------------------------------------------------------- Not in the emulator
function NotHere({ title, what, lesson }) {
  return (
    <ContentLayout header={<Header variant="h1" description={what}>{title}</Header>}>
      <Alert type="info" header={`${title} is not in the local emulator`}>{lesson}</Alert>
    </ContentLayout>
  )
}

// ---------------------------------------------------------------- AMI Catalog
function AmiCatalog() {
  useHelp('Exam notes: AMIs', <div><ul><li>An AMI is <b>Regional</b>: copy it (CopyImage) to use it in another Region; you can share it with accounts or your Organization.</li><li>Sources: Quick Start (AWS), My AMIs, <b>AWS Marketplace</b> (paid software), Community AMIs (use with care).</li><li>Golden AMIs: bake software in with EC2 Image Builder to launch faster than user data.</li></ul></div>)
  const { data } = useData(async () => (await aws('ec2', 'DescribeImages', { Owners: ['amazon'] })).Images || [])
  return (
    <Table
      header={<Header variant="h1" counter={data ? `(${data.length})` : ''} description="Quick Start AMIs published by AWS. Choose one to launch.">AMI Catalog</Header>}
      variant="full-page" items={data || []} loading={!data} trackBy="ImageId" wrapLines
      columnDefinitions={[
        { id: 'n', header: 'Name', cell: (i) => <b>{i.Name || i.ImageId}</b> },
        { id: 'd', header: 'Description', cell: (i) => i.Description || '-' },
        { id: 'i', header: 'AMI ID', cell: (i) => i.ImageId },
        { id: 'a', header: 'Architecture', cell: (i) => i.Architecture },
        { id: 'p', header: 'Platform', cell: (i) => i.PlatformDetails },
        { id: 'l', header: '', cell: () => <Button href="#/ec2/launch">Launch</Button> }
      ]}
    />
  )
}

// ---------------------------------------------------------------- Lifecycle Manager (DLM)
const dlmNotes = { title: 'Exam notes: Data Lifecycle Manager', body: <div><ul><li>Automates <b>EBS snapshots</b> (and EBS-backed AMIs) for volumes or instances that carry a <b>tag</b>, on a schedule, keeping the last N.</li><li>Cross-Region and cross-account copy rules for DR. Fast snapshot restore and archive tier options.</li><li>AWS Backup does the same across many services (RDS, DynamoDB, EFS…) with one plan.</li><li>The policy runs as a role trusted by dlm.amazonaws.com (AWSDataLifecycleManagerDefaultRole).</li></ul></div> }

function Lifecycle() {
  return (
    <ResourceTable
      title="Lifecycle policies" description="Automatic EBS snapshots for tagged volumes." help={dlmNotes}
      load={async () => (await aws('dlm', 'GetLifecyclePolicies', {})).Policies || []}
      trackBy="PolicyId" nameOf={(p) => p.Description || p.PolicyId} what="lifecycle policy"
      remove={(p) => aws('dlm', 'DeleteLifecyclePolicy', { PolicyId: p.PolicyId })}
      createHref="#/ec2/lifecycle/create" createText="Create lifecycle policy"
      columns={[{ id: 'i', header: 'Policy ID', cell: (p) => p.PolicyId }, { id: 'd', header: 'Description', cell: (p) => p.Description }, { id: 's', header: 'State', cell: (p) => <State value={p.State} /> }, { id: 't', header: 'Type', cell: (p) => p.PolicyType }]}
    />
  )
}

function CreateLifecycle() {
  return (
    <CreateForm
      crumbs={crumbs(EC2, ['Lifecycle Manager', '#/ec2/lifecycle'], ['Create', '#/ec2/lifecycle/create'])} title="Create lifecycle policy" help={dlmNotes}
      sections={[
        { title: 'Target', fields: [
          { id: 'desc', label: 'Description', required: true, placeholder: 'Daily snapshots of backup=daily volumes' },
          { id: 'key', label: 'Target tag key', default: 'backup', required: true },
          { id: 'value', label: 'Target tag value', default: 'daily', required: true }
        ] },
        { title: 'Schedule', fields: [
          { id: 'hours', label: 'Every', type: 'select', default: '24', options: ['1', '2', '3', '4', '6', '8', '12', '24'].map((h) => ({ value: h, label: `${h} hours` })) },
          { id: 'time', label: 'Starting at (UTC)', default: '03:00' },
          { id: 'keep', label: 'Keep the last', type: 'number', default: 7, constraint: 'Older snapshots are deleted.' }
        ] }
      ]}
      submitText="Create policy"
      info={<Alert type="info">Creates or reuses the role <b>practice-dlm-role</b> (trusts dlm.amazonaws.com; may create and delete snapshots).</Alert>}
      onSubmit={async (v) => {
        const trust = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'dlm.amazonaws.com' }, Action: 'sts:AssumeRole' }] }
        let role
        try { role = (await aws('iam', 'CreateRole', { RoleName: 'practice-dlm-role', AssumeRolePolicyDocument: JSON.stringify(trust) })).Role.Arn } catch (e) { if (!/exists/i.test(errText(e))) throw e; role = (await aws('iam', 'GetRole', { RoleName: 'practice-dlm-role' })).Role.Arn }
        await aws('iam', 'PutRolePolicy', { RoleName: 'practice-dlm-role', PolicyName: 'snapshots', PolicyDocument: JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: ['ec2:CreateSnapshot', 'ec2:CreateSnapshots', 'ec2:DeleteSnapshot', 'ec2:Describe*', 'ec2:CreateTags'], Resource: '*' }] }) })
        await aws('dlm', 'CreateLifecyclePolicy', { ExecutionRoleArn: role, Description: v.desc, State: 'ENABLED', PolicyDetails: { PolicyType: 'EBS_SNAPSHOT_MANAGEMENT', ResourceTypes: ['VOLUME'], TargetTags: [{ Key: v.key, Value: v.value }], Schedules: [{ Name: `every-${v.hours}h`, CopyTags: true, CreateRule: { Interval: Number(v.hours), IntervalUnit: 'HOURS', Times: [v.time] }, RetainRule: { Count: Number(v.keep) || 7 } }] } })
        return '#/ec2/lifecycle'
      }}
    />
  )
}

// ---------------------------------------------------------------- Network Interfaces
function NetworkInterfaces() {
  useHelp('Exam notes: ENIs', <div><ul><li>An <b>elastic network interface</b> is a virtual network card in one subnet (one AZ), with private IPs, security groups, a MAC address and optionally an Elastic IP.</li><li>Move a secondary ENI to a standby instance for fast failover (keeps its IP and MAC).</li><li>Load balancers, NAT gateways, Lambda in a VPC, interface endpoints and RDS all create ENIs you can see here.</li></ul></div>)
  return (
    <ResourceTable
      title="Network interfaces" description="Virtual network cards in your subnets." selection={null}
      load={async () => (await aws('ec2', 'DescribeNetworkInterfaces')).NetworkInterfaces || []}
      trackBy="NetworkInterfaceId" nameOf={(n) => n.NetworkInterfaceId}
      columns={[{ id: 'i', header: 'Network interface ID', cell: (n) => n.NetworkInterfaceId }, { id: 'n', header: 'Name', cell: (n) => tagName(n.TagSet) || '-' }, { id: 't', header: 'Interface type', cell: (n) => n.InterfaceType }, { id: 's', header: 'Status', cell: (n) => <State value={n.Status} /> }, { id: 'sub', header: 'Subnet', cell: (n) => n.SubnetId }, { id: 'p', header: 'Private IPv4', cell: (n) => n.PrivateIpAddress }, { id: 'pub', header: 'Public IPv4', cell: (n) => n.Association?.PublicIp || '-' }, { id: 'a', header: 'Attached to', cell: (n) => (n.Attachment?.InstanceId ? <Link href={`#/ec2/${n.Attachment.InstanceId}`}>{n.Attachment.InstanceId}</Link> : n.Description || '-') }]}
    />
  )
}

// ---------------------------------------------------------------- Trust stores (ALB mTLS)
function TrustStores() {
  return (
    <ResourceTable
      title="Trust stores" description="CA certificate bundles an Application Load Balancer uses to check client certificates (mutual TLS)." selection={null}
      help={{ title: 'Exam notes: mutual TLS on ALB', body: <div><ul><li>With <b>mTLS</b> the client also presents a certificate. The ALB checks it against a <b>trust store</b> (a CA bundle in S3) and can pass the details to targets in headers.</li><li>Modes: <b>verify</b> (ALB rejects bad clients) or <b>passthrough</b> (targets decide).</li><li>Use for B2B APIs and IoT devices instead of API keys.</li></ul></div> }}
      load={async () => (await aws('elbv2', 'DescribeTrustStores')).TrustStores || []}
      trackBy="TrustStoreArn" nameOf={(t) => t.Name}
      emptyText="No trust stores. Creating one needs a CA certificate bundle (PEM) uploaded to S3."
      columns={[{ id: 'n', header: 'Name', cell: (t) => t.Name }, { id: 's', header: 'Status', cell: (t) => <State value={t.Status} /> }, { id: 'c', header: 'CA certificates', cell: (t) => t.NumberOfCaCertificates }, { id: 'r', header: 'Revoked entries', cell: (t) => t.TotalRevokedEntries }]}
    />
  )
}

// ---------------------------------------------------------------- Settings (laid out like the real console)
const settingsNotes = { title: 'Exam notes: EC2 account settings', body: <div><ul><li><b>EBS encryption by default</b> (per Region): every new volume and snapshot copy is encrypted, with <b>aws/ebs</b> or your own KMS key. Easiest way to meet "all volumes must be encrypted". Existing volumes stay as they are.</li><li><b>Block public access for EBS snapshots / AMIs</b>: stop anyone sharing snapshots or images with everyone.</li><li><b>IMDS defaults</b>: require IMDSv2 for every new instance in the Region.</li><li><b>T-family credit specification</b>: unlimited lets burstable instances run above baseline for an extra charge.</li><li><b>EC2 Serial Console</b>: text console for fixing instances that do not boot or have no network.</li></ul></div> }
// The emulator has no Get/ModifyEbsDefaultKmsKeyId, so the chosen key is kept in this browser.
const KEY_STORE = 'pc-ebs-default-kms-key'
const savedKey = () => { try { return localStorage.getItem(KEY_STORE) || 'alias/aws/ebs' } catch { return 'alias/aws/ebs' } }
const SNAP_BPA = { 'block-all-sharing': 'Block all public sharing', 'block-new-sharing': 'Block new public sharing', unblocked: 'Off (public sharing allowed)' }

async function loadDataProtection() {
  const [enc, key, snap, ami] = await Promise.all([
    aws('ec2', 'GetEbsEncryptionByDefault').then((x) => x.EbsEncryptionByDefault).catch(() => null),
    aws('ec2', 'GetEbsDefaultKmsKeyId').then((x) => x.KmsKeyId).catch(() => savedKey()),
    aws('ec2', 'GetSnapshotBlockPublicAccessState').then((x) => x.State).catch(() => null),
    aws('ec2', 'GetImageBlockPublicAccessState').then((x) => x.ImageBlockPublicAccessState).catch(() => null)
  ])
  return { enc, key, snap, ami }
}

function Settings() {
  const notify = useNotify()
  useHelp(settingsNotes.title, settingsNotes.body)
  const [family, setFamily] = useState({ value: 't3', label: 't3' })
  const { data, reload } = useData(async () => {
    const [dp, serial, imds, credit, azs] = await Promise.all([
      loadDataProtection(),
      aws('ec2', 'GetSerialConsoleAccessStatus').then((x) => x.SerialConsoleAccessEnabled).catch(() => null),
      aws('ec2', 'GetInstanceMetadataDefaults').then((x) => x.AccountLevel || {}).catch(() => null),
      aws('ec2', 'GetDefaultCreditSpecification', { InstanceFamily: family.value }).then((x) => x.InstanceFamilyCreditSpecification?.CpuCredits).catch(() => null),
      aws('ec2', 'DescribeAvailabilityZones').then((x) => x.AvailabilityZones || []).catch(() => [])
    ])
    return { ...dp, serial, imds, credit, azs }
  }, [family.value])
  const act = async (fn, msg) => { try { await fn(); notify('success', msg); reload() } catch (e) { notify('error', errText(e)) } }
  if (!data) return null
  const onOff = (v) => (v ? <StatusIndicator type="success">Enabled</StatusIndicator> : <StatusIndicator type="stopped">Disabled</StatusIndicator>)
  const dataProtection = (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2" description="Encrypt new EBS volumes and snapshot copies by default in this Region." actions={<Button href="#/ec2/settings/ebs-encryption">Manage</Button>}>EBS encryption</Header>}>
        <KeyValuePairs columns={2} items={[{ label: 'Always encrypt new EBS volumes', value: data.enc == null ? '-' : onOff(data.enc) }, { label: 'Default encryption key', value: data.key || 'alias/aws/ebs' }]} />
      </Container>
      <Container header={<Header variant="h2" description="Stop EBS snapshots in this Region being shared publicly." actions={<Button href="#/ec2/settings/snapshot-bpa">Manage</Button>}>Block public access for EBS snapshots</Header>}>
        <KeyValuePairs columns={1} items={[{ label: 'Public access', value: data.snap ? (data.snap === 'unblocked' ? <StatusIndicator type="stopped">{SNAP_BPA[data.snap]}</StatusIndicator> : <StatusIndicator type="success">{SNAP_BPA[data.snap]}</StatusIndicator>) : '-' }]} />
      </Container>
      <Container header={<Header variant="h2" description="Stop AMIs in this Region being shared publicly." actions={<Button href="#/ec2/settings/ami-bpa">Manage</Button>}>Block public access for AMIs</Header>}>
        <KeyValuePairs columns={1} items={[{ label: 'Public access', value: data.ami ? (data.ami === 'unblocked' ? <StatusIndicator type="stopped">Off (new public sharing allowed)</StatusIndicator> : <StatusIndicator type="success">New public sharing blocked</StatusIndicator>) : '-' }]} />
      </Container>
    </SpaceBetween>
  )
  return (
    <ContentLayout header={<Header variant="h1" description="Account-wide EC2 settings for US East (N. Virginia).">Settings</Header>}>
      <Tabs tabs={[
        { id: 'dp', label: 'Data protection and security', content: dataProtection },
        { id: 'imds', label: 'Instance metadata defaults', content: (
          <Container header={<Header variant="h2" description="Defaults for instances launched without their own metadata options.">Instance metadata defaults</Header>}>
          {data.imds == null ? <Box>Not available in the emulator</Box> : (
            <SpaceBetween size="s">
              <Box>Current: {data.imds.HttpTokens ? <b>{data.imds.HttpTokens === 'required' ? 'IMDSv2 only' : 'IMDSv1 and v2'}</b> : 'no account default (each AMI decides)'}</Box>
              <SpaceBetween direction="horizontal" size="xs">
                <Button onClick={() => act(() => aws('ec2', 'ModifyInstanceMetadataDefaults', { HttpTokens: 'required' }), 'New instances now require IMDSv2.')}>Require IMDSv2</Button>
                <Button onClick={() => act(() => aws('ec2', 'ModifyInstanceMetadataDefaults', { HttpTokens: 'no-preference' }), 'Account default removed.')}>No preference</Button>
              </SpaceBetween>
            </SpaceBetween>
          )}
          </Container>
        ) },
        { id: 'credit', label: 'Default credit specification', content: (
          <Container header={<Header variant="h2" description="What a burstable instance does when it runs out of CPU credits.">Default credit specification</Header>}>
            <SpaceBetween direction="horizontal" size="s">
              <Select selectedOption={family} onChange={({ detail }) => setFamily(detail.selectedOption)} options={['t2', 't3', 't3a', 't4g'].map((f) => ({ value: f, label: f }))} />
              <Box padding={{ top: 'xs' }}>{data.credit ? <b>{data.credit}</b> : '-'}</Box>
              <Button onClick={() => act(() => aws('ec2', 'ModifyDefaultCreditSpecification', { InstanceFamily: family.value, CpuCredits: data.credit === 'unlimited' ? 'standard' : 'unlimited' }), 'Credit specification changed.')}>Switch to {data.credit === 'unlimited' ? 'standard' : 'unlimited'}</Button>
            </SpaceBetween>
          </Container>
        ) },
        { id: 'serial', label: 'EC2 Serial Console', content: (
          <Container header={<Header variant="h2" description="Text console access to instances, for boot and network problems.">EC2 Serial Console</Header>}>
            {data.serial == null ? <Box>Not available</Box> : <Toggle checked={data.serial} onChange={({ detail }) => act(() => aws('ec2', detail.checked ? 'EnableSerialConsoleAccess' : 'DisableSerialConsoleAccess'), `Serial console access ${detail.checked ? 'allowed' : 'blocked'}.`)}>Allow EC2 Serial Console access</Toggle>}
          </Container>
        ) },
        { id: 'zones', label: 'Zones', content: <Table header={<Header variant="h2">Zones</Header>} items={data.azs} trackBy="ZoneName" columnDefinitions={[{ id: 'n', header: 'Zone name', cell: (z) => z.ZoneName }, { id: 'i', header: 'Zone ID', cell: (z) => z.ZoneId }, { id: 'g', header: 'Zone group', cell: (z) => z.GroupName || '-' }, { id: 's', header: 'Status', cell: (z) => z.OptInStatus || 'opt-in-not-required' }]} /> }
      ]} />
    </ContentLayout>
  )
}

function ManageEbsEncryption() {
  const notify = useNotify()
  useHelp(settingsNotes.title, settingsNotes.body)
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const { data } = useData(async () => {
    const dp = await loadDataProtection()
    const aliases = ((await aws('kms', 'ListAliases').catch(() => ({}))).Aliases || []).filter((a) => a.TargetKeyId && !a.AliasName.startsWith('alias/aws/'))
    setForm({ enc: !!dp.enc, key: dp.key || 'alias/aws/ebs' })
    return { aliases }
  })
  if (!data || !form) return null
  const keyOptions = [{ value: 'alias/aws/ebs', label: 'alias/aws/ebs', description: 'AWS managed key (default)' }, ...data.aliases.map((a) => ({ value: a.AliasName, label: a.AliasName, description: `Customer managed key ${a.TargetKeyId}` }))]
  async function update() {
    setBusy(true)
    try {
      await aws('ec2', form.enc ? 'EnableEbsEncryptionByDefault' : 'DisableEbsEncryptionByDefault')
      let note = ''
      if (form.enc) {
        try { await aws('ec2', 'ModifyEbsDefaultKmsKeyId', { KmsKeyId: form.key }) } catch (e) {
          if (!/NotImplemented/.test(e.name + e.message)) throw e
          try { localStorage.setItem(KEY_STORE, form.key) } catch {}
          note = ' (The emulator cannot store a default key, so the key choice is kept in this console only.)'
        }
      }
      notify('success', `EBS encryption by default ${form.enc ? `enabled with ${form.key}` : 'disabled'}.${note}`)
      location.hash = '/ec2/settings'
    } catch (e) { notify('error', errText(e)) }
    setBusy(false)
  }
  return (
    <ContentLayout header={<SpaceBetween size="m"><BreadcrumbGroup items={crumbs(EC2, ['Settings', '#/ec2/settings'], ['EBS encryption', '#/ec2/settings/ebs-encryption'])} /><Header variant="h1" description="Applies to new volumes and snapshot copies in US East (N. Virginia). Existing volumes do not change.">Manage EBS encryption</Header></SpaceBetween>}>
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">EBS encryption</Header>}>
          <SpaceBetween size="l">
            <FormField label="Always encrypt new EBS volumes"><Checkbox checked={form.enc} onChange={({ detail }) => setForm({ ...form, enc: detail.checked })}>Enable</Checkbox></FormField>
            {form.enc && (
              <FormField label="Default encryption key" description="Used when a volume or snapshot copy does not name a key. A customer managed key lets you control rotation, the key policy and sharing with other accounts." secondaryControl={<Button href="#/kms" variant="link">Create a KMS key</Button>}>
                <Select selectedOption={keyOptions.find((o) => o.value === form.key) || keyOptions[0]} options={keyOptions} onChange={({ detail }) => setForm({ ...form, key: detail.selectedOption.value })} />
              </FormField>
            )}
          </SpaceBetween>
        </Container>
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" href="#/ec2/settings">Cancel</Button>
          <Button variant="primary" loading={busy} onClick={update}>Update EBS encryption</Button>
        </SpaceBetween>
      </SpaceBetween>
    </ContentLayout>
  )
}

function ManageSnapshotBpa() {
  const notify = useNotify()
  useHelp(settingsNotes.title, settingsNotes.body)
  const [state, setState] = useState(null)
  useData(async () => { const s = await aws('ec2', 'GetSnapshotBlockPublicAccessState').then((x) => x.State).catch(() => 'unblocked'); setState(s); return s })
  if (!state) return null
  const on = state !== 'unblocked'
  return (
    <ContentLayout header={<SpaceBetween size="m"><BreadcrumbGroup items={crumbs(EC2, ['Settings', '#/ec2/settings'], ['Snapshots', '#/ec2/settings/snapshot-bpa'])} /><Header variant="h1">Manage block public access for EBS snapshots</Header></SpaceBetween>}>
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Public access</Header>}>
          <SpaceBetween size="m">
            <Checkbox checked={on} onChange={({ detail }) => setState(detail.checked ? 'block-all-sharing' : 'unblocked')}>Block public access</Checkbox>
            {on && <RadioGroup value={state} onChange={({ detail }) => setState(detail.value)} items={[{ value: 'block-all-sharing', label: 'Block all public sharing', description: 'Snapshots already shared publicly stop being public too.' }, { value: 'block-new-sharing', label: 'Block new public sharing', description: 'Already public snapshots stay public; nothing new can be shared.' }]} />}
          </SpaceBetween>
        </Container>
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" href="#/ec2/settings">Cancel</Button>
          <Button variant="primary" onClick={async () => { try { if (on) await aws('ec2', 'EnableSnapshotBlockPublicAccess', { State: state }); else await aws('ec2', 'DisableSnapshotBlockPublicAccess'); notify('success', `Snapshot public access: ${SNAP_BPA[on ? state : 'unblocked']}.`); location.hash = '/ec2/settings' } catch (e) { notify('error', errText(e)) } }}>Update</Button>
        </SpaceBetween>
      </SpaceBetween>
    </ContentLayout>
  )
}

function ManageAmiBpa() {
  const notify = useNotify()
  useHelp(settingsNotes.title, settingsNotes.body)
  const [on, setOn] = useState(null)
  useData(async () => { const s = await aws('ec2', 'GetImageBlockPublicAccessState').then((x) => x.ImageBlockPublicAccessState).catch(() => 'unblocked'); setOn(s !== 'unblocked'); return s })
  if (on == null) return null
  return (
    <ContentLayout header={<SpaceBetween size="m"><BreadcrumbGroup items={crumbs(EC2, ['Settings', '#/ec2/settings'], ['AMIs', '#/ec2/settings/ami-bpa'])} /><Header variant="h1">Manage block public access for AMIs</Header></SpaceBetween>}>
      <SpaceBetween size="l">
        <Container header={<Header variant="h2" description="Turned on by default for new accounts since 2023. Already public AMIs stay public.">Public access</Header>}>
          <Checkbox checked={on} onChange={({ detail }) => setOn(detail.checked)}>Block new public sharing</Checkbox>
        </Container>
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" href="#/ec2/settings">Cancel</Button>
          <Button variant="primary" onClick={async () => { try { if (on) await aws('ec2', 'EnableImageBlockPublicAccess', { ImageBlockPublicAccessState: 'block-new-sharing' }); else await aws('ec2', 'DisableImageBlockPublicAccess'); notify('success', `AMI public sharing ${on ? 'blocked' : 'allowed'}.`); location.hash = '/ec2/settings' } catch (e) { notify('error', errText(e)) } }}>Update</Button>
        </SpaceBetween>
      </SpaceBetween>
    </ContentLayout>
  )
}

// ---------------------------------------------------------------- registry (routes only; the EC2 menu is EC2_NAV)
export default {
  id: 'ec2-more',
  nav: [],
  routes: [
    r(/^\/ec2\/global$/, () => <GlobalView />, '#/ec2/global', 'default', 'AWS Global View'),
    r(/^\/ec2\/events$/, () => <Events />, '#/ec2/events', 'table', 'Events'),
    r(/^\/ec2\/spot$/, () => <SpotRequests />, '#/ec2/spot', 'table', 'Spot Requests'),
    r(/^\/ec2\/spot\/create$/, () => <CreateSpot />, '#/ec2/spot', 'form', 'Request Spot Instances'),
    r(/^\/ec2\/savings-plans$/, () => <SavingsPlans />, '#/ec2/savings-plans', 'table', 'Savings Plans'),
    r(/^\/ec2\/reserved$/, () => <ReservedInstances />, '#/ec2/reserved', 'table', 'Reserved Instances'),
    r(/^\/ec2\/reserved\/purchase$/, () => <PurchaseRi />, '#/ec2/reserved', 'form', 'Purchase Reserved Instances'),
    r(/^\/ec2\/hosts$/, () => <Hosts />, '#/ec2/hosts', 'table', 'Dedicated Hosts'),
    r(/^\/ec2\/hosts\/allocate$/, () => <AllocateHost />, '#/ec2/hosts', 'form', 'Allocate Dedicated Host'),
    r(/^\/ec2\/capacity-reservations$/, () => <CapacityReservations />, '#/ec2/capacity-reservations', 'table', 'Capacity Reservations'),
    r(/^\/ec2\/capacity-reservations\/create$/, () => <CreateCapacityReservation />, '#/ec2/capacity-reservations', 'form', 'Create Capacity Reservation'),
    r(/^\/ec2\/ultraservers$/, () => <NotHere title="UltraServers" what="Groups of GPU / Trainium instances joined by a very fast interconnect, for training the largest models." lesson="UltraServers (for example Trn2 UltraServers) are reserved through Capacity Blocks. Exam point: large-scale ML training uses EC2 UltraClusters / UltraServers, placement groups and EFA networking." />, '#/ec2/ultraservers', 'default', 'UltraServers'),
    r(/^\/ec2\/capacity-manager$/, () => <NotHere title="Capacity Manager" what="One view of capacity usage and reservations across accounts and Regions." lesson="Capacity Manager reports how much of your On-Demand, Spot and reserved capacity you use, across an Organization. It has no API in the local emulator. Use Capacity Reservations and Global View here instead." />, '#/ec2/capacity-manager', 'default', 'Capacity Manager'),
    r(/^\/ec2\/ami-catalog$/, () => <AmiCatalog />, '#/ec2/ami-catalog', 'table', 'AMI Catalog'),
    r(/^\/ec2\/lifecycle$/, () => <Lifecycle />, '#/ec2/lifecycle', 'table', 'Lifecycle Manager'),
    r(/^\/ec2\/lifecycle\/create$/, () => <CreateLifecycle />, '#/ec2/lifecycle', 'form', 'Create lifecycle policy'),
    r(/^\/ec2\/enis$/, () => <NetworkInterfaces />, '#/ec2/enis', 'table', 'Network interfaces'),
    r(/^\/elb\/trust$/, () => <TrustStores />, '#/elb/trust', 'table', 'Trust stores'),
    r(/^\/ec2\/settings$/, () => <Settings />, '#/ec2/settings', 'default', 'EC2 settings'),
    r(/^\/ec2\/settings\/ebs-encryption$/, () => <ManageEbsEncryption />, '#/ec2/settings', 'default', 'Manage EBS encryption'),
    r(/^\/ec2\/settings\/snapshot-bpa$/, () => <ManageSnapshotBpa />, '#/ec2/settings', 'default', 'Block public access for EBS snapshots'),
    r(/^\/ec2\/settings\/ami-bpa$/, () => <ManageAmiBpa />, '#/ec2/settings', 'default', 'Block public access for AMIs')
  ]
}
