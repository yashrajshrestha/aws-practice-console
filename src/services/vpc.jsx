// VPC: route tables, internet gateways, NAT gateways, security groups, network ACLs, endpoints, peering.
import React, { useEffect, useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Select from '@cloudscape-design/components/select'
import Input from '@cloudscape-design/components/input'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import Table from '@cloudscape-design/components/table'
import Alert from '@cloudscape-design/components/alert'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import Badge from '@cloudscape-design/components/badge'
import { go, useNotify } from '../shell.jsx'
import { aws, tagName, fmtDate, State, ResourceTable, DetailPage, CreateForm, SubTable, NotInEmulator, loaders, crumbs } from '../lib/kit.jsx'

const tagSpec = (type, name) => (name ? { TagSpecifications: [{ ResourceType: type, Tags: [{ Key: 'Name', Value: name }] }] } : {})
const idName = (id, tags) => `${id}${tagName(tags) ? ` (${tagName(tags)})` : ''}`
const CIDR = /^(\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/
const cidrCheck = (v) => (v && !CIDR.test(v) ? 'Use CIDR notation, like 10.0.0.0/16.' : '')
const V = '#/vpc'
const base = (text, href) => crumbs(['VPC', '#/vpc'], [text, href])

// ---------------------------------------------------------------- exam notes
const notes = {
  rt: {
    title: 'Exam notes: route tables',
    body: (
      <div>
        <p>Every subnet uses exactly one route table: its own association, or the VPC's <b>main</b> table.</p>
        <ul>
          <li><b>local</b> route: traffic inside the VPC. Always there, cannot be removed.</li>
          <li><b>0.0.0.0/0 → igw-</b>: public subnet. <b>0.0.0.0/0 → nat-</b>: private subnet with outbound only.</li>
          <li>The most specific route (longest prefix) wins.</li>
          <li>Gateway endpoints (S3, DynamoDB) add a <b>prefix list</b> route (pl-…).</li>
        </ul>
        <p>Best practice: leave the main table private and associate public subnets explicitly.</p>
      </div>
    )
  },
  igw: {
    title: 'Exam notes: internet gateways',
    body: (
      <div>
        <p>One internet gateway per VPC. It is highly available and scales by itself: no bandwidth limit to plan for.</p>
        <p>For an instance to be reachable from the internet you need all four: IGW attached, route 0.0.0.0/0 to it, a public IP, and security group/NACL rules that allow the traffic.</p>
        <p><b>Egress-only internet gateway</b>: outbound-only for IPv6 (the IPv6 version of NAT).</p>
      </div>
    )
  },
  nat: {
    title: 'Exam notes: NAT gateways',
    body: (
      <div>
        <p>Lets private subnets reach the internet, <b>outbound only</b>. Lives in a <b>public</b> subnet with an Elastic IP.</p>
        <ul>
          <li>Zonal: one NAT gateway per Availability Zone for high availability. Each private route table points to the NAT in its own AZ.</li>
          <li>Managed and scales to 100 Gbps. A NAT <b>instance</b> is the old, self-managed option (disable source/destination check).</li>
          <li>Cost: hourly plus per GB processed. S3/DynamoDB traffic is cheaper through a gateway endpoint.</li>
          <li><b>Private</b> NAT gateway: for routing to other VPCs or on-premises with overlapping or private ranges; no internet.</li>
        </ul>
      </div>
    )
  },
  sg: {
    title: 'Exam notes: security groups',
    body: (
      <div>
        <ul>
          <li>Attached to network interfaces (instances, load balancers, RDS…). Up to 5 per interface by default.</li>
          <li><b>Stateful</b>: replies are allowed automatically.</li>
          <li><b>Allow rules only</b>. To block one IP, use a network ACL.</li>
          <li>A rule's source can be another <b>security group</b>: "allow port 3306 from the app tier's SG". This is the usual 3-tier answer.</li>
          <li>New groups: no inbound, all outbound.</li>
        </ul>
      </div>
    )
  },
  nacl: {
    title: 'Exam notes: network ACLs',
    body: (
      <div>
        <ul>
          <li>Apply to whole <b>subnets</b>. One NACL per subnet.</li>
          <li><b>Stateless</b>: allow the return traffic too, usually ephemeral ports 1024-65535.</li>
          <li>Rules are checked in order of <b>rule number</b>, lowest first; the first match wins.</li>
          <li>Can <b>deny</b>: the answer for "block this IP range".</li>
          <li>Default NACL allows everything; a new custom NACL denies everything until you add rules.</li>
        </ul>
      </div>
    )
  },
  vpce: {
    title: 'Exam notes: VPC endpoints',
    body: (
      <div>
        <ul>
          <li><b>Gateway endpoint</b>: S3 and DynamoDB only. Free. Adds a route to route tables.</li>
          <li><b>Interface endpoint</b> (PrivateLink): most other services. An ENI with a private IP in your subnet, billed per hour and GB. Needs security groups and private DNS.</li>
          <li>Use them to keep traffic off the internet and to drop a NAT gateway.</li>
          <li>Endpoint policies can limit which buckets or actions are reachable.</li>
        </ul>
      </div>
    )
  },
  pcx: {
    title: 'Exam notes: VPC peering',
    body: (
      <div>
        <ul>
          <li>Private link between two VPCs, same or different account or Region.</li>
          <li><b>Not transitive</b>: A↔B and B↔C does not give A↔C. Many VPCs: use <b>Transit Gateway</b>.</li>
          <li>CIDR blocks must not overlap.</li>
          <li>The other side must <b>accept</b>, then add routes in <b>both</b> VPCs' route tables.</li>
        </ul>
      </div>
    )
  }
}

// ---------------------------------------------------------------- loaders
const vpcsOf = async () => (await aws('ec2', 'DescribeVpcs')).Vpcs || []
const routeTables = async () => (await aws('ec2', 'DescribeRouteTables')).RouteTables || []
const subnetsAll = async () => (await aws('ec2', 'DescribeSubnets')).Subnets || []
const byVpc = (opts, v) => (v.vpc ? opts.filter((o) => (o.tags || []).includes(v.vpc) || o.description?.includes(v.vpc)) : opts)

function routeTarget(r) {
  return r.GatewayId || r.NatGatewayId || r.VpcPeeringConnectionId || r.TransitGatewayId || r.InstanceId || r.NetworkInterfaceId || r.EgressOnlyInternetGatewayId || '-'
}
const routeDest = (r) => r.DestinationCidrBlock || r.DestinationIpv6CidrBlock || r.DestinationPrefixListId || '-'

// ================================================================ ROUTE TABLES
function RouteTables() {
  return (
    <ResourceTable
      title="Route tables"
      description="Each subnet follows one route table. The routes decide whether the subnet is public or private."
      help={notes.rt}
      load={routeTables}
      trackBy="RouteTableId"
      nameOf={(r) => r.RouteTableId}
      createHref="#/vpc/route-tables/create"
      createText="Create route table"
      remove={async (r) => aws('ec2', 'DeleteRouteTable', { RouteTableId: r.RouteTableId })}
      deleteWarning={(r) => (r?.Associations?.some((a) => a.Main) ? 'This is a main route table. AWS does not let you delete it.' : 'Remove its subnet associations first.')}
      columns={[
        { id: 'name', header: 'Name', cell: (r) => tagName(r.Tags) || '-' },
        { id: 'id', header: 'Route table ID', cell: (r) => <Link href={`#/vpc/route-tables/${r.RouteTableId}`}>{r.RouteTableId}</Link> },
        { id: 'subnets', header: 'Explicit subnet associations', cell: (r) => (r.Associations || []).filter((a) => a.SubnetId).length || '-' },
        { id: 'main', header: 'Main', cell: (r) => (r.Associations?.some((a) => a.Main) ? 'Yes' : 'No') },
        { id: 'vpc', header: 'VPC', cell: (r) => r.VpcId },
        { id: 'routes', header: 'Internet route', cell: (r) => { const i = (r.Routes || []).find((x) => x.DestinationCidrBlock === '0.0.0.0/0'); return i ? routeTarget(i) : 'None' } }
      ]}
    />
  )
}

function CreateRouteTable() {
  return (
    <CreateForm
      crumbs={base('Route tables', '#/vpc/route-tables').concat({ text: 'Create', href: '#/vpc/route-tables/create' })}
      title="Create route table"
      description="A route table holds the routes for the subnets you associate with it."
      help={notes.rt}
      sections={[{ title: 'Route table settings', fields: [
        { id: 'name', label: 'Name', placeholder: 'public-rt', description: 'Optional, saved as the Name tag.' },
        { id: 'vpc', label: 'VPC', type: 'select', required: true, loadOptions: loaders.vpcs }
      ] }]}
      submitText="Create route table"
      onSubmit={async (v) => {
        const r = await aws('ec2', 'CreateRouteTable', { VpcId: v.vpc, ...tagSpec('route-table', v.name) })
        return `#/vpc/route-tables/${r.RouteTable.RouteTableId}`
      }}
      cli={(v) => `aws ec2 create-route-table --vpc-id ${v.vpc || 'VPC_ID'}${v.name ? ` --tag-specifications 'ResourceType=route-table,Tags=[{Key=Name,Value=${v.name}}]'` : ''}`}
    />
  )
}

const TARGETS = [
  { value: 'igw', label: 'Internet gateway' },
  { value: 'nat', label: 'NAT gateway' },
  { value: 'pcx', label: 'Peering connection' },
  { value: 'instance', label: 'Instance' }
]

function AddRoute({ rt, onDone }) {
  const notify = useNotify()
  const [dest, setDest] = useState('0.0.0.0/0')
  const [kind, setKind] = useState(TARGETS[0])
  const [targets, setTargets] = useState([])
  const [target, setTarget] = useState(null)
  useEffect(() => {
    setTarget(null)
    const load = {
      igw: async () => ((await aws('ec2', 'DescribeInternetGateways')).InternetGateways || []).filter((g) => g.Attachments?.some((a) => a.VpcId === rt.VpcId)).map((g) => ({ value: g.InternetGatewayId, label: idName(g.InternetGatewayId, g.Tags) })),
      nat: async () => ((await aws('ec2', 'DescribeNatGateways')).NatGateways || []).filter((n) => n.VpcId === rt.VpcId && n.State !== 'deleted').map((n) => ({ value: n.NatGatewayId, label: idName(n.NatGatewayId, n.Tags), description: n.SubnetId })),
      pcx: async () => ((await aws('ec2', 'DescribeVpcPeeringConnections')).VpcPeeringConnections || []).filter((p) => p.RequesterVpcInfo?.VpcId === rt.VpcId || p.AccepterVpcInfo?.VpcId === rt.VpcId).filter((p) => !['deleted', 'rejected'].includes(p.Status?.Code)).map((p) => ({ value: p.VpcPeeringConnectionId, label: p.VpcPeeringConnectionId, description: `${p.RequesterVpcInfo?.VpcId} ↔ ${p.AccepterVpcInfo?.VpcId}` })),
      instance: async () => (await loaders.instances())
    }[kind.value]
    load().then(setTargets).catch(() => setTargets([]))
  }, [kind, rt.VpcId])
  async function add() {
    const key = { igw: 'GatewayId', nat: 'NatGatewayId', pcx: 'VpcPeeringConnectionId', instance: 'InstanceId' }[kind.value]
    try {
      await aws('ec2', 'CreateRoute', { RouteTableId: rt.RouteTableId, DestinationCidrBlock: dest, [key]: target.value })
      notify('success', `Added route ${dest} → ${target.value}.`)
      setTarget(null)
      onDone()
    } catch (e) {
      notify('error', /RouteAlreadyExists|already exists/i.test(e.name + e.message) ? `A route for ${dest} already exists. Remove it first (the emulator cannot edit routes in place).` : e.message)
    }
  }
  return (
    <Container header={<Header variant="h3" description="Destination, then where to send it.">Add route</Header>}>
      <ColumnLayout columns={4}>
        <Input value={dest} onChange={({ detail }) => setDest(detail.value)} placeholder="0.0.0.0/0" ariaLabel="Destination" />
        <Select selectedOption={kind} onChange={({ detail }) => setKind(detail.selectedOption)} options={TARGETS} ariaLabel="Target type" />
        <Select selectedOption={target} onChange={({ detail }) => setTarget(detail.selectedOption)} options={targets} placeholder="Choose target" empty="None in this VPC" ariaLabel="Target" />
        <Button disabled={!target || !CIDR.test(dest)} onClick={add}>Add route</Button>
      </ColumnLayout>
    </Container>
  )
}

function RouteTableDetail({ id }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={base('Route tables', '#/vpc/route-tables').concat({ text: id, href: `#/vpc/route-tables/${id}` })}
      help={notes.rt}
      load={async () => {
        const rt = (await aws('ec2', 'DescribeRouteTables', { RouteTableIds: [id] })).RouteTables[0]
        const subnets = (await aws('ec2', 'DescribeSubnets', { Filters: [{ Name: 'vpc-id', Values: [rt.VpcId] }] })).Subnets || []
        return { ...rt, subnets }
      }}
      title={(r) => idName(r.RouteTableId, r.Tags)}
      summary={(r) => [
        { label: 'Route table ID', value: r.RouteTableId },
        { label: 'Main', value: r.Associations?.some((a) => a.Main) ? 'Yes' : 'No' },
        { label: 'VPC', value: r.VpcId },
        { label: 'Explicit subnet associations', value: (r.Associations || []).filter((a) => a.SubnetId).length },
        { label: 'Owner', value: r.OwnerId || '000000000000' },
        { label: 'Internet access', value: (r.Routes || []).some((x) => x.GatewayId?.startsWith('igw-')) ? <Badge color="green">Public (internet gateway)</Badge> : (r.Routes || []).some((x) => x.NatGatewayId) ? <Badge color="blue">Private with NAT</Badge> : <Badge>Private</Badge> }
      ]}
      remove={(r) => aws('ec2', 'DeleteRouteTable', { RouteTableId: r.RouteTableId })}
      nameOf={(r) => r.RouteTableId}
      afterDelete="#/vpc/route-tables"
      what="route table"
      tabs={(r, reload) => {
        const assoc = (r.Associations || []).filter((a) => a.SubnetId)
        const free = r.subnets.filter((s) => !assoc.some((a) => a.SubnetId === s.SubnetId))
        return [
          {
            id: 'routes',
            label: 'Routes',
            content: (
              <SpaceBetween size="l">
                <SubTable
                  title="Routes"
                  description="Most specific destination wins."
                  items={(r.Routes || []).map((x, i) => ({ ...x, key: i }))}
                  trackBy="key"
                  columns={[
                    { id: 'dest', header: 'Destination', cell: routeDest },
                    { id: 'target', header: 'Target', cell: routeTarget },
                    { id: 'state', header: 'Status', cell: (x) => <State value={x.State} /> },
                    { id: 'origin', header: 'Propagated', cell: (x) => (x.Origin === 'EnableVgwRoutePropagation' ? 'Yes' : 'No') },
                    {
                      id: 'del',
                      header: '',
                      cell: (x) =>
                        x.GatewayId === 'local' || x.DestinationPrefixListId ? <Box color="text-body-secondary" fontSize="body-s">{x.GatewayId === 'local' ? 'Always present' : 'Managed by endpoint'}</Box> : (
                          <Button variant="inline-link" onClick={async () => {
                            try {
                              await aws('ec2', 'DeleteRoute', { RouteTableId: r.RouteTableId, DestinationCidrBlock: x.DestinationCidrBlock })
                              notify('success', `Removed route ${x.DestinationCidrBlock}.`)
                              reload()
                            } catch (e) { notify('error', e.message) }
                          }}>Remove</Button>
                        )
                    }
                  ]}
                />
                <AddRoute rt={r} onDone={reload} />
              </SpaceBetween>
            )
          },
          {
            id: 'assoc',
            label: 'Subnet associations',
            content: (
              <SpaceBetween size="l">
                <SubTable
                  title="Explicit subnet associations"
                  items={assoc.map((a) => ({ ...a, subnet: r.subnets.find((s) => s.SubnetId === a.SubnetId) }))}
                  trackBy="RouteTableAssociationId"
                  empty="No subnets use this table explicitly."
                  columns={[
                    { id: 's', header: 'Subnet', cell: (a) => idName(a.SubnetId, a.subnet?.Tags) },
                    { id: 'cidr', header: 'IPv4 CIDR', cell: (a) => a.subnet?.CidrBlock || '-' },
                    { id: 'az', header: 'AZ', cell: (a) => a.subnet?.AvailabilityZone || '-' },
                    { id: 'x', header: '', cell: (a) => <Button variant="inline-link" onClick={async () => { try { await aws('ec2', 'DisassociateRouteTable', { AssociationId: a.RouteTableAssociationId }); notify('success', `${a.SubnetId} now uses the main route table.`); reload() } catch (e) { notify('error', e.message) } }}>Disassociate</Button> }
                  ]}
                />
                <AssociateSubnet rt={r} subnets={free} onDone={reload} />
              </SpaceBetween>
            )
          }
        ]
      }}
    />
  )
}

function AssociateSubnet({ rt, subnets, onDone }) {
  const notify = useNotify()
  const [pick, setPick] = useState(null)
  return (
    <Container header={<Header variant="h3" description="A subnet can only use one route table. Associating moves it here.">Associate a subnet</Header>}>
      <SpaceBetween direction="horizontal" size="xs">
        <Select selectedOption={pick} onChange={({ detail }) => setPick(detail.selectedOption)} options={subnets.map((s) => ({ value: s.SubnetId, label: idName(s.SubnetId, s.Tags), description: `${s.AvailabilityZone} · ${s.CidrBlock}` }))} placeholder="Choose subnet" empty="Every subnet in this VPC is associated" />
        <Button disabled={!pick} onClick={async () => {
          try {
            const current = (await aws('ec2', 'DescribeRouteTables', { Filters: [{ Name: 'association.subnet-id', Values: [pick.value] }] })).RouteTables?.[0]
            const a = current?.Associations?.find((x) => x.SubnetId === pick.value)
            if (a) await aws('ec2', 'ReplaceRouteTableAssociation', { AssociationId: a.RouteTableAssociationId, RouteTableId: rt.RouteTableId }).catch(async () => {
              await aws('ec2', 'DisassociateRouteTable', { AssociationId: a.RouteTableAssociationId })
              await aws('ec2', 'AssociateRouteTable', { RouteTableId: rt.RouteTableId, SubnetId: pick.value })
            })
            else await aws('ec2', 'AssociateRouteTable', { RouteTableId: rt.RouteTableId, SubnetId: pick.value })
            notify('success', `${pick.value} now uses ${rt.RouteTableId}.`)
            setPick(null)
            onDone()
          } catch (e) { notify('error', e.message) }
        }}>Associate</Button>
      </SpaceBetween>
    </Container>
  )
}

// ================================================================ INTERNET GATEWAYS
function InternetGateways() {
  return (
    <ResourceTable
      title="Internet gateways"
      description="The door between a VPC and the internet. One per VPC."
      help={notes.igw}
      load={async () => (await aws('ec2', 'DescribeInternetGateways')).InternetGateways || []}
      trackBy="InternetGatewayId"
      nameOf={(g) => g.InternetGatewayId}
      createHref="#/vpc/igws/create"
      createText="Create internet gateway"
      remove={(g) => aws('ec2', 'DeleteInternetGateway', { InternetGatewayId: g.InternetGatewayId })}
      deleteWarning="Detach it from its VPC first."
      actions={(sel) => {
        const g = sel[0]
        const attached = g?.Attachments?.[0]?.VpcId
        return [
          { id: 'detach', text: 'Detach from VPC', disabled: !attached, done: 'Detached.', run: async ([x]) => aws('ec2', 'DetachInternetGateway', { InternetGatewayId: x.InternetGatewayId, VpcId: x.Attachments[0].VpcId }) },
          { id: 'attach', text: 'Attach to VPC', disabled: !!attached || !g, run: async ([x]) => go(`/vpc/igws/${x.InternetGatewayId}/attach`) }
        ]
      }}
      columns={[
        { id: 'name', header: 'Name', cell: (g) => tagName(g.Tags) || '-' },
        { id: 'id', header: 'Internet gateway ID', cell: (g) => g.InternetGatewayId },
        { id: 'state', header: 'State', cell: (g) => <State value={g.Attachments?.[0] ? 'attached' : 'detached'} /> },
        { id: 'vpc', header: 'VPC ID', cell: (g) => g.Attachments?.[0]?.VpcId || '-' }
      ]}
    />
  )
}

function CreateIgw() {
  return (
    <CreateForm
      crumbs={base('Internet gateways', '#/vpc/igws').concat({ text: 'Create', href: '#/vpc/igws/create' })}
      title="Create internet gateway"
      description="After creating it, attach it to a VPC and add a 0.0.0.0/0 route to it."
      help={notes.igw}
      sections={[{ title: 'Internet gateway settings', fields: [
        { id: 'name', label: 'Name tag', placeholder: 'my-igw' },
        { id: 'vpc', label: 'Attach to VPC', type: 'select', description: 'Optional. Only VPCs without a gateway are listed.', loadOptions: freeVpcs }
      ] }]}
      submitText="Create internet gateway"
      onSubmit={async (v) => {
        const g = (await aws('ec2', 'CreateInternetGateway', { ...tagSpec('internet-gateway', v.name) })).InternetGateway
        if (v.vpc) await aws('ec2', 'AttachInternetGateway', { InternetGatewayId: g.InternetGatewayId, VpcId: v.vpc })
        return '#/vpc/igws'
      }}
      cli={(v) => `aws ec2 create-internet-gateway\naws ec2 attach-internet-gateway --internet-gateway-id IGW_ID --vpc-id ${v.vpc || 'VPC_ID'}`}
    />
  )
}

const freeVpcs = async () => {
  const igws = (await aws('ec2', 'DescribeInternetGateways')).InternetGateways || []
  const used = new Set(igws.flatMap((i) => (i.Attachments || []).map((a) => a.VpcId)))
  return (await loaders.vpcs()).filter((o) => !used.has(o.value))
}

function AttachIgw({ id }) {
  return (
    <CreateForm
      crumbs={base('Internet gateways', '#/vpc/igws').concat({ text: `Attach ${id}`, href: `#/vpc/igws/${id}/attach` })}
      title="Attach to VPC"
      description={`Attach ${id} to a VPC. A VPC can have only one internet gateway.`}
      help={notes.igw}
      sections={[{ title: 'VPC', fields: [{ id: 'vpc', label: 'Available VPCs', type: 'select', required: true, loadOptions: freeVpcs, empty: 'Every VPC already has an internet gateway' }] }]}
      submitText="Attach internet gateway"
      onSubmit={async (v) => {
        await aws('ec2', 'AttachInternetGateway', { InternetGatewayId: id, VpcId: v.vpc })
        return '#/vpc/igws'
      }}
      cli={(v) => `aws ec2 attach-internet-gateway --internet-gateway-id ${id} --vpc-id ${v.vpc || 'VPC_ID'}`}
    />
  )
}

// ================================================================ NAT GATEWAYS
function NatGateways() {
  return (
    <ResourceTable
      title="NAT gateways"
      description="Outbound-only internet for private subnets."
      help={notes.nat}
      load={async () => ((await aws('ec2', 'DescribeNatGateways')).NatGateways || []).filter((n) => n.State !== 'deleted')}
      trackBy="NatGatewayId"
      nameOf={(n) => n.NatGatewayId}
      createHref="#/vpc/nat/create"
      createText="Create NAT gateway"
      remove={(n) => aws('ec2', 'DeleteNatGateway', { NatGatewayId: n.NatGatewayId })}
      deleteWarning="Private subnets that route through it lose internet access. Its Elastic IP stays allocated (and billed) until you release it."
      columns={[
        { id: 'name', header: 'Name', cell: (n) => tagName(n.Tags) || '-' },
        { id: 'id', header: 'NAT gateway ID', cell: (n) => n.NatGatewayId },
        { id: 'type', header: 'Connectivity type', cell: (n) => n.ConnectivityType || 'public' },
        { id: 'state', header: 'State', cell: (n) => <State value={n.State} /> },
        { id: 'eip', header: 'Primary public IPv4', cell: (n) => n.NatGatewayAddresses?.[0]?.PublicIp || '-' },
        { id: 'pip', header: 'Primary private IPv4', cell: (n) => n.NatGatewayAddresses?.[0]?.PrivateIp || '-' },
        { id: 'subnet', header: 'Subnet', cell: (n) => n.SubnetId },
        { id: 'vpc', header: 'VPC', cell: (n) => n.VpcId },
        { id: 'created', header: 'Created', cell: (n) => fmtDate(n.CreateTime) }
      ]}
    />
  )
}

function CreateNat() {
  return (
    <CreateForm
      crumbs={base('NAT gateways', '#/vpc/nat').concat({ text: 'Create', href: '#/vpc/nat/create' })}
      title="Create NAT gateway"
      description="Put a public NAT gateway in a PUBLIC subnet, then point private route tables at it."
      help={notes.nat}
      sections={[{ title: 'NAT gateway settings', fields: [
        { id: 'name', label: 'Name', placeholder: 'nat-a' },
        { id: 'mode', label: 'Availability mode', type: 'tiles', default: 'zonal', options: [
          { value: 'zonal', label: 'Zonal', description: 'Lives in one subnet and AZ. Create one per AZ for high availability.' },
          { value: 'regional', label: 'Regional (new, 2025)', description: 'One NAT for the whole VPC. AWS spreads it across AZs and manages the IPs.' }
        ] },
        { id: 'vpc', label: 'VPC', type: 'select', required: true, showIf: (v) => v.mode === 'regional', loadOptions: loaders.vpcs, description: 'Regional NAT gateways belong to a VPC, not a subnet. Not implemented in the emulator yet: you will see its real error.' },
        { id: 'subnet', label: 'Subnet', type: 'select', required: true, showIf: (v) => v.mode === 'zonal', loadOptions: loaders.subnets, description: 'Choose a public subnet (route to an internet gateway).' },
        { id: 'type', label: 'Connectivity type', type: 'radio', default: 'public', showIf: (v) => v.mode === 'zonal', options: [
          { value: 'public', label: 'Public', description: 'Private subnets reach the internet. Needs an Elastic IP.' },
          { value: 'private', label: 'Private', description: 'Reach other VPCs or on-premises only. No internet, no Elastic IP.' }
        ] },
        { id: 'eip', label: 'Elastic IP allocation', type: 'select', showIf: (v) => v.mode === 'zonal' && v.type === 'public', description: 'Choose one, or leave empty to allocate a new one.', loadOptions: async () => ((await aws('ec2', 'DescribeAddresses')).Addresses || []).filter((a) => !a.AssociationId).map((a) => ({ value: a.AllocationId, label: `${a.PublicIp} (${a.AllocationId})` })) }
      ] }]}
      submitText="Create NAT gateway"
      onSubmit={async (v) => {
        if (v.mode === 'regional') {
          await aws('ec2', 'CreateNatGateway', { VpcId: v.vpc, AvailabilityMode: 'regional', ...tagSpec('natgateway', v.name) })
          return '#/vpc/nat'
        }
        let allocation = v.eip
        if (v.type === 'public' && !allocation) allocation = (await aws('ec2', 'AllocateAddress', { Domain: 'vpc' })).AllocationId
        await aws('ec2', 'CreateNatGateway', { SubnetId: v.subnet, ConnectivityType: v.type, ...(v.type === 'public' ? { AllocationId: allocation } : {}), ...tagSpec('natgateway', v.name) })
        return '#/vpc/nat'
      }}
      cli={(v) => (v.mode === 'regional' ? `aws ec2 create-nat-gateway --vpc-id ${v.vpc || 'VPC_ID'} --availability-mode regional` : v.type === 'public' ? `aws ec2 allocate-address --domain vpc\naws ec2 create-nat-gateway --subnet-id ${v.subnet || 'SUBNET_ID'} --allocation-id ${v.eip || 'EIPALLOC_ID'}` : `aws ec2 create-nat-gateway --subnet-id ${v.subnet || 'SUBNET_ID'} --connectivity-type private`)}
    />
  )
}

// ================================================================ SECURITY GROUPS
const PRESETS = [
  { value: 'ssh', label: 'SSH', p: 'tcp', from: 22, to: 22 },
  { value: 'rdp', label: 'RDP', p: 'tcp', from: 3389, to: 3389 },
  { value: 'http', label: 'HTTP', p: 'tcp', from: 80, to: 80 },
  { value: 'https', label: 'HTTPS', p: 'tcp', from: 443, to: 443 },
  { value: 'mysql', label: 'MySQL/Aurora', p: 'tcp', from: 3306, to: 3306 },
  { value: 'postgres', label: 'PostgreSQL', p: 'tcp', from: 5432, to: 5432 },
  { value: 'nfs', label: 'NFS', p: 'tcp', from: 2049, to: 2049 },
  { value: 'tcp', label: 'Custom TCP', p: 'tcp' },
  { value: 'udp', label: 'Custom UDP', p: 'udp' },
  { value: 'icmp', label: 'All ICMP - IPv4', p: 'icmp', from: -1, to: -1 },
  { value: 'all', label: 'All traffic', p: '-1', from: -1, to: -1 }
]
const presetFor = (r) => PRESETS.find((x) => x.p === r.p && x.from === r.from && x.to === r.to && x.from !== undefined) || PRESETS.find((x) => x.p === r.p && x.from === undefined) || PRESETS.at(-1)
const portLabel = (r) => (r.p === '-1' ? 'All' : r.from === -1 ? 'All' : r.from === r.to ? String(r.from) : `${r.from}-${r.to}`)

// Flatten AWS IpPermissions into one row per source.
function flatten(perms) {
  const rows = []
  for (const p of perms || []) {
    const common = { p: p.IpProtocol === '6' ? 'tcp' : p.IpProtocol === '17' ? 'udp' : p.IpProtocol, from: p.FromPort ?? -1, to: p.ToPort ?? -1 }
    for (const r of p.IpRanges || []) rows.push({ ...common, src: r.CidrIp, desc: r.Description || '' })
    for (const r of p.Ipv6Ranges || []) rows.push({ ...common, src: r.CidrIpv6, desc: r.Description || '' })
    for (const r of p.UserIdGroupPairs || []) rows.push({ ...common, src: r.GroupId, desc: r.Description || '' })
    for (const r of p.PrefixListIds || []) rows.push({ ...common, src: r.PrefixListId, desc: r.Description || '' })
  }
  return rows
}
function toPerm(r) {
  const perm = { IpProtocol: r.p }
  if (r.p !== '-1') {
    perm.FromPort = r.from
    perm.ToPort = r.to
  }
  const d = r.desc ? { Description: r.desc } : {}
  if (r.src.startsWith('sg-')) perm.UserIdGroupPairs = [{ GroupId: r.src, ...d }]
  else if (r.src.startsWith('pl-')) perm.PrefixListIds = [{ PrefixListId: r.src, ...d }]
  else if (r.src.includes(':')) perm.Ipv6Ranges = [{ CidrIpv6: r.src, ...d }]
  else perm.IpRanges = [{ CidrIp: r.src, ...d }]
  return perm
}
const same = (a, b) => a.p === b.p && a.from === b.from && a.to === b.to && a.src === b.src

function RuleEditor({ group, egress, onDone, groups }) {
  const notify = useNotify()
  const original = flatten(egress ? group.IpPermissionsEgress : group.IpPermissions)
  const [rows, setRows] = useState(original)
  const [busy, setBusy] = useState(false)
  const set = (i, patch) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const warn = rows.some((r) => !egress && ['0.0.0.0/0', '::/0'].includes(r.src) && [22, 3389].includes(r.from))
  async function save() {
    for (const r of rows) {
      if (!r.src) return notify('error', 'Every rule needs a source.')
      if (r.p !== '-1' && r.p !== 'icmp' && (!(r.from >= 0) || !(r.to >= r.from) || r.to > 65535)) return notify('error', `Bad port range on a ${presetFor(r).label} rule.`)
    }
    const removed = original.filter((o) => !rows.some((r) => same(o, r)))
    const added = rows.filter((r) => !original.some((o) => same(o, r)))
    setBusy(true)
    try {
      const prefix = egress ? 'Egress' : 'Ingress'
      if (removed.length) await aws('ec2', `RevokeSecurityGroup${prefix}`, { GroupId: group.GroupId, IpPermissions: removed.map(toPerm) })
      if (added.length) await aws('ec2', `AuthorizeSecurityGroup${prefix}`, { GroupId: group.GroupId, IpPermissions: added.map(toPerm) })
      notify('success', `Saved ${egress ? 'outbound' : 'inbound'} rules (${added.length} added, ${removed.length} removed).`)
      onDone()
    } catch (e) {
      notify('error', e.message)
    }
    setBusy(false)
  }
  const sgOptions = groups.map((g) => ({ value: g.GroupId, label: `${g.GroupId} (${g.GroupName})` }))
  return (
    <SpaceBetween size="m">
      {warn && <Alert type="warning">SSH or RDP open to the whole internet (0.0.0.0/0). Prefer your own IP, Session Manager, or EC2 Instance Connect Endpoint.</Alert>}
      <Table
        variant="embedded"
        items={rows.map((r, i) => ({ ...r, i }))}
        trackBy="i"
        columnDefinitions={[
          { id: 'type', header: 'Type', cell: (r) => <Select selectedOption={{ value: presetFor(r).value, label: presetFor(r).label }} options={PRESETS.map((p) => ({ value: p.value, label: p.label }))} expandToViewport onChange={({ detail }) => { const p = PRESETS.find((x) => x.value === detail.selectedOption.value); set(r.i, { p: p.p, from: p.from ?? 0, to: p.to ?? 0 }) }} /> },
          { id: 'proto', header: 'Protocol', cell: (r) => (r.p === '-1' ? 'All' : r.p.toUpperCase()) },
          { id: 'port', header: 'Port range', cell: (r) => (presetFor(r).from === undefined ? <Input value={r.from === r.to ? String(r.from) : `${r.from}-${r.to}`} onChange={({ detail }) => { const [a, b] = detail.value.split('-').map((x) => Number(x)); set(r.i, { from: a, to: Number.isNaN(b) || b === undefined ? a : b }) }} /> : portLabel(r)) },
          { id: 'src', header: egress ? 'Destination' : 'Source', cell: (r) => <Select selectedOption={{ value: r.src, label: r.src || 'Choose' }} filteringType="manual" expandToViewport onLoadItems={() => {}} options={[{ value: '0.0.0.0/0', label: '0.0.0.0/0', description: 'Anywhere IPv4' }, { value: '::/0', label: '::/0', description: 'Anywhere IPv6' }, { value: '10.0.0.0/16', label: '10.0.0.0/16', description: 'Example VPC range' }, ...sgOptions]} onChange={({ detail }) => set(r.i, { src: detail.selectedOption.value })} /> },
          { id: 'custom', header: 'or type CIDR', cell: (r) => <Input value={r.src} onChange={({ detail }) => set(r.i, { src: detail.value.trim() })} placeholder="203.0.113.10/32" /> },
          { id: 'desc', header: 'Description', cell: (r) => <Input value={r.desc} onChange={({ detail }) => set(r.i, { desc: detail.value })} /> },
          { id: 'x', header: '', cell: (r) => <Button variant="inline-link" onClick={() => setRows((rs) => rs.filter((_, j) => j !== r.i))}>Delete</Button> }
        ]}
        empty={<Box textAlign="center">No rules: {egress ? 'nothing can leave' : 'nothing can come in'}.</Box>}
      />
      <SpaceBetween direction="horizontal" size="xs">
        <Button onClick={() => setRows((r) => [...r, { p: 'tcp', from: 443, to: 443, src: '', desc: '' }])}>Add rule</Button>
        <Button variant="primary" loading={busy} onClick={save}>Save rules</Button>
      </SpaceBetween>
    </SpaceBetween>
  )
}

function SecurityGroups() {
  return (
    <ResourceTable
      title="Security groups"
      description="Stateful, allow-only firewalls attached to network interfaces."
      help={notes.sg}
      load={async () => (await aws('ec2', 'DescribeSecurityGroups')).SecurityGroups || []}
      trackBy="GroupId"
      nameOf={(g) => g.GroupName}
      createHref="#/vpc/sgs/create"
      createText="Create security group"
      remove={(g) => aws('ec2', 'DeleteSecurityGroup', { GroupId: g.GroupId })}
      deleteWarning={(g) => (g?.GroupName === 'default' ? 'Default security groups cannot be deleted.' : 'It must not be in use by any instance or referenced by another group.')}
      columns={[
        { id: 'name', header: 'Name', cell: (g) => tagName(g.Tags) || '-' },
        { id: 'id', header: 'Security group ID', cell: (g) => <Link href={`#/vpc/sgs/${g.GroupId}`}>{g.GroupId}</Link> },
        { id: 'gname', header: 'Security group name', cell: (g) => g.GroupName },
        { id: 'vpc', header: 'VPC ID', cell: (g) => g.VpcId },
        { id: 'desc', header: 'Description', cell: (g) => g.Description },
        { id: 'in', header: 'Inbound rules', cell: (g) => flatten(g.IpPermissions).length },
        { id: 'out', header: 'Outbound rules', cell: (g) => flatten(g.IpPermissionsEgress).length }
      ]}
    />
  )
}

function SecurityGroupDetail({ id }) {
  return (
    <DetailPage
      crumbs={base('Security groups', '#/vpc/sgs').concat({ text: id, href: `#/vpc/sgs/${id}` })}
      help={notes.sg}
      load={async () => {
        const g = (await aws('ec2', 'DescribeSecurityGroups', { GroupIds: [id] })).SecurityGroups[0]
        const all = (await aws('ec2', 'DescribeSecurityGroups')).SecurityGroups || []
        const enis = (await aws('ec2', 'DescribeNetworkInterfaces', { Filters: [{ Name: 'group-id', Values: [id] }] }).catch(() => ({ NetworkInterfaces: [] }))).NetworkInterfaces || []
        return { ...g, all: all.filter((x) => x.VpcId === g.VpcId), enis }
      }}
      title={(g) => `${g.GroupId} - ${g.GroupName}`}
      description={(g) => g.Description}
      summary={(g) => [
        { label: 'Security group name', value: g.GroupName },
        { label: 'Security group ID', value: g.GroupId },
        { label: 'Description', value: g.Description },
        { label: 'VPC ID', value: g.VpcId },
        { label: 'Inbound rules count', value: `${flatten(g.IpPermissions).length} permission entries` },
        { label: 'Outbound rules count', value: `${flatten(g.IpPermissionsEgress).length} permission entries` }
      ]}
      remove={(g) => aws('ec2', 'DeleteSecurityGroup', { GroupId: g.GroupId })}
      nameOf={(g) => g.GroupName}
      afterDelete="#/vpc/sgs"
      what="security group"
      tabs={(g, reload) => [
        { id: 'in', label: 'Inbound rules', content: <Container header={<Header variant="h2" description="Who may connect in. Replies are allowed automatically.">Inbound rules</Header>}><RuleEditor key={JSON.stringify(g.IpPermissions)} group={g} groups={g.all} onDone={reload} /></Container> },
        { id: 'out', label: 'Outbound rules', content: <Container header={<Header variant="h2" description="Where traffic may go. New groups allow all outbound.">Outbound rules</Header>}><RuleEditor key={JSON.stringify(g.IpPermissionsEgress)} group={g} egress groups={g.all} onDone={reload} /></Container> },
        { id: 'eni', label: 'Related resources', content: <SubTable title="Resources using this group" description="Network interfaces (instances, load balancers, endpoints…) that this group protects." items={g.enis} trackBy="NetworkInterfaceId" columns={[{ id: 'id', header: 'Interface', cell: (n) => n.NetworkInterfaceId }, { id: 'desc', header: 'Description', cell: (n) => n.Description || '-' }, { id: 'inst', header: 'Instance', cell: (n) => n.Attachment?.InstanceId || '-' }, { id: 'ip', header: 'Private IP', cell: (n) => n.PrivateIpAddress }]} empty="Not attached to anything." /> }
      ]}
    />
  )
}

function CreateSecurityGroup() {
  return (
    <CreateForm
      crumbs={base('Security groups', '#/vpc/sgs').concat({ text: 'Create', href: '#/vpc/sgs/create' })}
      title="Create security group"
      description="Starts with no inbound rules and all outbound allowed. Add inbound rules after creating it, or pick common ones here."
      help={notes.sg}
      sections={[
        { title: 'Basic details', fields: [
          { id: 'name', label: 'Security group name', required: true, placeholder: 'web-sg', validate: (v) => (/^sg-/i.test(v) ? 'Names cannot start with sg-.' : v.length > 255 ? 'Too long.' : '') },
          { id: 'desc', label: 'Description', required: true, placeholder: 'Allows HTTPS from anywhere', default: '' },
          { id: 'vpc', label: 'VPC', type: 'select', required: true, loadOptions: loaders.vpcs }
        ] },
        { title: 'Inbound rules', description: 'Common starting points. Edit everything on the next page.', fields: [
          { id: 'rules', label: 'Allow', type: 'multiselect', options: [
            { value: 'http', label: 'HTTP 80 from anywhere' },
            { value: 'https', label: 'HTTPS 443 from anywhere' },
            { value: 'ssh-vpc', label: 'SSH 22 from inside the VPC only' },
            { value: 'self', label: 'All traffic from members of this group' }
          ] }
        ] }
      ]}
      submitText="Create security group"
      onSubmit={async (v) => {
        const vpc = (await aws('ec2', 'DescribeVpcs', { VpcIds: [v.vpc] })).Vpcs[0]
        const g = await aws('ec2', 'CreateSecurityGroup', { GroupName: v.name, Description: v.desc, VpcId: v.vpc, ...tagSpec('security-group', v.name) })
        const perms = []
        if (v.rules.includes('http')) perms.push(toPerm({ p: 'tcp', from: 80, to: 80, src: '0.0.0.0/0', desc: 'HTTP' }))
        if (v.rules.includes('https')) perms.push(toPerm({ p: 'tcp', from: 443, to: 443, src: '0.0.0.0/0', desc: 'HTTPS' }))
        if (v.rules.includes('ssh-vpc')) perms.push(toPerm({ p: 'tcp', from: 22, to: 22, src: vpc.CidrBlock, desc: 'SSH from VPC' }))
        if (v.rules.includes('self')) perms.push(toPerm({ p: '-1', from: -1, to: -1, src: g.GroupId, desc: 'Same group' }))
        if (perms.length) await aws('ec2', 'AuthorizeSecurityGroupIngress', { GroupId: g.GroupId, IpPermissions: perms })
        return `#/vpc/sgs/${g.GroupId}`
      }}
      cli={(v) => `aws ec2 create-security-group --group-name ${v.name || 'NAME'} --description "${v.desc || 'DESCRIPTION'}" --vpc-id ${v.vpc || 'VPC_ID'}\naws ec2 authorize-security-group-ingress --group-id SG_ID --protocol tcp --port 443 --cidr 0.0.0.0/0`}
    />
  )
}

// ================================================================ NETWORK ACLs
const PROTO = { '-1': 'All', 6: 'TCP', 17: 'UDP', 1: 'ICMP' }
function NetworkAcls() {
  return (
    <ResourceTable
      title="Network ACLs"
      description="Stateless subnet firewalls with numbered allow and deny rules."
      help={notes.nacl}
      load={async () => (await aws('ec2', 'DescribeNetworkAcls')).NetworkAcls || []}
      trackBy="NetworkAclId"
      nameOf={(n) => n.NetworkAclId}
      createHref="#/vpc/nacls/create"
      createText="Create network ACL"
      remove={(n) => aws('ec2', 'DeleteNetworkAcl', { NetworkAclId: n.NetworkAclId })}
      deleteWarning={(n) => (n?.IsDefault ? 'The default network ACL cannot be deleted.' : 'Move its subnets to another network ACL first.')}
      columns={[
        { id: 'name', header: 'Name', cell: (n) => tagName(n.Tags) || '-' },
        { id: 'id', header: 'Network ACL ID', cell: (n) => <Link href={`#/vpc/nacls/${n.NetworkAclId}`}>{n.NetworkAclId}</Link> },
        { id: 'assoc', header: 'Associated with', cell: (n) => `${(n.Associations || []).length} subnet(s)` },
        { id: 'def', header: 'Default', cell: (n) => (n.IsDefault ? 'Yes' : 'No') },
        { id: 'vpc', header: 'VPC ID', cell: (n) => n.VpcId },
        { id: 'in', header: 'Inbound rules', cell: (n) => (n.Entries || []).filter((e) => !e.Egress).length },
        { id: 'out', header: 'Outbound rules', cell: (n) => (n.Entries || []).filter((e) => e.Egress).length }
      ]}
    />
  )
}

function NaclRules({ acl, egress, onDone }) {
  const notify = useNotify()
  const [num, setNum] = useState('100')
  const [proto, setProto] = useState({ value: '6', label: 'TCP (6)' })
  const [ports, setPorts] = useState('443')
  const [cidr, setCidr] = useState('0.0.0.0/0')
  const [action, setAction] = useState({ value: 'allow', label: 'Allow' })
  const entries = (acl.Entries || []).filter((e) => !!e.Egress === !!egress).sort((a, b) => a.RuleNumber - b.RuleNumber)
  async function add() {
    const [from, to] = ports.split('-').map(Number)
    try {
      await aws('ec2', 'CreateNetworkAclEntry', { NetworkAclId: acl.NetworkAclId, RuleNumber: Number(num), Protocol: proto.value, RuleAction: action.value, Egress: !!egress, CidrBlock: cidr, ...(['6', '17'].includes(proto.value) ? { PortRange: { From: from, To: Number.isNaN(to) || to === undefined ? from : to } } : {}), ...(proto.value === '1' ? { IcmpTypeCode: { Type: -1, Code: -1 } } : {}) })
      notify('success', `Added rule ${num}.`)
      setNum(String(Number(num) + 10))
      onDone()
    } catch (e) {
      notify('error', e.message)
    }
  }
  return (
    <SpaceBetween size="m">
      <SubTable
        title={egress ? 'Outbound rules' : 'Inbound rules'}
        description="Checked from the lowest rule number. The first match decides. * is the final deny."
        items={entries}
        trackBy="RuleNumber"
        columns={[
          { id: 'n', header: 'Rule number', cell: (e) => (e.RuleNumber === 32767 ? '*' : e.RuleNumber) },
          { id: 'p', header: 'Protocol', cell: (e) => PROTO[e.Protocol] || e.Protocol },
          { id: 'ports', header: 'Port range', cell: (e) => (e.PortRange ? (e.PortRange.From === e.PortRange.To ? e.PortRange.From : `${e.PortRange.From}-${e.PortRange.To}`) : 'All') },
          { id: 'src', header: egress ? 'Destination' : 'Source', cell: (e) => e.CidrBlock || e.Ipv6CidrBlock },
          { id: 'a', header: 'Allow/Deny', cell: (e) => <Badge color={e.RuleAction === 'allow' ? 'green' : 'red'}>{e.RuleAction === 'allow' ? 'Allow' : 'Deny'}</Badge> },
          { id: 'x', header: '', cell: (e) => (e.RuleNumber === 32767 ? '' : <Button variant="inline-link" onClick={async () => { try { await aws('ec2', 'DeleteNetworkAclEntry', { NetworkAclId: acl.NetworkAclId, RuleNumber: e.RuleNumber, Egress: !!egress }); onDone() } catch (er) { notify('error', er.message) } }}>Delete</Button>) }
        ]}
      />
      <Container header={<Header variant="h3">Add rule</Header>}>
        <ColumnLayout columns={6}>
          <Input value={num} onChange={({ detail }) => setNum(detail.value)} ariaLabel="Rule number" placeholder="100" />
          <Select selectedOption={proto} onChange={({ detail }) => setProto(detail.selectedOption)} options={[{ value: '6', label: 'TCP (6)' }, { value: '17', label: 'UDP (17)' }, { value: '1', label: 'ICMP (1)' }, { value: '-1', label: 'All traffic' }]} ariaLabel="Protocol" />
          <Input value={ports} disabled={!['6', '17'].includes(proto.value)} onChange={({ detail }) => setPorts(detail.value)} ariaLabel="Port range" placeholder="443 or 1024-65535" />
          <Input value={cidr} onChange={({ detail }) => setCidr(detail.value)} ariaLabel="CIDR" />
          <Select selectedOption={action} onChange={({ detail }) => setAction(detail.selectedOption)} options={[{ value: 'allow', label: 'Allow' }, { value: 'deny', label: 'Deny' }]} ariaLabel="Action" />
          <Button onClick={add} disabled={!(Number(num) >= 1 && Number(num) <= 32766) || !CIDR.test(cidr)}>Add rule</Button>
        </ColumnLayout>
      </Container>
      {!egress && <Box color="text-body-secondary" fontSize="body-s">Remember: NACLs are stateless. If inbound allows 443, outbound must allow the reply on ephemeral ports 1024-65535.</Box>}
    </SpaceBetween>
  )
}

function NaclDetail({ id }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={base('Network ACLs', '#/vpc/nacls').concat({ text: id, href: `#/vpc/nacls/${id}` })}
      help={notes.nacl}
      load={async () => {
        const acl = (await aws('ec2', 'DescribeNetworkAcls', { NetworkAclIds: [id] })).NetworkAcls[0]
        const subnets = (await aws('ec2', 'DescribeSubnets', { Filters: [{ Name: 'vpc-id', Values: [acl.VpcId] }] })).Subnets || []
        const acls = (await aws('ec2', 'DescribeNetworkAcls', { Filters: [{ Name: 'vpc-id', Values: [acl.VpcId] }] })).NetworkAcls || []
        return { ...acl, subnets, acls }
      }}
      title={(a) => idName(a.NetworkAclId, a.Tags)}
      summary={(a) => [
        { label: 'Network ACL ID', value: a.NetworkAclId },
        { label: 'Default', value: a.IsDefault ? 'Yes' : 'No' },
        { label: 'VPC ID', value: a.VpcId },
        { label: 'Associated with', value: `${(a.Associations || []).length} subnet(s)` }
      ]}
      remove={(a) => aws('ec2', 'DeleteNetworkAcl', { NetworkAclId: a.NetworkAclId })}
      nameOf={(a) => a.NetworkAclId}
      afterDelete="#/vpc/nacls"
      what="network ACL"
      tabs={(a, reload) => [
        { id: 'in', label: 'Inbound rules', content: <NaclRules acl={a} onDone={reload} /> },
        { id: 'out', label: 'Outbound rules', content: <NaclRules acl={a} egress onDone={reload} /> },
        {
          id: 'subnets',
          label: 'Subnet associations',
          content: (
            <SubTable
              title="Subnets in this VPC"
              description="Every subnet uses exactly one network ACL. Move a subnet here with Associate."
              items={a.subnets.map((s) => ({ ...s, owner: a.acls.find((x) => x.Associations?.some((as) => as.SubnetId === s.SubnetId)) }))}
              trackBy="SubnetId"
              columns={[
                { id: 's', header: 'Subnet', cell: (s) => idName(s.SubnetId, s.Tags) },
                { id: 'cidr', header: 'IPv4 CIDR', cell: (s) => s.CidrBlock },
                { id: 'acl', header: 'Current network ACL', cell: (s) => s.owner?.NetworkAclId || '-' },
                {
                  id: 'x',
                  header: '',
                  cell: (s) =>
                    s.owner?.NetworkAclId === a.NetworkAclId ? <Badge color="green">Associated</Badge> : (
                      <Button variant="inline-link" onClick={async () => {
                        try {
                          const assoc = s.owner.Associations.find((as) => as.SubnetId === s.SubnetId)
                          await aws('ec2', 'ReplaceNetworkAclAssociation', { AssociationId: assoc.NetworkAclAssociationId, NetworkAclId: a.NetworkAclId })
                          notify('success', `${s.SubnetId} now uses ${a.NetworkAclId}.`)
                          reload()
                        } catch (e) { notify('error', e.message) }
                      }}>Associate</Button>
                    )
                }
              ]}
            />
          )
        }
      ]}
    />
  )
}

function CreateNacl() {
  return (
    <CreateForm
      crumbs={base('Network ACLs', '#/vpc/nacls').concat({ text: 'Create', href: '#/vpc/nacls/create' })}
      title="Create network ACL"
      description="A new custom network ACL denies all traffic until you add rules."
      help={notes.nacl}
      sections={[{ title: 'Network ACL settings', fields: [
        { id: 'name', label: 'Name', placeholder: 'public-nacl' },
        { id: 'vpc', label: 'VPC', type: 'select', required: true, loadOptions: loaders.vpcs }
      ] }]}
      submitText="Create network ACL"
      onSubmit={async (v) => {
        const a = (await aws('ec2', 'CreateNetworkAcl', { VpcId: v.vpc, ...tagSpec('network-acl', v.name) })).NetworkAcl
        return `#/vpc/nacls/${a.NetworkAclId}`
      }}
      cli={(v) => `aws ec2 create-network-acl --vpc-id ${v.vpc || 'VPC_ID'}\naws ec2 create-network-acl-entry --network-acl-id ACL_ID --ingress --rule-number 100 --protocol tcp --port-range From=443,To=443 --cidr-block 0.0.0.0/0 --rule-action allow`}
    />
  )
}

// ================================================================ ENDPOINTS
function Endpoints() {
  return (
    <ResourceTable
      title="Endpoints"
      description="Reach AWS services privately, without an internet gateway or NAT."
      help={notes.vpce}
      load={async () => (await aws('ec2', 'DescribeVpcEndpoints')).VpcEndpoints || []}
      trackBy="VpcEndpointId"
      nameOf={(e) => e.VpcEndpointId}
      createHref="#/vpc/endpoints/create"
      createText="Create endpoint"
      remove={(e) => aws('ec2', 'DeleteVpcEndpoints', { VpcEndpointIds: [e.VpcEndpointId] })}
      deleteWarning="Traffic that used it will go back to the internet path, or fail in a private subnet."
      columns={[
        { id: 'name', header: 'Name', cell: (e) => tagName(e.Tags) || '-' },
        { id: 'id', header: 'VPC endpoint ID', cell: (e) => e.VpcEndpointId },
        { id: 'type', header: 'Endpoint type', cell: (e) => e.VpcEndpointType },
        { id: 'svc', header: 'Service name', cell: (e) => e.ServiceName },
        { id: 'state', header: 'Status', cell: (e) => <State value={e.State} /> },
        { id: 'vpc', header: 'VPC ID', cell: (e) => e.VpcId },
        { id: 'where', header: 'Route tables / subnets', cell: (e) => (e.VpcEndpointType === 'Gateway' ? (e.RouteTableIds || []).join(', ') : (e.SubnetIds || []).join(', ')) || '-' },
        { id: 'created', header: 'Creation time', cell: (e) => fmtDate(e.CreationTimestamp) }
      ]}
    />
  )
}

function CreateEndpoint() {
  return (
    <CreateForm
      crumbs={base('Endpoints', '#/vpc/endpoints').concat({ text: 'Create', href: '#/vpc/endpoints/create' })}
      title="Create endpoint"
      description="Gateway endpoints (S3, DynamoDB) are free route-table entries. Interface endpoints are private IPs in your subnets."
      help={notes.vpce}
      sections={[
        { title: 'Endpoint settings', fields: [
          { id: 'name', label: 'Name tag', placeholder: 's3-endpoint' },
          { id: 'type', label: 'Type', type: 'tiles', default: 'Gateway', options: [
            { value: 'Gateway', label: 'Gateway', description: 'S3 or DynamoDB. Free. Adds a route.' },
            { value: 'Interface', label: 'Interface (PrivateLink)', description: 'Most services. ENI in your subnets, billed per hour.' }
          ] }
        ] },
        { title: 'Service', fields: [
          { id: 'service', label: 'Service name', type: 'select', required: true, loadOptions: async () => (await aws('ec2', 'DescribeVpcEndpointServices')).ServiceNames.filter((s) => s.startsWith('com.amazonaws.us-east-1.')).map((s) => ({ value: s, label: s.replace('com.amazonaws.us-east-1.', ''), description: s })), filterOptions: (o, v) => (v.type === 'Gateway' ? o.filter((x) => ['s3', 'dynamodb'].includes(x.label)) : o.filter((x) => x.label !== 'dynamodb')) }
        ] },
        { title: 'Network settings', fields: [
          { id: 'vpc', label: 'VPC', type: 'select', required: true, loadOptions: loaders.vpcs },
          { id: 'rts', label: 'Route tables', type: 'multiselect', showIf: (v) => v.type === 'Gateway', required: true, loadOptions: async () => (await routeTables()).map((r) => ({ value: r.RouteTableId, label: idName(r.RouteTableId, r.Tags), description: r.VpcId, tags: [r.VpcId] })), filterOptions: byVpc, description: 'Usually the private subnets\' route tables.' },
          { id: 'subnets', label: 'Subnets', type: 'multiselect', showIf: (v) => v.type === 'Interface', required: true, loadOptions: loaders.subnets, filterOptions: byVpc, description: 'One per Availability Zone for high availability.' },
          { id: 'sgs', label: 'Security groups', type: 'multiselect', showIf: (v) => v.type === 'Interface', required: true, loadOptions: async () => (await loaders.securityGroups()).map((o) => ({ ...o, tags: [o.description] })), filterOptions: byVpc, description: 'Must allow HTTPS 443 from your instances.' },
          { id: 'dns', label: 'Enable private DNS name', type: 'toggle', default: true, showIf: (v) => v.type === 'Interface', description: 'Apps keep using the normal service hostname. Needs DNS support and DNS hostnames on the VPC; they are turned on for you if needed.' }
        ] }
      ]}
      submitText="Create endpoint"
      onSubmit={async (v) => {
        const input = { VpcId: v.vpc, ServiceName: v.service, VpcEndpointType: v.type, ...tagSpec('vpc-endpoint', v.name) }
        if (v.type === 'Gateway') input.RouteTableIds = v.rts
        else {
          input.SubnetIds = v.subnets
          input.SecurityGroupIds = v.sgs
          input.PrivateDnsEnabled = !!v.dns
          if (v.dns) {
            await aws('ec2', 'ModifyVpcAttribute', { VpcId: v.vpc, EnableDnsSupport: { Value: true } })
            await aws('ec2', 'ModifyVpcAttribute', { VpcId: v.vpc, EnableDnsHostnames: { Value: true } })
          }
        }
        await aws('ec2', 'CreateVpcEndpoint', input)
        return '#/vpc/endpoints'
      }}
      cli={(v) => (v.type === 'Gateway' ? `aws ec2 create-vpc-endpoint --vpc-id ${v.vpc || 'VPC_ID'} --service-name ${v.service || 'com.amazonaws.us-east-1.s3'} --route-table-ids ${(v.rts || []).join(' ') || 'RTB_ID'}` : `aws ec2 create-vpc-endpoint --vpc-endpoint-type Interface --vpc-id ${v.vpc || 'VPC_ID'} --service-name ${v.service || 'SERVICE'} --subnet-ids ${(v.subnets || []).join(' ') || 'SUBNET_ID'} --security-group-ids ${(v.sgs || []).join(' ') || 'SG_ID'}`)}
    />
  )
}

// ================================================================ PEERING
function Peering() {
  return (
    <ResourceTable
      title="Peering connections"
      description="Private links between two VPCs. Not transitive. In the emulator, Accept and Delete are not implemented yet: requests stay pending."
      help={notes.pcx}
      load={async () => ((await aws('ec2', 'DescribeVpcPeeringConnections')).VpcPeeringConnections || []).filter((p) => p.Status?.Code !== 'deleted')}
      trackBy="VpcPeeringConnectionId"
      nameOf={(p) => p.VpcPeeringConnectionId}
      createHref="#/vpc/peering/create"
      createText="Create peering connection"
      remove={(p) => aws('ec2', 'DeleteVpcPeeringConnection', { VpcPeeringConnectionId: p.VpcPeeringConnectionId })}
      deleteWarning="Routes that point to it become blackholes."
      actions={(sel) => [
        { id: 'accept', text: 'Accept request', disabled: !['pending-acceptance', 'initiating-request'].includes(sel[0]?.Status?.Code), done: 'Accepted.', run: async ([p]) => aws('ec2', 'AcceptVpcPeeringConnection', { VpcPeeringConnectionId: p.VpcPeeringConnectionId }) }
      ]}
      headerExtra={null}
      columns={[
        { id: 'name', header: 'Name', cell: (p) => tagName(p.Tags) || '-' },
        { id: 'id', header: 'Peering connection ID', cell: (p) => p.VpcPeeringConnectionId },
        { id: 'status', header: 'Status', cell: (p) => <State value={p.Status?.Code} /> },
        { id: 'req', header: 'Requester VPC', cell: (p) => `${p.RequesterVpcInfo?.VpcId}${p.RequesterVpcInfo?.CidrBlock ? ` (${p.RequesterVpcInfo.CidrBlock})` : ''}` },
        { id: 'acc', header: 'Accepter VPC', cell: (p) => `${p.AccepterVpcInfo?.VpcId}${p.AccepterVpcInfo?.CidrBlock ? ` (${p.AccepterVpcInfo.CidrBlock})` : ''}` },
        { id: 'region', header: 'Accepter Region', cell: (p) => p.AccepterVpcInfo?.Region || 'us-east-1' }
      ]}
    />
  )
}

function CreatePeering() {
  return (
    <CreateForm
      crumbs={base('Peering connections', '#/vpc/peering').concat({ text: 'Create', href: '#/vpc/peering/create' })}
      title="Create peering connection"
      description="Ask to connect two VPCs. The accepter must accept, then both sides add routes."
      help={notes.pcx}
      info={<NotInEmulator feature="Accepting a peering request" lesson="The emulator keeps new peering connections in pending-acceptance (AcceptVpcPeeringConnection is not implemented). You can still add routes to the pcx- connection to practise the route-table side." />}
      sections={[
        { title: 'Peering connection settings', fields: [
          { id: 'name', label: 'Name', placeholder: 'app-to-shared' },
          { id: 'req', label: 'VPC ID (Requester)', type: 'select', required: true, loadOptions: loaders.vpcs },
          { id: 'acc', label: 'VPC ID (Accepter)', type: 'select', required: true, loadOptions: loaders.vpcs, filterOptions: (o, v) => o.filter((x) => x.value !== v.req), description: 'Same account and Region here. Real AWS also allows other accounts and Regions.' }
        ] }
      ]}
      submitText="Create peering connection"
      onSubmit={async (v) => {
        const vpcs = await vpcsOf()
        const a = vpcs.find((x) => x.VpcId === v.req)
        const b = vpcs.find((x) => x.VpcId === v.acc)
        if (a && b && a.CidrBlock === b.CidrBlock) throw new Error(`Both VPCs use ${a.CidrBlock}. Peered VPCs must not have overlapping CIDR blocks.`)
        await aws('ec2', 'CreateVpcPeeringConnection', { VpcId: v.req, PeerVpcId: v.acc, ...tagSpec('vpc-peering-connection', v.name) })
        return '#/vpc/peering'
      }}
      cli={(v) => `aws ec2 create-vpc-peering-connection --vpc-id ${v.req || 'VPC_A'} --peer-vpc-id ${v.acc || 'VPC_B'}\naws ec2 accept-vpc-peering-connection --vpc-peering-connection-id PCX_ID\naws ec2 create-route --route-table-id RTB_A --destination-cidr-block CIDR_B --vpc-peering-connection-id PCX_ID`}
    />
  )
}

// ================================================================ registry entry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
export default {
  id: 'vpc-extra',
  section: 'Networking and content delivery',
  group: 'Virtual private cloud',
  nav: [
    { text: 'Route tables', href: '#/vpc/route-tables' },
    { text: 'Internet gateways', href: '#/vpc/igws' },
    { text: 'NAT gateways', href: '#/vpc/nat' },
    { text: 'Security groups', href: '#/vpc/sgs' },
    { text: 'Network ACLs', href: '#/vpc/nacls' },
    { text: 'Endpoints', href: '#/vpc/endpoints' },
    { text: 'Peering connections', href: '#/vpc/peering' }
  ],
  routes: [
    r(/^\/vpc\/route-tables$/, () => <RouteTables />, '#/vpc/route-tables', 'table', 'VPC route tables'),
    r(/^\/vpc\/route-tables\/create$/, () => <CreateRouteTable />, '#/vpc/route-tables', 'form', 'Create route table'),
    r(/^\/vpc\/route-tables\/(rtb-[\w-]+)$/, (m) => <RouteTableDetail id={m[1]} />, '#/vpc/route-tables', 'default', (m) => `Route table ${m[1]}`),
    r(/^\/vpc\/igws$/, () => <InternetGateways />, '#/vpc/igws', 'table', 'Internet gateways'),
    r(/^\/vpc\/igws\/create$/, () => <CreateIgw />, '#/vpc/igws', 'form', 'Create internet gateway'),
    r(/^\/vpc\/igws\/(igw-[\w-]+)\/attach$/, (m) => <AttachIgw id={m[1]} />, '#/vpc/igws', 'form', 'Attach internet gateway'),
    r(/^\/vpc\/nat$/, () => <NatGateways />, '#/vpc/nat', 'table', 'NAT gateways'),
    r(/^\/vpc\/nat\/create$/, () => <CreateNat />, '#/vpc/nat', 'form', 'Create NAT gateway'),
    r(/^\/vpc\/sgs$/, () => <SecurityGroups />, '#/vpc/sgs', 'table', 'Security groups'),
    r(/^\/vpc\/sgs\/create$/, () => <CreateSecurityGroup />, '#/vpc/sgs', 'form', 'Create security group'),
    r(/^\/vpc\/sgs\/(sg-[\w-]+)$/, (m) => <SecurityGroupDetail id={m[1]} />, '#/vpc/sgs', 'default', (m) => `Security group ${m[1]}`),
    r(/^\/vpc\/nacls$/, () => <NetworkAcls />, '#/vpc/nacls', 'table', 'Network ACLs'),
    r(/^\/vpc\/nacls\/create$/, () => <CreateNacl />, '#/vpc/nacls', 'form', 'Create network ACL'),
    r(/^\/vpc\/nacls\/(acl-[\w-]+)$/, (m) => <NaclDetail id={m[1]} />, '#/vpc/nacls', 'default', (m) => `Network ACL ${m[1]}`),
    r(/^\/vpc\/endpoints$/, () => <Endpoints />, '#/vpc/endpoints', 'table', 'VPC endpoints'),
    r(/^\/vpc\/endpoints\/create$/, () => <CreateEndpoint />, '#/vpc/endpoints', 'form', 'Create endpoint'),
    r(/^\/vpc\/peering$/, () => <Peering />, '#/vpc/peering', 'table', 'Peering connections'),
    r(/^\/vpc\/peering\/create$/, () => <CreatePeering />, '#/vpc/peering', 'form', 'Create peering connection')
  ],
  tasks: [
    { title: 'Lock down a subnet with a network ACL', sub: 'With VPC network ACLs · 4 mins', href: '#/vpc/nacls/create', check: async () => ((await aws('ec2', 'DescribeNetworkAcls')).NetworkAcls || []).some((n) => !n.IsDefault) },
    { title: 'Build a 3-tier security group chain', sub: 'With security groups · 5 mins', href: '#/vpc/sgs/create', check: async () => ((await aws('ec2', 'DescribeSecurityGroups')).SecurityGroups || []).some((g) => (g.IpPermissions || []).some((p) => (p.UserIdGroupPairs || []).length)) }
  ]
}
