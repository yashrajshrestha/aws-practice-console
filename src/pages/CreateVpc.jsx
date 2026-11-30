import React, { useMemo, useState } from 'react'
import ContentLayout from '@cloudscape-design/components/content-layout'
import Header from '@cloudscape-design/components/header'
import Container from '@cloudscape-design/components/container'
import Form from '@cloudscape-design/components/form'
import FormField from '@cloudscape-design/components/form-field'
import Input from '@cloudscape-design/components/input'
import Tiles from '@cloudscape-design/components/tiles'
import Toggle from '@cloudscape-design/components/toggle'
import RadioGroup from '@cloudscape-design/components/radio-group'
import Alert from '@cloudscape-design/components/alert'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import Grid from '@cloudscape-design/components/grid'
import SpaceBetween from '@cloudscape-design/components/space-between'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import { aws } from '../api.js'
import { go, useHelp, useNotify } from '../App.jsx'

const ZONES = ['us-east-1a', 'us-east-1b']

const notes = (
  <div>
    <h3>The standard design</h3>
    <p>Two Availability Zones, each with a <b>public</b> and a <b>private</b> subnet. Load balancers go public; app servers and databases go private.</p>
    <h3>Internet gateway</h3>
    <p>One per VPC, free. A subnet is public only when its route table sends 0.0.0.0/0 to it.</p>
    <h3>NAT gateway</h3>
    <p>Lets private subnets reach out to the internet, but nothing can reach in. It lives in a <b>public</b> subnet and bills per hour and per GB.</p>
    <p>One NAT gateway is one Availability Zone. For high availability, use <b>one per zone</b>.</p>
    <h3>S3 gateway endpoint</h3>
    <p>Free. Private subnets reach S3 without a NAT gateway, which also saves NAT data charges.</p>
  </div>
)

const tag = (type, name) => [{ ResourceType: type, Tags: [{ Key: 'Name', Value: name }] }]

// Split a /16 into /20 subnets: public ones low, private ones from .128 up, as the real console does.
function plan({ name, cidr, zones, publicOn, privateOn, nat, endpoint }) {
  const [a, b] = cidr.split('.')
  const used = ZONES.slice(0, zones)
  const subnets = []
  used.forEach((az, i) => {
    if (publicOn) subnets.push({ kind: 'public', az, cidr: `${a}.${b}.${i * 16}.0/20`, name: `${name}-public-${az.slice(-1)}` })
    if (privateOn) subnets.push({ kind: 'private', az, cidr: `${a}.${b}.${128 + i * 16}.0/20`, name: `${name}-private-${az.slice(-1)}` })
  })
  return { subnets, hasNat: nat && publicOn && privateOn, hasEndpoint: endpoint }
}

export default function CreateVpc() {
  const notify = useNotify()
  useHelp('Exam notes: building a VPC', notes)
  const [name, setName] = useState('practice')
  const [cidr, setCidr] = useState('10.0.0.0/16')
  const [zones, setZones] = useState('2')
  const [publicOn, setPublicOn] = useState(true)
  const [privateOn, setPrivateOn] = useState(true)
  const [nat, setNat] = useState('none')
  const [endpoint, setEndpoint] = useState(true)
  const [error, setError] = useState('')
  const [log, setLog] = useState([]) // [{ text, state }]
  const [done, setDone] = useState(false)

  const design = useMemo(
    () => plan({ name: name.trim() || 'practice', cidr, zones: Number(zones), publicOn, privateOn, nat: nat === 'one', endpoint }),
    [name, cidr, zones, publicOn, privateOn, nat, endpoint]
  )
  const running = log.length > 0 && !done
  const natPossible = publicOn && privateOn

  async function create() {
    const vpcName = name.trim()
    if (!vpcName) return setError('Give the VPC a name.')
    if (!/^(\d{1,3})\.(\d{1,3})\.0\.0\/16$/.test(cidr) || cidr.split('.').slice(0, 2).some((n) => Number(n) > 255)) {
      return setError('Use a /16 block that ends in .0.0, for example 10.0.0.0/16.')
    }
    if (!publicOn && !privateOn) return setError('Turn on at least one kind of subnet.')
    setError('')
    setDone(false)

    const steps = []
    const step = async (text, fn) => {
      steps.push({ text, state: 'in-progress' })
      setLog([...steps])
      try {
        const result = await fn()
        steps[steps.length - 1].state = 'success'
        setLog([...steps])
        return result
      } catch (e) {
        steps[steps.length - 1] = { text: `${text}: ${e.message}`, state: 'error' }
        setLog([...steps])
        throw e
      }
    }

    try {
      const vpcId = (await step(`VPC ${vpcName} (${cidr})`, () => aws('ec2', 'CreateVpc', { CidrBlock: cidr, TagSpecifications: tag('vpc', vpcName) }))).Vpc.VpcId

      const ids = { public: [], private: [] }
      for (const s of design.subnets) {
        const res = await step(`Subnet ${s.name} (${s.cidr}, ${s.az})`, () =>
          aws('ec2', 'CreateSubnet', { VpcId: vpcId, CidrBlock: s.cidr, AvailabilityZone: s.az, TagSpecifications: tag('subnet', s.name) })
        )
        ids[s.kind].push(res.Subnet.SubnetId)
        if (s.kind === 'public') await aws('ec2', 'ModifySubnetAttribute', { SubnetId: res.Subnet.SubnetId, MapPublicIpOnLaunch: { Value: true } }).catch(() => {})
      }

      const endpointTables = []
      if (publicOn) {
        const igw = (await step('Internet gateway, attached to the VPC', async () => {
          const res = await aws('ec2', 'CreateInternetGateway', { TagSpecifications: tag('internet-gateway', `${vpcName}-igw`) })
          await aws('ec2', 'AttachInternetGateway', { InternetGatewayId: res.InternetGateway.InternetGatewayId, VpcId: vpcId })
          return res
        })).InternetGateway.InternetGatewayId

        await step('Public route table: 0.0.0.0/0 → internet gateway', async () => {
          const rt = (await aws('ec2', 'CreateRouteTable', { VpcId: vpcId, TagSpecifications: tag('route-table', `${vpcName}-public-rt`) })).RouteTable.RouteTableId
          await aws('ec2', 'CreateRoute', { RouteTableId: rt, DestinationCidrBlock: '0.0.0.0/0', GatewayId: igw })
          for (const id of ids.public) await aws('ec2', 'AssociateRouteTable', { RouteTableId: rt, SubnetId: id })
        })
      }

      if (privateOn) {
        let natId = null
        if (design.hasNat) {
          natId = (await step(`NAT gateway in ${design.subnets.find((s) => s.kind === 'public').name}`, async () => {
            const eip = await aws('ec2', 'AllocateAddress', { Domain: 'vpc' })
            return aws('ec2', 'CreateNatGateway', { SubnetId: ids.public[0], AllocationId: eip.AllocationId, TagSpecifications: tag('natgateway', `${vpcName}-nat`) })
          })).NatGateway.NatGatewayId
        }
        await step(natId ? 'Private route table: 0.0.0.0/0 → NAT gateway' : 'Private route table: local traffic only', async () => {
          const rt = (await aws('ec2', 'CreateRouteTable', { VpcId: vpcId, TagSpecifications: tag('route-table', `${vpcName}-private-rt`) })).RouteTable.RouteTableId
          if (natId) await aws('ec2', 'CreateRoute', { RouteTableId: rt, DestinationCidrBlock: '0.0.0.0/0', NatGatewayId: natId })
          for (const id of ids.private) await aws('ec2', 'AssociateRouteTable', { RouteTableId: rt, SubnetId: id })
          endpointTables.push(rt)
        })
      }

      if (design.hasEndpoint) {
        await step('S3 gateway endpoint', () =>
          aws('ec2', 'CreateVpcEndpoint', { VpcId: vpcId, ServiceName: 'com.amazonaws.us-east-1.s3', VpcEndpointType: 'Gateway', RouteTableIds: endpointTables })
        )
      }
      notify('success', `VPC ${vpcName} is ready.`)
    } catch {
      notify('error', 'The VPC was only partly built. See the list for the step that failed.')
    }
    setDone(true)
  }

  const line = (label, value) => (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{value}</div>
    </div>
  )

  return (
    <ContentLayout header={<Header variant="h1" description="Builds the VPC, subnets, gateways and route tables in one go, like 'VPC and more' in the real console.">Create VPC</Header>}>
      <Grid gridDefinition={[{ colspan: { default: 12, m: 7 } }, { colspan: { default: 12, m: 5 } }]}>
        <Form
          errorText={error}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => go('/vpc')}>{done ? 'Back to VPCs' : 'Cancel'}</Button>
              <Button variant="primary" loading={running} onClick={create}>Create VPC</Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">VPC settings</Header>}>
              <SpaceBetween size="l">
                <FormField label="Name" description="Used as a prefix for every resource this builds.">
                  <Input value={name} onChange={({ detail }) => setName(detail.value)} />
                </FormField>
                <FormField label="IPv4 CIDR block" constraintText="A /16 gives 65,536 addresses. Pick a range that does not overlap networks you will connect to.">
                  <Input value={cidr} onChange={({ detail }) => setCidr(detail.value)} />
                </FormField>
              </SpaceBetween>
            </Container>

            <Container header={<Header variant="h2">Subnets</Header>}>
              <SpaceBetween size="l">
                <FormField label="Availability Zones" description="Each subnet lives in exactly one zone.">
                  <Tiles
                    columns={2}
                    value={zones}
                    onChange={({ detail }) => setZones(detail.value)}
                    items={[
                      { value: '1', label: '1 zone', description: 'Cheaper, but one zone failing takes everything down.' },
                      { value: '2', label: '2 zones', description: 'Survives the loss of a zone. The usual exam answer.' }
                    ]}
                  />
                </FormField>
                <FormField label="Public subnets" description="For load balancers and anything the internet must reach.">
                  <Toggle checked={publicOn} onChange={({ detail }) => setPublicOn(detail.checked)}>One per zone, with a route to an internet gateway</Toggle>
                </FormField>
                <FormField label="Private subnets" description="For app servers and databases.">
                  <Toggle checked={privateOn} onChange={({ detail }) => setPrivateOn(detail.checked)}>One per zone, with no route from the internet</Toggle>
                </FormField>
              </SpaceBetween>
            </Container>

            <Container header={<Header variant="h2">Outbound access for private subnets</Header>}>
              <SpaceBetween size="l">
                <FormField label="NAT gateway" description="Lets private servers download updates. Nothing outside can start a connection in.">
                  <RadioGroup
                    value={natPossible ? nat : 'none'}
                    onChange={({ detail }) => setNat(detail.value)}
                    items={[
                      { value: 'none', label: 'None', description: 'Private subnets cannot reach the internet at all.' },
                      { value: 'one', label: 'One NAT gateway', description: 'In the first public subnet. Shared by all private subnets.', disabled: !natPossible }
                    ]}
                  />
                </FormField>
                {natPossible && nat === 'one' && Number(zones) > 1 && (
                  <Alert type="warning" header="Single point of failure">
                    If the NAT gateway's zone fails, private subnets in the other zone lose internet access. For high availability, real designs use one NAT gateway per zone.
                  </Alert>
                )}
                <FormField label="S3 gateway endpoint" description="A free, private path to S3 that needs no NAT gateway.">
                  <Toggle checked={endpoint} onChange={({ detail }) => setEndpoint(detail.checked)}>Add an S3 gateway endpoint</Toggle>
                </FormField>
              </SpaceBetween>
            </Container>
          </SpaceBetween>
        </Form>

        <SpaceBetween size="l">
          <Container header={<Header variant="h2" description="What will be created.">Preview</Header>}>
            <SpaceBetween size="m">
              {line('VPC', `${name.trim() || 'practice'} · ${cidr}`)}
              {design.subnets.map((s) => (
                <div key={s.name}>
                  <Box variant="awsui-key-label">{s.kind === 'public' ? 'Public subnet' : 'Private subnet'} · {s.az}</Box>
                  <div>{s.name} · {s.cidr}</div>
                </div>
              ))}
              {publicOn && line('Internet gateway', 'Yes, with a public route table')}
              {privateOn && line('Private route table', design.hasNat ? '0.0.0.0/0 → NAT gateway' : 'Local traffic only')}
              {line('S3 gateway endpoint', design.hasEndpoint ? 'Yes' : 'No')}
            </SpaceBetween>
          </Container>

          {log.length > 0 && (
            <Container header={<Header variant="h2">Progress</Header>}>
              <SpaceBetween size="xs">
                {log.map((l, i) => (
                  <StatusIndicator key={i} type={l.state}>{l.text}</StatusIndicator>
                ))}
                {done && <Box padding={{ top: 's' }}><Button onClick={() => go('/vpc')}>View VPCs and subnets</Button></Box>}
              </SpaceBetween>
            </Container>
          )}
        </SpaceBetween>
      </Grid>
    </ContentLayout>
  )
}
