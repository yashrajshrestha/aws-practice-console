// Elastic Load Balancing: load balancers (ALB, NLB), listeners and rules, target groups and targets.
import React, { useEffect, useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Select from '@cloudscape-design/components/select'
import Input from '@cloudscape-design/components/input'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import Toggle from '@cloudscape-design/components/toggle'
import FormField from '@cloudscape-design/components/form-field'
import Multiselect from '@cloudscape-design/components/multiselect'
import Badge from '@cloudscape-design/components/badge'
import { go, useNotify } from '../shell.jsx'
import { aws, tagName, fmtDate, State, ResourceTable, DetailPage, CreateForm, SubTable, NotInEmulator, loaders, crumbs } from '../lib/kit.jsx'

const base = (text, href) => crumbs(['EC2', '#/ec2'], [text, href])
const enc = encodeURIComponent
const dec = decodeURIComponent
const shortArn = (arn) => (arn || '').split('/').slice(-2, -1)[0] || arn

const notes = {
  lb: {
    title: 'Exam notes: load balancers',
    body: (
      <div>
        <ul>
          <li><b>ALB</b> (layer 7, HTTP/HTTPS/gRPC): path, host, header and query routing; targets can be instances, IPs, Lambda. Sticky sessions with cookies. WAF attaches here.</li>
          <li><b>NLB</b> (layer 4, TCP/UDP/TLS): millions of requests per second, ultra-low latency, a <b>static IP / Elastic IP per AZ</b>. Preserves client IP.</li>
          <li><b>GWLB</b> (layer 3, GENEVE port 6081): sends traffic through third-party firewalls/IDS appliances.</li>
          <li>Spread across at least <b>two AZs</b>. Cross-zone load balancing: on by default for ALB (free), off by default for NLB (charged).</li>
          <li>The ALB has a DNS name, not fixed IPs. Point Route 53 at it with an <b>alias</b> record.</li>
          <li>TLS: certificates from ACM; <b>SNI</b> lets one listener serve many domains. Offload TLS at the load balancer.</li>
        </ul>
      </div>
    )
  },
  tg: {
    title: 'Exam notes: target groups',
    body: (
      <div>
        <ul>
          <li>Target types: <b>instance</b>, <b>ip</b> (on-premises or containers), <b>lambda</b>, or an <b>alb</b> behind an NLB.</li>
          <li>Health checks decide where traffic goes. Unhealthy targets are skipped; Auto Scaling can replace them (ELB health checks on the ASG).</li>
          <li><b>Deregistration delay</b> (connection draining, default 300 s): lets in-flight requests finish.</li>
          <li><b>Stickiness</b>: send a user to the same target (load balancer cookie or app cookie). It can unbalance load.</li>
          <li>Weighted target groups on one rule: blue/green and canary releases.</li>
        </ul>
      </div>
    )
  }
}

// ================================================================ LOAD BALANCERS
function LoadBalancers() {
  return (
    <ResourceTable
      title="Load balancers"
      description="Spread incoming traffic across healthy targets in several Availability Zones."
      help={notes.lb}
      load={async () => (await aws('elbv2', 'DescribeLoadBalancers')).LoadBalancers || []}
      trackBy="LoadBalancerArn"
      nameOf={(l) => l.LoadBalancerName}
      createHref="#/elb/create"
      createText="Create load balancer"
      what="load balancer"
      remove={(l) => aws('elbv2', 'DeleteLoadBalancer', { LoadBalancerArn: l.LoadBalancerArn })}
      deleteWarning="Its listeners are deleted too. Target groups and targets stay."
      columns={[
        { id: 'name', header: 'Name', cell: (l) => <Link href={`#/elb/lb/${enc(l.LoadBalancerArn)}`}>{l.LoadBalancerName}</Link> },
        { id: 'dns', header: 'DNS name', cell: (l) => l.DNSName },
        { id: 'state', header: 'State', cell: (l) => <State value={l.State?.Code} /> },
        { id: 'vpc', header: 'VPC ID', cell: (l) => l.VpcId },
        { id: 'az', header: 'Availability Zones', cell: (l) => `${(l.AvailabilityZones || []).length} Availability Zones` },
        { id: 'type', header: 'Type', cell: (l) => l.Type },
        { id: 'scheme', header: 'Scheme', cell: (l) => l.Scheme },
        { id: 'created', header: 'Date created', cell: (l) => fmtDate(l.CreatedTime) }
      ]}
    />
  )
}

function ChooseType() {
  const tile = (title, layer, text, href, disabled) => (
    <Container header={<Header variant="h2" description={layer}>{title}</Header>} footer={<Button variant="primary" disabled={disabled} href={href}>Create</Button>}>
      <Box>{text}</Box>
    </Container>
  )
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Pick the type that matches your traffic.">Compare and select load balancer type</Header>
      <ColumnLayout columns={3}>
        {tile('Application Load Balancer', 'Layer 7 · HTTP, HTTPS, gRPC', 'Flexible routing by path, host, header or query. Targets: instances, IPs, Lambda functions. Best for web apps and microservices.', '#/elb/create/application')}
        {tile('Network Load Balancer', 'Layer 4 · TCP, UDP, TLS', 'Extreme performance and static IPs per Availability Zone. Best for non-HTTP protocols, gaming, IoT and PrivateLink services.', '#/elb/create/network')}
        {tile('Gateway Load Balancer', 'Layer 3 · GENEVE', 'Deploy and scale third-party virtual appliances such as firewalls and intrusion detection. Not practised in this console.', '#', true)}
      </ColumnLayout>
    </SpaceBetween>
  )
}

function CreateLoadBalancer({ type }) {
  const alb = type === 'application'
  return (
    <CreateForm
      crumbs={base('Load balancers', '#/elb').concat({ text: alb ? 'Create Application Load Balancer' : 'Create Network Load Balancer', href: `#/elb/create/${type}` })}
      title={alb ? 'Create Application Load Balancer' : 'Create Network Load Balancer'}
      description={alb ? 'Routes HTTP and HTTPS requests to targets.' : 'Routes TCP, UDP and TLS connections to targets.'}
      help={notes.lb}
      sections={[
        { title: 'Basic configuration', fields: [
          { id: 'name', label: 'Load balancer name', required: true, placeholder: alb ? 'web-alb' : 'tcp-nlb', validate: (v) => (/^[a-zA-Z0-9][a-zA-Z0-9-]{0,30}[a-zA-Z0-9]$/.test(v) && !v.startsWith('internal-') ? '' : 'Up to 32 letters, numbers and hyphens; no hyphen at the start or end.') },
          { id: 'scheme', label: 'Scheme', type: 'radio', default: 'internet-facing', options: [
            { value: 'internet-facing', label: 'Internet-facing', description: 'Public DNS name; needs public subnets with an internet gateway.' },
            { value: 'internal', label: 'Internal', description: 'Private IPs only; for traffic inside the VPC (for example web tier to app tier).' }
          ] }
        ] },
        { title: 'Network mapping', description: 'Pick at least two Availability Zones for high availability.', fields: [
          { id: 'vpc', label: 'VPC', type: 'select', required: true, loadOptions: loaders.vpcs },
          { id: 'subnets', label: 'Mappings (one subnet per Availability Zone)', type: 'multiselect', required: true, loadOptions: loaders.subnets, filterOptions: (o, v) => o.filter((x) => x.tags?.includes(v.vpc)), description: alb ? 'ALBs need subnets in at least two AZs.' : 'Each subnet gets a static IP for the NLB.' }
        ] },
        { title: 'Security groups', fields: [
          { id: 'sgs', label: 'Security groups', type: 'multiselect', required: alb, loadOptions: async () => (await loaders.securityGroups()).map((o) => ({ ...o, tags: [o.description] })), filterOptions: (o, v) => o.filter((x) => x.tags?.includes(v.vpc)), description: alb ? 'Allow HTTP/HTTPS from clients. Targets should then allow traffic only from this security group.' : 'Optional for NLB (supported since 2023).' }
        ] },
        { title: 'Listeners and routing', fields: [
          { id: 'protocol', label: 'Protocol', type: 'select', default: alb ? 'HTTP' : 'TCP', options: (alb ? ['HTTP', 'HTTPS'] : ['TCP', 'UDP', 'TCP_UDP', 'TLS']).map((p) => ({ value: p, label: p })) },
          { id: 'port', label: 'Port', type: 'number', default: alb ? 80 : 80, required: true },
          { id: 'tg', label: 'Default action: forward to', type: 'select', loadOptions: async () => ((await aws('elbv2', 'DescribeTargetGroups')).TargetGroups || []).map((t) => ({ value: t.TargetGroupArn, label: t.TargetGroupName, description: `${t.Protocol || 'lambda'}:${t.Port || ''} · ${t.TargetType} · ${t.VpcId || ''}`, tags: [t.VpcId] })), filterOptions: (o, v) => o.filter((x) => !x.tags?.[0] || x.tags.includes(v.vpc)), description: 'Optional. Leave empty to add a listener later. Create one under Target groups.' },
          { id: 'cert', label: 'Certificate ARN', showIf: (v) => ['HTTPS', 'TLS'].includes(v.protocol), placeholder: 'arn:aws:acm:us-east-1:000000000000:certificate/…', description: 'From ACM. The emulator accepts any ARN.' }
        ] }
      ]}
      submitText="Create load balancer"
      onSubmit={async (v) => {
        if (alb && v.subnets.length < 2) throw new Error('An Application Load Balancer needs subnets in at least two Availability Zones.')
        const lb = (await aws('elbv2', 'CreateLoadBalancer', { Name: v.name, Type: type, Scheme: v.scheme, Subnets: v.subnets, ...(v.sgs?.length ? { SecurityGroups: v.sgs } : {}) })).LoadBalancers[0]
        if (v.tg) {
          await aws('elbv2', 'CreateListener', { LoadBalancerArn: lb.LoadBalancerArn, Protocol: v.protocol, Port: v.port, DefaultActions: [{ Type: 'forward', TargetGroupArn: v.tg }], ...(v.cert ? { Certificates: [{ CertificateArn: v.cert }] } : {}) })
        }
        return `#/elb/lb/${enc(lb.LoadBalancerArn)}`
      }}
      cli={(v) => `aws elbv2 create-load-balancer --name ${v.name || 'NAME'} --type ${type} --scheme ${v.scheme} --subnets ${(v.subnets || []).join(' ') || 'SUBNET_A SUBNET_B'}${v.sgs?.length ? ` --security-groups ${v.sgs.join(' ')}` : ''}\naws elbv2 create-listener --load-balancer-arn LB_ARN --protocol ${v.protocol} --port ${v.port} --default-actions Type=forward,TargetGroupArn=${v.tg || 'TG_ARN'}`}
    />
  )
}

const actionText = (a) => {
  if (!a) return '-'
  if (a.Type === 'forward') {
    const tgs = a.ForwardConfig?.TargetGroups?.length ? a.ForwardConfig.TargetGroups : [{ TargetGroupArn: a.TargetGroupArn, Weight: 1 }]
    return `Forward to ${tgs.map((t) => `${shortArn(t.TargetGroupArn)}${tgs.length > 1 ? ` (weight ${t.Weight})` : ''}`).join(', ')}`
  }
  if (a.Type === 'redirect') return `Redirect to ${a.RedirectConfig?.Protocol || '#{protocol}'}://#{host}:${a.RedirectConfig?.Port || '#{port}'} (${a.RedirectConfig?.StatusCode})`
  if (a.Type === 'fixed-response') return `Return fixed response ${a.FixedResponseConfig?.StatusCode}${a.FixedResponseConfig?.MessageBody ? `: "${a.FixedResponseConfig.MessageBody}"` : ''}`
  return a.Type
}
const condText = (c) => `${c.Field}: ${(c.Values || c.PathPatternConfig?.Values || c.HostHeaderConfig?.Values || []).join(', ')}`

function ActionPicker({ value, onChange, tgs }) {
  return (
    <ColumnLayout columns={3}>
      <Select selectedOption={{ value: value.type, label: { forward: 'Forward to target group', redirect: 'Redirect to HTTPS', fixed: 'Return fixed response' }[value.type] }} options={[{ value: 'forward', label: 'Forward to target group' }, { value: 'redirect', label: 'Redirect to HTTPS' }, { value: 'fixed', label: 'Return fixed response' }]} onChange={({ detail }) => onChange({ ...value, type: detail.selectedOption.value })} ariaLabel="Action" />
      {value.type === 'forward' && <Select selectedOption={tgs.find((t) => t.value === value.tg) || null} options={tgs} onChange={({ detail }) => onChange({ ...value, tg: detail.selectedOption.value })} placeholder="Target group" ariaLabel="Target group" empty="Create a target group first" />}
      {value.type === 'fixed' && <Input value={value.code} onChange={({ detail }) => onChange({ ...value, code: detail.value })} ariaLabel="Status code" placeholder="503" />}
      {value.type === 'fixed' && <Input value={value.body} onChange={({ detail }) => onChange({ ...value, body: detail.value })} ariaLabel="Message" placeholder="Down for maintenance" />}
    </ColumnLayout>
  )
}
const toAction = (a) =>
  a.type === 'forward' ? { Type: 'forward', TargetGroupArn: a.tg }
    : a.type === 'redirect' ? { Type: 'redirect', RedirectConfig: { Protocol: 'HTTPS', Port: '443', StatusCode: 'HTTP_301' } }
      : { Type: 'fixed-response', FixedResponseConfig: { StatusCode: a.code || '503', ContentType: 'text/plain', ...(a.body ? { MessageBody: a.body } : {}) } }

function AddListener({ lb, tgs, onDone }) {
  const notify = useNotify()
  const alb = lb.Type === 'application'
  const [proto, setProto] = useState(alb ? 'HTTP' : 'TCP')
  const [port, setPort] = useState(alb ? '443' : '443')
  const [action, setAction] = useState({ type: alb ? 'redirect' : 'forward', tg: null, code: '503', body: '' })
  const [cert, setCert] = useState('')
  return (
    <Container header={<Header variant="h3" description="A listener checks for connections on a protocol and port.">Add listener</Header>}>
      <SpaceBetween size="s">
        <ColumnLayout columns={3}>
          <FormField label="Protocol"><Select selectedOption={{ value: proto, label: proto }} options={(alb ? ['HTTP', 'HTTPS'] : ['TCP', 'UDP', 'TLS']).map((p) => ({ value: p, label: p }))} onChange={({ detail }) => setProto(detail.selectedOption.value)} /></FormField>
          <FormField label="Port"><Input value={port} onChange={({ detail }) => setPort(detail.value)} /></FormField>
          {['HTTPS', 'TLS'].includes(proto) && <FormField label="Certificate ARN (ACM)"><Input value={cert} onChange={({ detail }) => setCert(detail.value)} placeholder="arn:aws:acm:…" /></FormField>}
        </ColumnLayout>
        <FormField label="Default action"><ActionPicker value={action} onChange={setAction} tgs={tgs} /></FormField>
        <Button onClick={async () => {
          try {
            await aws('elbv2', 'CreateListener', { LoadBalancerArn: lb.LoadBalancerArn, Protocol: proto, Port: Number(port), DefaultActions: [toAction(action)], ...(cert ? { Certificates: [{ CertificateArn: cert }] } : {}) })
            notify('success', `Listener ${proto}:${port} added.`)
            onDone()
          } catch (e) { notify('error', e.message) }
        }}>Add listener</Button>
      </SpaceBetween>
    </Container>
  )
}

function Rules({ listener, tgs, onDone }) {
  const notify = useNotify()
  const [rules, setRules] = useState(null)
  const [field, setField] = useState('path-pattern')
  const [values, setValues] = useState('/api/*')
  const [priority, setPriority] = useState('10')
  const [action, setAction] = useState({ type: 'forward', tg: null, code: '403', body: '' })
  const load = () => aws('elbv2', 'DescribeRules', { ListenerArn: listener.ListenerArn }).then((r) => setRules(r.Rules || [])).catch((e) => notify('error', e.message))
  useEffect(() => { load() }, [listener.ListenerArn])
  return (
    <SpaceBetween size="s">
      <SubTable
        title={`Rules for ${listener.Protocol}:${listener.Port}`}
        description="Checked by priority, lowest number first. The default rule catches everything else."
        items={(rules || []).sort((a, b) => (a.IsDefault ? 1 : b.IsDefault ? -1 : Number(a.Priority) - Number(b.Priority)))}
        trackBy="RuleArn"
        columns={[
          { id: 'p', header: 'Priority', cell: (r) => (r.IsDefault ? 'Default (last)' : r.Priority) },
          { id: 'c', header: 'Conditions (IF)', cell: (r) => (r.IsDefault ? 'If no other rule applies' : (r.Conditions || []).map(condText).join(' AND ')) },
          { id: 'a', header: 'Actions (THEN)', cell: (r) => actionText(r.Actions?.[0]) },
          { id: 'x', header: '', cell: (r) => (r.IsDefault ? '' : <Button variant="inline-link" onClick={async () => { try { await aws('elbv2', 'DeleteRule', { RuleArn: r.RuleArn }); load() } catch (e) { notify('error', e.message) } }}>Delete</Button>) }
        ]}
      />
      {listener.Protocol?.startsWith('HTTP') && (
        <Container header={<Header variant="h3">Add rule</Header>}>
          <SpaceBetween size="s">
            <ColumnLayout columns={3}>
              <FormField label="Condition"><Select selectedOption={{ value: field, label: field }} options={['path-pattern', 'host-header', 'http-request-method', 'source-ip'].map((f) => ({ value: f, label: f }))} onChange={({ detail }) => setField(detail.selectedOption.value)} /></FormField>
              <FormField label="Values (comma separated)"><Input value={values} onChange={({ detail }) => setValues(detail.value)} /></FormField>
              <FormField label="Priority (1-50000)"><Input value={priority} onChange={({ detail }) => setPriority(detail.value)} /></FormField>
            </ColumnLayout>
            <FormField label="Then"><ActionPicker value={action} onChange={setAction} tgs={tgs} /></FormField>
            <Button onClick={async () => {
              try {
                await aws('elbv2', 'CreateRule', { ListenerArn: listener.ListenerArn, Priority: Number(priority), Conditions: [{ Field: field, Values: values.split(',').map((x) => x.trim()).filter(Boolean) }], Actions: [toAction(action)] })
                notify('success', `Rule ${priority} added.`)
                setPriority(String(Number(priority) + 10))
                load()
                onDone?.()
              } catch (e) { notify('error', e.message) }
            }}>Add rule</Button>
          </SpaceBetween>
        </Container>
      )}
    </SpaceBetween>
  )
}

function Attributes({ lb, onDone }) {
  const notify = useNotify()
  const [attrs, setAttrs] = useState(null)
  useEffect(() => { aws('elbv2', 'DescribeLoadBalancerAttributes', { LoadBalancerArn: lb.LoadBalancerArn }).then((r) => setAttrs(Object.fromEntries((r.Attributes || []).map((a) => [a.Key, a.Value])))) }, [lb.LoadBalancerArn])
  if (!attrs) return null
  const save = async (Key, Value) => {
    try {
      await aws('elbv2', 'ModifyLoadBalancerAttributes', { LoadBalancerArn: lb.LoadBalancerArn, Attributes: [{ Key, Value: String(Value) }] })
      setAttrs((a) => ({ ...a, [Key]: String(Value) }))
      notify('success', `Saved ${Key}.`)
    } catch (e) { notify('error', e.message) }
  }
  const alb = lb.Type === 'application'
  return (
    <Container header={<Header variant="h2">Attributes</Header>}>
      <ColumnLayout columns={2}>
        <FormField label="Deletion protection" description="Blocks accidental deletes."><Toggle checked={attrs['deletion_protection.enabled'] === 'true'} onChange={({ detail }) => save('deletion_protection.enabled', detail.checked)}>{attrs['deletion_protection.enabled'] === 'true' ? 'On' : 'Off'}</Toggle></FormField>
        {!alb && <FormField label="Cross-zone load balancing" description="Off by default for NLB; on = even spread across AZs (data transfer charged)."><Toggle checked={attrs['load_balancing.cross_zone.enabled'] === 'true'} onChange={({ detail }) => save('load_balancing.cross_zone.enabled', detail.checked)}>{attrs['load_balancing.cross_zone.enabled'] === 'true' ? 'On' : 'Off'}</Toggle></FormField>}
        {alb && <FormField label="Idle timeout (seconds)" description="Default 60. Raise it for long requests."><Input value={attrs['idle_timeout.timeout_seconds'] || '60'} onChange={({ detail }) => setAttrs((a) => ({ ...a, 'idle_timeout.timeout_seconds': detail.value }))} onBlur={() => save('idle_timeout.timeout_seconds', attrs['idle_timeout.timeout_seconds'])} /></FormField>}
        {alb && <FormField label="HTTP/2" description="On by default."><Toggle checked={attrs['routing.http2.enabled'] !== 'false'} onChange={({ detail }) => save('routing.http2.enabled', detail.checked)}>{attrs['routing.http2.enabled'] !== 'false' ? 'On' : 'Off'}</Toggle></FormField>}
        {alb && <FormField label="Access logs" description="To S3, or (2026) to CloudWatch Logs."><Toggle checked={attrs['access_logs.s3.enabled'] === 'true'} disabled onChange={() => {}}>{attrs['access_logs.s3.enabled'] === 'true' ? 'On' : 'Off (set a bucket to enable)'}</Toggle></FormField>}
      </ColumnLayout>
    </Container>
  )
}

function LoadBalancerDetail({ arn }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={base('Load balancers', '#/elb').concat({ text: shortArn(arn), href: `#/elb/lb/${enc(arn)}` })}
      help={notes.lb}
      load={async () => {
        const lb = (await aws('elbv2', 'DescribeLoadBalancers', { LoadBalancerArns: [arn] })).LoadBalancers[0]
        const listeners = (await aws('elbv2', 'DescribeListeners', { LoadBalancerArn: arn })).Listeners || []
        const tgs = ((await aws('elbv2', 'DescribeTargetGroups')).TargetGroups || []).filter((t) => !t.VpcId || t.VpcId === lb.VpcId).map((t) => ({ value: t.TargetGroupArn, label: t.TargetGroupName, description: `${t.Protocol || 'lambda'}:${t.Port || ''} · ${t.TargetType}` }))
        return { ...lb, listeners, tgs }
      }}
      title={(l) => l.LoadBalancerName}
      description={(l) => `${l.Type === 'application' ? 'Application' : 'Network'} Load Balancer · ${l.Scheme}`}
      summary={(l) => [
        { label: 'Load balancer type', value: l.Type === 'application' ? 'Application' : 'Network' },
        { label: 'Status', value: <State value={l.State?.Code} /> },
        { label: 'VPC', value: l.VpcId },
        { label: 'Scheme', value: l.Scheme },
        { label: 'IP address type', value: l.IpAddressType },
        { label: 'Hosted zone', value: l.CanonicalHostedZoneId || '-' },
        { label: 'Availability Zones', value: (l.AvailabilityZones || []).map((z) => `${z.SubnetId} (${z.ZoneName})`).join(', ') },
        { label: 'Date created', value: fmtDate(l.CreatedTime) },
        { label: 'DNS name', value: <SpaceBetween size="xxs"><Box>{l.DNSName}</Box>{/^127\.0\.0\.1:\d+$/.test(l.DNSName) && <Link external href={`http://${l.DNSName}/`}>Open in a new tab (served by the emulator)</Link>}</SpaceBetween> }
      ]}
      remove={(l) => aws('elbv2', 'DeleteLoadBalancer', { LoadBalancerArn: l.LoadBalancerArn })}
      nameOf={(l) => l.LoadBalancerName}
      afterDelete="#/elb"
      what="load balancer"
      deleteWarning="If deletion protection is on, turn it off under Attributes first."
      tabs={(l, reload) => [
        {
          id: 'listeners',
          label: 'Listeners and rules',
          content: (
            <SpaceBetween size="l">
              <SubTable
                title="Listeners"
                items={l.listeners}
                trackBy="ListenerArn"
                columns={[
                  { id: 'pp', header: 'Protocol:Port', cell: (x) => `${x.Protocol}:${x.Port}` },
                  { id: 'a', header: 'Default action', cell: (x) => actionText(x.DefaultActions?.[0]) },
                  { id: 'ssl', header: 'Security policy', cell: (x) => x.SslPolicy || '-' },
                  { id: 'cert', header: 'Default SSL/TLS certificate', cell: (x) => (x.Certificates || []).map((c) => c.CertificateArn.split('/').pop()).join(', ') || '-' },
                  { id: 'x', header: '', cell: (x) => <Button variant="inline-link" onClick={async () => { try { await aws('elbv2', 'DeleteListener', { ListenerArn: x.ListenerArn }); notify('success', 'Listener deleted.'); reload() } catch (e) { notify('error', e.message) } }}>Delete</Button> }
                ]}
                empty="No listeners: the load balancer accepts no traffic yet."
              />
              {l.listeners.map((x) => <Rules key={x.ListenerArn} listener={x} tgs={l.tgs} />)}
              <AddListener lb={l} tgs={l.tgs} onDone={reload} />
            </SpaceBetween>
          )
        },
        { id: 'net', label: 'Network mapping', content: <SubTable title="Mappings" items={l.AvailabilityZones} trackBy="SubnetId" columns={[{ id: 'z', header: 'Zone', cell: (z) => z.ZoneName }, { id: 's', header: 'Subnet', cell: (z) => z.SubnetId }, { id: 'ip', header: 'IPv4 address', cell: (z) => (z.LoadBalancerAddresses || []).map((a) => a.IpAddress || a.PrivateIPv4Address).join(', ') || (l.Type === 'network' ? 'Assigned by AWS (static per AZ)' : 'Assigned by AWS (changes)') }]} /> },
        { id: 'sec', label: 'Security', content: <SubTable title="Security groups" items={(l.SecurityGroups || []).map((g) => ({ g }))} trackBy="g" columns={[{ id: 'g', header: 'Security group', cell: (x) => <Link href={`#/vpc/sgs/${x.g}`}>{x.g}</Link> }]} empty={l.Type === 'network' ? 'No security groups (optional on NLB).' : 'None'} /> },
        { id: 'attrs', label: 'Attributes', content: <Attributes lb={l} onDone={reload} /> }
      ]}
    />
  )
}

// ================================================================ TARGET GROUPS
function TargetGroups() {
  return (
    <ResourceTable
      title="Target groups"
      description="Where a load balancer sends requests, with health checks."
      help={notes.tg}
      load={async () => (await aws('elbv2', 'DescribeTargetGroups')).TargetGroups || []}
      trackBy="TargetGroupArn"
      nameOf={(t) => t.TargetGroupName}
      createHref="#/elb/tg/create"
      createText="Create target group"
      what="target group"
      remove={(t) => aws('elbv2', 'DeleteTargetGroup', { TargetGroupArn: t.TargetGroupArn })}
      deleteWarning="It must not be used by any listener or rule."
      columns={[
        { id: 'name', header: 'Name', cell: (t) => <Link href={`#/elb/tg/${enc(t.TargetGroupArn)}`}>{t.TargetGroupName}</Link> },
        { id: 'port', header: 'Port', cell: (t) => t.Port || '-' },
        { id: 'proto', header: 'Protocol', cell: (t) => t.Protocol || '-' },
        { id: 'type', header: 'Target type', cell: (t) => t.TargetType },
        { id: 'lb', header: 'Load balancer', cell: (t) => (t.LoadBalancerArns || []).map(shortArn).join(', ') || <Box color="text-status-inactive">None associated</Box> },
        { id: 'vpc', header: 'VPC ID', cell: (t) => t.VpcId || '-' }
      ]}
    />
  )
}

function CreateTargetGroup() {
  return (
    <CreateForm
      crumbs={base('Target groups', '#/elb/tg').concat({ text: 'Create', href: '#/elb/tg/create' })}
      title="Create target group"
      description="Register targets after creating it."
      help={notes.tg}
      sections={[
        { title: 'Basic configuration', fields: [
          { id: 'type', label: 'Choose a target type', type: 'tiles', default: 'instance', columns: 2, options: [
            { value: 'instance', label: 'Instances', description: 'EC2 instances in one VPC. Works with Auto Scaling.' },
            { value: 'ip', label: 'IP addresses', description: 'Containers, on-premises servers, peered VPCs.' },
            { value: 'lambda', label: 'Lambda function', description: 'One function behind an ALB.' },
            { value: 'alb', label: 'Application Load Balancer', description: 'An ALB behind an NLB (static IPs + layer 7 routing).' }
          ] },
          { id: 'name', label: 'Target group name', required: true, placeholder: 'web-tg', validate: (v) => (/^[a-zA-Z0-9-]{1,32}$/.test(v) ? '' : 'Up to 32 letters, numbers and hyphens.') },
          { id: 'protocol', label: 'Protocol', type: 'select', default: 'HTTP', showIf: (v) => v.type !== 'lambda', options: (v) => (v.type === 'alb' ? ['TCP'] : ['HTTP', 'HTTPS', 'TCP', 'UDP', 'TLS', 'TCP_UDP']).map((p) => ({ value: p, label: p, description: ['HTTP', 'HTTPS'].includes(p) ? 'For ALB' : 'For NLB' })) },
          { id: 'port', label: 'Port', type: 'number', default: 80, showIf: (v) => v.type !== 'lambda', required: true },
          { id: 'vpc', label: 'VPC', type: 'select', required: true, showIf: (v) => v.type !== 'lambda', loadOptions: loaders.vpcs, description: 'Instance targets must be in this VPC.' }
        ] },
        { title: 'Health checks', description: 'Targets that fail are taken out of rotation.', fields: [
          { id: 'hcproto', label: 'Health check protocol', type: 'select', default: 'HTTP', showIf: (v) => v.type !== 'lambda', options: ['HTTP', 'HTTPS', 'TCP'].map((p) => ({ value: p, label: p })) },
          { id: 'hcpath', label: 'Health check path', default: '/', showIf: (v) => v.type !== 'lambda' && v.hcproto !== 'TCP' },
          { id: 'healthy', label: 'Healthy threshold', type: 'number', default: 5, showIf: (v) => v.type !== 'lambda' },
          { id: 'interval', label: 'Interval (seconds)', type: 'number', default: 30, showIf: (v) => v.type !== 'lambda' }
        ] }
      ]}
      submitText="Create target group"
      onSubmit={async (v) => {
        const input = { Name: v.name, TargetType: v.type }
        if (v.type !== 'lambda') Object.assign(input, { Protocol: v.protocol, Port: v.port, VpcId: v.vpc, HealthCheckProtocol: v.hcproto, HealthyThresholdCount: v.healthy, HealthCheckIntervalSeconds: v.interval, ...(v.hcproto !== 'TCP' ? { HealthCheckPath: v.hcpath } : {}) })
        const t = (await aws('elbv2', 'CreateTargetGroup', input)).TargetGroups[0]
        return `#/elb/tg/${enc(t.TargetGroupArn)}`
      }}
      cli={(v) => (v.type === 'lambda' ? `aws elbv2 create-target-group --name ${v.name || 'NAME'} --target-type lambda` : `aws elbv2 create-target-group --name ${v.name || 'NAME'} --target-type ${v.type} --protocol ${v.protocol} --port ${v.port} --vpc-id ${v.vpc || 'VPC_ID'} --health-check-path ${v.hcpath}`)}
    />
  )
}

function RegisterTargets({ tg, onDone }) {
  const notify = useNotify()
  const [opts, setOpts] = useState([])
  const [pick, setPick] = useState([])
  const [port, setPort] = useState(String(tg.Port || 80))
  const [ip, setIp] = useState('')
  useEffect(() => {
    if (tg.TargetType === 'instance') loaders.instances().then(async (o) => {
      const inst = (await aws('ec2', 'DescribeInstances')).Reservations.flatMap((r) => r.Instances)
      setOpts(o.map((x) => { const i = inst.find((y) => y.InstanceId === x.value); return { ...x, description: `${x.description} · ${i?.VpcId}`, disabled: i?.VpcId !== tg.VpcId } }))
    })
  }, [tg.TargetGroupArn])
  const register = async (targets) => {
    try {
      await aws('elbv2', 'RegisterTargets', { TargetGroupArn: tg.TargetGroupArn, Targets: targets })
      notify('success', `Registered ${targets.length} target(s).`)
      setPick([])
      onDone()
    } catch (e) { notify('error', e.message) }
  }
  if (tg.TargetType === 'lambda') return <NotInEmulator feature="Lambda targets" lesson="Register a Lambda function ARN; the ALB invokes it with the request as a JSON event. Build functions under Lambda first." />
  return (
    <Container header={<Header variant="h3" description={tg.TargetType === 'instance' ? `Only instances in ${tg.VpcId} can be registered.` : 'Private IPs from this VPC, a peered VPC or on-premises (through VPN/Direct Connect).'}>Register targets</Header>}>
      <ColumnLayout columns={3}>
        {tg.TargetType === 'instance'
          ? <Multiselect selectedOptions={pick} onChange={({ detail }) => setPick(detail.selectedOptions)} options={opts} placeholder="Choose instances" ariaLabel="Instances" />
          : <Input value={ip} onChange={({ detail }) => setIp(detail.value)} placeholder="10.20.0.50" ariaLabel="IP address" />}
        <Input value={port} onChange={({ detail }) => setPort(detail.value)} ariaLabel="Port" />
        <Button onClick={() => register(tg.TargetType === 'instance' ? pick.map((p) => ({ Id: p.value, Port: Number(port) })) : [{ Id: ip.trim(), Port: Number(port) }])} disabled={tg.TargetType === 'instance' ? !pick.length : !ip}>Include as pending and register</Button>
      </ColumnLayout>
    </Container>
  )
}

function TargetGroupDetail({ arn }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={base('Target groups', '#/elb/tg').concat({ text: shortArn(arn), href: `#/elb/tg/${enc(arn)}` })}
      help={notes.tg}
      load={async () => {
        const tg = (await aws('elbv2', 'DescribeTargetGroups', { TargetGroupArns: [arn] })).TargetGroups[0]
        const health = (await aws('elbv2', 'DescribeTargetHealth', { TargetGroupArn: arn })).TargetHealthDescriptions || []
        const attrs = Object.fromEntries(((await aws('elbv2', 'DescribeTargetGroupAttributes', { TargetGroupArn: arn })).Attributes || []).map((a) => [a.Key, a.Value]))
        return { ...tg, health, attrs }
      }}
      title={(t) => t.TargetGroupName}
      summary={(t) => [
        { label: 'Target type', value: t.TargetType },
        { label: 'Protocol : Port', value: t.Protocol ? `${t.Protocol}: ${t.Port}` : '-' },
        { label: 'VPC', value: t.VpcId || '-' },
        { label: 'Load balancer', value: (t.LoadBalancerArns || []).length ? (t.LoadBalancerArns || []).map((a) => <Link key={a} href={`#/elb/lb/${enc(a)}`}>{shortArn(a)}</Link>) : 'None associated' },
        { label: 'Total targets', value: t.health.length },
        { label: 'Healthy', value: <Badge color="green">{t.health.filter((h) => h.TargetHealth?.State === 'healthy').length}</Badge> }
      ]}
      remove={(t) => aws('elbv2', 'DeleteTargetGroup', { TargetGroupArn: t.TargetGroupArn })}
      nameOf={(t) => t.TargetGroupName}
      afterDelete="#/elb/tg"
      what="target group"
      tabs={(t, reload) => [
        {
          id: 'targets',
          label: 'Targets',
          content: (
            <SpaceBetween size="l">
              <SubTable
                title="Registered targets"
                items={t.health.map((h, i) => ({ ...h, k: i }))}
                trackBy="k"
                columns={[
                  { id: 'id', header: 'Target', cell: (h) => h.Target?.Id },
                  { id: 'port', header: 'Port', cell: (h) => h.Target?.Port || '-' },
                  { id: 'az', header: 'Zone', cell: (h) => h.Target?.AvailabilityZone || '-' },
                  { id: 'state', header: 'Health status', cell: (h) => <State value={h.TargetHealth?.State} /> },
                  { id: 'why', header: 'Health status details', cell: (h) => h.TargetHealth?.Description || h.TargetHealth?.Reason || '-' },
                  { id: 'x', header: '', cell: (h) => <Button variant="inline-link" onClick={async () => { try { await aws('elbv2', 'DeregisterTargets', { TargetGroupArn: t.TargetGroupArn, Targets: [{ Id: h.Target.Id, ...(h.Target.Port ? { Port: h.Target.Port } : {}) }] }); notify('success', `Deregistering ${h.Target.Id} (waits ${t.attrs['deregistration_delay.timeout_seconds'] || 300} s on AWS).`); reload() } catch (e) { notify('error', e.message) } }}>Deregister</Button> }
                ]}
                empty="No targets registered."
              />
              <RegisterTargets tg={t} onDone={reload} />
            </SpaceBetween>
          )
        },
        { id: 'hc', label: 'Health checks', content: <Container><ColumnLayout columns={3} variant="text-grid">{[['Protocol', t.HealthCheckProtocol], ['Path', t.HealthCheckPath], ['Port', t.HealthCheckPort], ['Healthy threshold', t.HealthyThresholdCount], ['Unhealthy threshold', t.UnhealthyThresholdCount], ['Timeout', `${t.HealthCheckTimeoutSeconds} s`], ['Interval', `${t.HealthCheckIntervalSeconds} s`], ['Success codes', t.Matcher?.HttpCode || '-']].map(([k, v]) => <div key={k}><Box variant="awsui-key-label">{k}</Box><Box>{v ?? '-'}</Box></div>)}</ColumnLayout></Container> },
        { id: 'attrs', label: 'Attributes', content: <TgAttributes tg={t} onDone={reload} /> }
      ]}
    />
  )
}

function TgAttributes({ tg, onDone }) {
  const notify = useNotify()
  const [delay, setDelay] = useState(tg.attrs['deregistration_delay.timeout_seconds'] || '300')
  const sticky = tg.attrs['stickiness.enabled'] === 'true'
  const save = async (Attributes, msg) => {
    try { await aws('elbv2', 'ModifyTargetGroupAttributes', { TargetGroupArn: tg.TargetGroupArn, Attributes }); notify('success', msg); onDone() } catch (e) { notify('error', e.message) }
  }
  if (tg.TargetType === 'lambda') return <Box>No attributes to edit for Lambda targets here.</Box>
  return (
    <Container header={<Header variant="h2">Attributes</Header>}>
      <ColumnLayout columns={2}>
        <FormField label="Deregistration delay (seconds)" description="Connection draining: time for in-flight requests to finish.">
          <SpaceBetween direction="horizontal" size="xs"><Input value={delay} onChange={({ detail }) => setDelay(detail.value)} /><Button onClick={() => save([{ Key: 'deregistration_delay.timeout_seconds', Value: delay }], 'Deregistration delay saved.')}>Save</Button></SpaceBetween>
        </FormField>
        <FormField label="Stickiness" description="Keep a user on the same target (load balancer cookie).">
          <Toggle checked={sticky} onChange={({ detail }) => save([{ Key: 'stickiness.enabled', Value: String(detail.checked) }, { Key: 'stickiness.type', Value: tg.Protocol?.startsWith('HTTP') ? 'lb_cookie' : 'source_ip' }], detail.checked ? 'Stickiness on.' : 'Stickiness off.')}>{sticky ? `On (${tg.attrs['stickiness.type']})` : 'Off'}</Toggle>
        </FormField>
      </ColumnLayout>
    </Container>
  )
}

// ================================================================ registry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
export default {
  id: 'elb',
  section: 'Compute',
  group: 'Load balancing',
  nav: [
    { text: 'Load balancers', href: '#/elb' },
    { text: 'Target groups', href: '#/elb/tg' }
  ],
  home: { key: 'elb', name: 'ELB', color: '#ED7100', href: '#/elb' },
  routes: [
    r(/^\/elb$/, () => <LoadBalancers />, '#/elb', 'table', 'Load balancers'),
    r(/^\/elb\/create$/, () => <ChooseType />, '#/elb', 'default', 'Choose load balancer type'),
    r(/^\/elb\/create\/(application|network)$/, (m) => <CreateLoadBalancer type={m[1]} />, '#/elb', 'form', 'Create load balancer'),
    r(/^\/elb\/lb\/(.+)$/, (m) => <LoadBalancerDetail arn={dec(m[1])} />, '#/elb', 'default', (m) => `Load balancer ${shortArn(dec(m[1]))}`),
    r(/^\/elb\/tg$/, () => <TargetGroups />, '#/elb/tg', 'table', 'Target groups'),
    r(/^\/elb\/tg\/create$/, () => <CreateTargetGroup />, '#/elb/tg', 'form', 'Create target group'),
    r(/^\/elb\/tg\/(arn.+)$/, (m) => <TargetGroupDetail arn={dec(m[1])} />, '#/elb/tg', 'default', (m) => `Target group ${shortArn(dec(m[1]))}`)
  ],
  tasks: [
    { title: 'Put a load balancer in front of servers', sub: 'With an Application Load Balancer · 6 mins', href: '#/elb/create', check: async () => ((await aws('elbv2', 'DescribeLoadBalancers')).LoadBalancers || []).length > 0 }
  ]
}
