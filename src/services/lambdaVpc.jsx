// Lambda "VPC" tab: attach a function to subnets and security groups, check its role, and work out
// what it could reach in real AWS (internet, S3, DynamoDB, other AWS APIs, RDS) from route tables,
// NAT gateways, VPC endpoints and security groups. The emulator runs functions without enforcing
// VPC networking, so this check shows what AWS would do: success or a time-out.
import React, { useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Select from '@cloudscape-design/components/select'
import Multiselect from '@cloudscape-design/components/multiselect'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import FormField from '@cloudscape-design/components/form-field'
import Alert from '@cloudscape-design/components/alert'
import Table from '@cloudscape-design/components/table'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import ExpandableSection from '@cloudscape-design/components/expandable-section'
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs'
import { useNotify } from '../shell.jsx'
import { aws, tagName, useData } from '../lib/kit.jsx'
import { tableFor, explain } from '../lib/routes.js'
import { loadNetwork, runChecks, VPC_POLICY } from '../lib/lambdaPaths.js'

const REGION = 'us-east-1'
const errText = (e) => `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`

// ---------- UI ----------
function FixButton({ row, fn, n, reload }) {
  const notify = useNotify()
  const [busy, setBusy] = useState(false)
  const tables = [...new Set(((fn.VpcConfig || {}).SubnetIds || []).map((id) => tableFor(n.subnets.find((s) => s.SubnetId === id) || { SubnetId: id, VpcId: n.vpcId }, n.tables)?.RouteTableId).filter(Boolean))]
  if (row.ok && row.fix !== 'gateway') return null
  if (row.fix === 'gateway') {
    return (
      <Button variant={row.ok ? 'normal' : 'primary'} loading={busy} onClick={async () => {
        setBusy(true)
        try {
          await aws('ec2', 'CreateVpcEndpoint', { VpcId: n.vpcId, ServiceName: `com.amazonaws.${REGION}.${row.id}`, VpcEndpointType: 'Gateway', RouteTableIds: tables })
          notify('success', `Gateway endpoint for ${row.dest} added to ${tables.join(', ')}.`)
          reload()
        } catch (e) { notify('error', errText(e)) }
        setBusy(false)
      }}>{row.ok ? 'Save NAT cost: add gateway endpoint' : 'Add gateway endpoint'}</Button>
    )
  }
  const links = {
    nat: [['Create NAT gateway', '#/vpc/nat/create'], [`Edit routes of ${row.subnet ? tableFor(row.subnet, n.tables)?.RouteTableId || 'route table' : 'route table'}`, row.subnet && tableFor(row.subnet, n.tables) ? `#/vpc/route-tables/${tableFor(row.subnet, n.tables).RouteTableId}` : '#/vpc/route-tables']],
    natsubnet: [['NAT gateways', '#/vpc/nat'], ['Route tables', '#/vpc/route-tables']],
    endpoint: [['Create interface endpoint', '#/vpc/endpoints/create']],
    endpointsg: [['Edit endpoint security group', row.sg ? `#/vpc/sgs/${row.sg}` : '#/vpc/sgs']],
    dbsg: [['Edit database security group', row.sg ? `#/vpc/sgs/${row.sg}` : '#/vpc/sgs']],
    egress: [['Edit function security group', `#/vpc/sgs/${(fn.VpcConfig?.SecurityGroupIds || [])[0] || ''}`]]
  }[row.fix]
  return links ? <SpaceBetween direction="horizontal" size="xs">{links.map(([t, h]) => <Link key={t} href={h}>{t}</Link>)}</SpaceBetween> : null
}

const LAB = (
  <ExpandableSection headerText="Practice lab: why does my VPC Lambda time out? (SAA question)" variant="container" defaultExpanded={false}>
    <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 4 }}>
      <li>VPC → <b>Create VPC</b>: "VPC and more", 2 AZs, NAT gateways <b>None</b>, VPC endpoints <b>None</b>.</li>
      <li>Here, pick that VPC, its two <b>private</b> subnets and a security group, then <b>Save</b>. If the role check fails, click <b>Add VPC access to role</b> (exam point: AWSLambdaVPCAccessExecutionRole).</li>
      <li>Read the path check: Internet, DynamoDB, S3 all <b>time out</b>. Try putting the function in a <b>public</b> subnet: still no internet (no public IP).</li>
      <li>Click <b>Add gateway endpoint</b> on DynamoDB → it turns green (free, private).</li>
      <li>Create a <b>NAT gateway</b> in a public subnet, add a route <code>0.0.0.0/0 → nat-…</code> to the private route table → Internet turns green, and SQS / Secrets Manager go through NAT.</li>
      <li>Optional: create an <b>RDS</b> database in the VPC and allow its port from the function's security group.</li>
    </ol>
  </ExpandableSection>
)

export default function VpcTab({ fn, reload }) {
  const notify = useNotify()
  const vc = fn.VpcConfig || {}
  const { data: n, reload: reloadNet } = useData(() => loadNetwork(aws, fn), [fn.LastModified, JSON.stringify(vc)])
  const [vpc, setVpc] = useState(null)
  const [subnetSel, setSubnetSel] = useState(null)
  const [sgSel, setSgSel] = useState(null)
  const [opts, setOpts] = useState({ subnets: [], sgs: [] })
  const [busy, setBusy] = useState(false)
  const refresh = () => { reload(); reloadNet() }

  // keep: start the form with the function's current subnets and security groups (Edit).
  async function pickVpc(o, keep = false) {
    setVpc(o)
    setSubnetSel([])
    setSgSel([])
    const f = [{ Name: 'vpc-id', Values: [o.value] }]
    const [s, g, t] = await Promise.all([aws('ec2', 'DescribeSubnets', { Filters: f }), aws('ec2', 'DescribeSecurityGroups', { Filters: f }), aws('ec2', 'DescribeRouteTables', { Filters: f })])
    const next = {
      subnets: (s.Subnets || []).map((x) => { const k = explain(x, t.RouteTables || []).kind; return { value: x.SubnetId, label: `${tagName(x.Tags) || x.SubnetId}`, description: `${x.SubnetId} · ${x.AvailabilityZone} · ${x.CidrBlock}`, tags: [k] } }),
      sgs: (g.SecurityGroups || []).map((x) => ({ value: x.GroupId, label: x.GroupName, description: x.GroupId }))
    }
    setOpts(next)
    if (keep) {
      setSubnetSel(next.subnets.filter((x) => (vc.SubnetIds || []).includes(x.value)))
      setSgSel(next.sgs.filter((x) => (vc.SecurityGroupIds || []).includes(x.value)))
    }
  }

  async function save(SubnetIds, SecurityGroupIds) {
    setBusy(true)
    try {
      await aws('lambda', 'UpdateFunctionConfiguration', { FunctionName: fn.FunctionName, VpcConfig: { SubnetIds, SecurityGroupIds } })
      notify('success', SubnetIds.length ? 'Function attached to the VPC.' : 'Function detached from the VPC: it uses the Lambda service network again.')
      setVpc(null)
      refresh()
    } catch (e) { notify('error', errText(e)) }
    setBusy(false)
  }

  if (!n) return <Box>Loading network…</Box>
  const inVpc = !!(vc.VpcId && (vc.SubnetIds || []).length)
  const result = inVpc && n.subnets ? runChecks(fn, n) : null
  const editing = vpc || !inVpc

  return (
    <SpaceBetween size="l">
      {LAB}
      {!n.roleOk && (
        <Alert type="error" header="The execution role cannot create network interfaces"
          action={<Button onClick={async () => { try { await aws('iam', 'AttachRolePolicy', { RoleName: n.roleName, PolicyArn: VPC_POLICY }); notify('success', `Attached AWSLambdaVPCAccessExecutionRole to ${n.roleName}.`); reloadNet() } catch (e) { notify('error', errText(e)) } }}>Add VPC access to role</Button>}>
          A function in a VPC needs <code>ec2:CreateNetworkInterface</code>, <code>DescribeNetworkInterfaces</code> and <code>DeleteNetworkInterface</code> (the AWS managed policy <b>AWSLambdaVPCAccessExecutionRole</b>). Without them, saving VPC settings fails with InvalidParameterValueException.
        </Alert>
      )}

      <Container header={<Header variant="h2" description="Lambda puts a network interface (ENI) in each chosen subnet. Pick private subnets in at least two Availability Zones." actions={inVpc && !vpc && <SpaceBetween direction="horizontal" size="xs"><Button onClick={() => pickVpc(n.vpcs.map((v) => ({ value: v.VpcId, label: v.VpcId })).find((o) => o.value === vc.VpcId), true)}>Edit</Button><Button loading={busy} onClick={() => save([], [])}>Detach from VPC</Button></SpaceBetween>}>VPC</Header>}>
        {inVpc && !vpc ? (
          <KeyValuePairs columns={3} items={[
            { label: 'VPC', value: vc.VpcId },
            { label: 'Subnets', value: (vc.SubnetIds || []).map((id) => { const s = n.subnets?.find((x) => x.SubnetId === id); return <div key={id}>{id}{s ? ` · ${s.AvailabilityZone} · ${explain(s, n.tables).kind}` : ''}</div> }) },
            { label: 'Security groups', value: (vc.SecurityGroupIds || []).map((id) => <div key={id}><Link href={`#/vpc/sgs/${id}`}>{id}</Link></div>) }
          ]} />
        ) : (
          <SpaceBetween size="m">
            {!inVpc && <Box color="text-body-secondary">Not connected to a VPC. The function runs in the Lambda service's own network: it can reach the internet and AWS APIs, but <b>not</b> private resources such as an RDS database in your VPC.</Box>}
            <FormField label="VPC"><Select selectedOption={vpc} placeholder="Choose a VPC" options={n.vpcs.map((v) => ({ value: v.VpcId, label: `${tagName(v.Tags) || v.VpcId}${v.IsDefault ? ' (default)' : ''}`, description: `${v.VpcId} · ${v.CidrBlock}` }))} onChange={({ detail }) => pickVpc(detail.selectedOption)} /></FormField>
            {editing && vpc && (
              <>
                <FormField label="Subnets" description="Tags show public or private (from the route table)."><Multiselect selectedOptions={subnetSel || []} options={opts.subnets} onChange={({ detail }) => setSubnetSel(detail.selectedOptions)} placeholder="Choose subnets" /></FormField>
                <FormField label="Security groups" description="Controls what the function may connect to (egress) and is used by targets to let it in."><Multiselect selectedOptions={sgSel || []} options={opts.sgs} onChange={({ detail }) => setSgSel(detail.selectedOptions)} placeholder="Choose security groups" /></FormField>
                <SpaceBetween direction="horizontal" size="xs">
                  <Button variant="primary" loading={busy} disabled={!subnetSel?.length || !sgSel?.length} onClick={() => save(subnetSel.map((o) => o.value), sgSel.map((o) => o.value))}>Save</Button>
                  {inVpc && <Button variant="link" onClick={() => setVpc(null)}>Cancel</Button>}
                </SpaceBetween>
              </>
            )}
          </SpaceBetween>
        )}
      </Container>

      {result && (
        <Table
          header={<Header variant="h2" counter={`(${result.rows.filter((x) => x.ok).length}/${result.rows.length} reachable)`} description="What this function could reach on real AWS, worked out from route tables, NAT gateways, VPC endpoints and security groups. The local emulator does not block the traffic, so this shows what AWS would do." actions={<Button iconName="refresh" onClick={reloadNet}>Re-check</Button>}>Network path check</Header>}
          items={result.rows} trackBy="id" wrapLines
          columnDefinitions={[
            { id: 'd', header: 'Destination', cell: (x) => <b>{x.dest}</b> },
            { id: 'r', header: 'Result', width: 180, cell: (x) => (x.ok ? <StatusIndicator type="success">{x.via === 'nat' && x.id !== 'internet' ? 'Reachable via NAT' : 'Reachable'}</StatusIndicator> : <StatusIndicator type="error">Times out</StatusIndicator>) },
            { id: 'w', header: 'Why', cell: (x) => x.why },
            { id: 'f', header: 'Fix', cell: (x) => <FixButton row={x} fn={fn} n={n} reload={reloadNet} /> }
          ]}
        />
      )}
    </SpaceBetween>
  )
}
