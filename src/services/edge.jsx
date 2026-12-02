// Route 53 (hosted zones, records with every routing policy, alias, health checks, test DNS answer)
// and CloudFront (distributions with S3 + OAC, behaviours, invalidations, enable/disable/delete).
import React, { useEffect, useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Input from '@cloudscape-design/components/input'
import Select from '@cloudscape-design/components/select'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import FormField from '@cloudscape-design/components/form-field'
import Alert from '@cloudscape-design/components/alert'
import Badge from '@cloudscape-design/components/badge'
import { useNotify } from '../shell.jsx'
import { aws, fmtDate, State, ResourceTable, DetailPage, CreateForm, SubTable, Json, crumbs } from '../lib/kit.jsx'

const enc = encodeURIComponent
const dec = decodeURIComponent
const errText = (e) => `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`
const zid = (id) => id.replace('/hostedzone/', '')
const dot = (n) => (n.endsWith('.') ? n : `${n}.`)

// ================================================================ ROUTE 53
const r53Notes = {
  title: 'Exam notes: Route 53',
  body: (
    <div>
      <ul>
        <li><b>Public</b> hosted zone answers the internet; <b>private</b> hosted zone answers only inside the VPCs you associate.</li>
        <li><b>Alias</b> records point to AWS resources (ALB, CloudFront, S3 website, API Gateway) for free, and work at the zone <b>apex</b>. A CNAME cannot be at the apex.</li>
        <li>Routing policies: <b>simple</b>; <b>weighted</b> (split traffic, blue/green); <b>latency</b> (closest Region by latency); <b>failover</b> (active-passive with a health check); <b>geolocation</b> (by user's country, compliance); <b>geoproximity</b> (with bias); <b>multivalue answer</b> (up to 8 healthy records); <b>IP-based</b>.</li>
        <li>Health checks monitor endpoints, other health checks, or CloudWatch alarms (for private resources).</li>
        <li>TTL: how long resolvers cache an answer. Lower it before a migration.</li>
        <li>Route 53 Resolver endpoints connect VPC DNS with on-premises DNS (hybrid). Global Resolver (2026) for internet-wide private DNS.</li>
      </ul>
    </div>
  )
}

function Zones() {
  return (
    <ResourceTable
      title="Hosted zones"
      description="Containers for the DNS records of a domain."
      help={r53Notes}
      load={async () => (await aws('route53', 'ListHostedZones')).HostedZones || []}
      trackBy="Id"
      nameOf={(z) => z.Name}
      createHref="#/route53/create"
      createText="Create hosted zone"
      what="hosted zone"
      remove={(z) => aws('route53', 'DeleteHostedZone', { Id: z.Id })}
      deleteWarning="Delete every record except NS and SOA first."
      columns={[
        { id: 'n', header: 'Hosted zone name', cell: (z) => <Link href={`#/route53/zone/${zid(z.Id)}`}>{z.Name}</Link> },
        { id: 't', header: 'Type', cell: (z) => (z.Config?.PrivateZone ? 'Private' : 'Public') },
        { id: 'c', header: 'Record count', cell: (z) => z.ResourceRecordSetCount },
        { id: 'd', header: 'Description', cell: (z) => z.Config?.Comment || '-' },
        { id: 'i', header: 'Hosted zone ID', cell: (z) => zid(z.Id) }
      ]}
    />
  )
}

function CreateZone() {
  return (
    <CreateForm
      crumbs={crumbs(['Route 53', '#/route53'], ['Hosted zones', '#/route53'], ['Create', '#/route53/create'])}
      title="Create hosted zone"
      help={r53Notes}
      sections={[{ title: 'Hosted zone configuration', fields: [
        { id: 'name', label: 'Domain name', required: true, placeholder: 'example.com', validate: (v) => (/^([a-z0-9-]+\.)+[a-z0-9-]+\.?$/i.test(v) ? '' : 'Enter a domain like example.com') },
        { id: 'desc', label: 'Description', placeholder: 'Practice domain' },
        { id: 'type', label: 'Type', type: 'tiles', default: 'public', options: [{ value: 'public', label: 'Public hosted zone', description: 'Routes internet traffic. $0.50/month.' }, { value: 'private', label: 'Private hosted zone', description: 'Routes traffic within VPCs.' }] },
        { id: 'vpc', label: 'VPC to associate', type: 'select', showIf: (v) => v.type === 'private', required: true, loadOptions: async () => ((await aws('ec2', 'DescribeVpcs')).Vpcs || []).map((x) => ({ value: x.VpcId, label: x.VpcId, description: x.CidrBlock })), description: 'The VPC needs DNS resolution and DNS hostnames turned on.' }
      ] }]}
      submitText="Create hosted zone"
      onSubmit={async (v) => {
        const z = (await aws('route53', 'CreateHostedZone', { Name: v.name, CallerReference: `pc-${Date.now()}`, HostedZoneConfig: { Comment: v.desc || '', PrivateZone: v.type === 'private' }, ...(v.type === 'private' ? { VPC: { VPCRegion: 'us-east-1', VPCId: v.vpc } } : {}) })).HostedZone
        return `#/route53/zone/${zid(z.Id)}`
      }}
      cli={(v) => `aws route53 create-hosted-zone --name ${v.name || 'example.com'} --caller-reference $(date +%s)${v.type === 'private' ? ` --vpc VPCRegion=us-east-1,VPCId=${v.vpc || 'VPC_ID'}` : ''}`}
    />
  )
}

const policyOf = (r) => (r.Weight !== undefined ? 'Weighted' : r.Failover ? 'Failover' : r.Region ? 'Latency' : r.GeoLocation ? 'Geolocation' : r.MultiValueAnswer ? 'Multivalue answer' : 'Simple')
const diffOf = (r) => (r.Weight !== undefined ? `${r.SetIdentifier} (weight ${r.Weight})` : r.Failover ? `${r.SetIdentifier} (${r.Failover})` : r.Region ? `${r.SetIdentifier} (${r.Region})` : r.GeoLocation ? `${r.SetIdentifier} (${r.GeoLocation.CountryCode || r.GeoLocation.ContinentCode || '*'})` : '-')

function AddRecord({ zone, onDone }) {
  const notify = useNotify()
  const [name, setName] = useState('www')
  const [type, setType] = useState({ value: 'A', label: 'A - IPv4 address' })
  const [alias, setAlias] = useState(false)
  const [target, setTarget] = useState(null)
  const [targets, setTargets] = useState([])
  const [value, setValue] = useState('203.0.113.10')
  const [ttl, setTtl] = useState('300')
  const [policy, setPolicy] = useState({ value: 'simple', label: 'Simple routing' })
  const [setId, setSetId] = useState('blue')
  const [extra, setExtra] = useState('90')
  const [hc, setHc] = useState(null)
  const [hcs, setHcs] = useState([])
  useEffect(() => {
    aws('route53', 'ListHealthChecks').then((r) => setHcs([{ value: '', label: 'No health check' }, ...(r.HealthChecks || []).map((h) => ({ value: h.Id, label: `${h.HealthCheckConfig.IPAddress || h.HealthCheckConfig.FullyQualifiedDomainName}:${h.HealthCheckConfig.Port}${h.HealthCheckConfig.ResourcePath || ''}`, description: h.Id }))]))
    ;(async () => {
      const lbs = ((await aws('elbv2', 'DescribeLoadBalancers').catch(() => ({}))).LoadBalancers || []).map((l) => ({ value: JSON.stringify({ HostedZoneId: l.CanonicalHostedZoneId, DNSName: l.DNSName }), label: `Load balancer: ${l.LoadBalancerName}`, description: l.DNSName }))
      const cf = (((await aws('cloudfront', 'ListDistributions').catch(() => ({}))).DistributionList || {}).Items || []).map((d) => ({ value: JSON.stringify({ HostedZoneId: 'Z2FDTNDATAQYW2', DNSName: d.DomainName }), label: `CloudFront: ${d.Id}`, description: d.DomainName }))
      setTargets([...lbs, ...cf])
    })()
  }, [])
  async function save() {
    const full = name ? `${name}.${zone.Name}` : zone.Name
    const rr = { Name: full, Type: type.value }
    if (alias) {
      if (!target) return notify('error', 'Choose an alias target.')
      rr.AliasTarget = { ...JSON.parse(target.value), EvaluateTargetHealth: true }
    } else {
      rr.TTL = Number(ttl)
      rr.ResourceRecords = value.split(/\n|,/).map((x) => x.trim()).filter(Boolean).map((Value) => ({ Value }))
    }
    if (policy.value !== 'simple') rr.SetIdentifier = setId
    if (policy.value === 'weighted') rr.Weight = Number(extra)
    if (policy.value === 'latency') rr.Region = extra || 'us-east-1'
    if (policy.value === 'failover') rr.Failover = extra === 'SECONDARY' ? 'SECONDARY' : 'PRIMARY'
    if (policy.value === 'geolocation') rr.GeoLocation = extra === '*' ? { CountryCode: '*' } : { CountryCode: extra.toUpperCase() }
    if (policy.value === 'multivalue') rr.MultiValueAnswer = true
    if (hc?.value) rr.HealthCheckId = hc.value
    try {
      await aws('route53', 'ChangeResourceRecordSets', { HostedZoneId: zone.Id, ChangeBatch: { Changes: [{ Action: 'CREATE', ResourceRecordSet: rr }] } })
      notify('success', `Record ${full} ${type.value} created.`)
      onDone()
    } catch (e) { notify('error', errText(e)) }
  }
  const hint = { weighted: 'Weight (0-255)', latency: 'Region (e.g. us-east-1)', failover: 'PRIMARY or SECONDARY', geolocation: 'Country code (e.g. NP) or *' }[policy.value]
  return (
    <Container header={<Header variant="h3" description="Quick create record">Create record</Header>}>
      <SpaceBetween size="s">
        <ColumnLayout columns={3}>
          <FormField label="Record name" description={`.${zone.Name}`}><Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="(blank = apex)" /></FormField>
          <FormField label="Record type"><Select selectedOption={type} onChange={({ detail }) => setType(detail.selectedOption)} options={[['A', 'IPv4 address'], ['AAAA', 'IPv6 address'], ['CNAME', 'Another domain name'], ['MX', 'Mail server'], ['TXT', 'Text'], ['CAA', 'Allowed certificate authorities']].map(([v, l]) => ({ value: v, label: `${v} - ${l}` }))} /></FormField>
          <FormField label="Alias"><Select selectedOption={{ value: alias ? 'y' : 'n', label: alias ? 'Alias to AWS resource' : 'No (enter a value)' }} onChange={({ detail }) => setAlias(detail.selectedOption.value === 'y')} options={[{ value: 'n', label: 'No (enter a value)' }, { value: 'y', label: 'Alias to AWS resource' }]} /></FormField>
        </ColumnLayout>
        {alias ? (
          <FormField label="Route traffic to"><Select selectedOption={target} onChange={({ detail }) => setTarget(detail.selectedOption)} options={targets} placeholder="Choose load balancer or CloudFront distribution" empty="Create a load balancer or distribution first" /></FormField>
        ) : (
          <ColumnLayout columns={2}>
            <FormField label="Value" description="One per line or comma separated."><Input value={value} onChange={({ detail }) => setValue(detail.value)} /></FormField>
            <FormField label="TTL (seconds)"><Input value={ttl} onChange={({ detail }) => setTtl(detail.value)} /></FormField>
          </ColumnLayout>
        )}
        <ColumnLayout columns={4}>
          <FormField label="Routing policy"><Select selectedOption={policy} onChange={({ detail }) => { setPolicy(detail.selectedOption); setExtra({ weighted: '90', latency: 'us-east-1', failover: 'PRIMARY', geolocation: 'NP' }[detail.selectedOption.value] || '') }} options={[['simple', 'Simple routing'], ['weighted', 'Weighted'], ['latency', 'Latency'], ['failover', 'Failover'], ['geolocation', 'Geolocation'], ['multivalue', 'Multivalue answer']].map(([v, l]) => ({ value: v, label: l }))} /></FormField>
          {policy.value !== 'simple' && <FormField label="Record ID"><Input value={setId} onChange={({ detail }) => setSetId(detail.value)} /></FormField>}
          {hint && <FormField label={hint}><Input value={extra} onChange={({ detail }) => setExtra(detail.value)} /></FormField>}
          {policy.value !== 'simple' && <FormField label="Health check"><Select selectedOption={hc} onChange={({ detail }) => setHc(detail.selectedOption)} options={hcs} placeholder="Optional" /></FormField>}
        </ColumnLayout>
        <Button variant="primary" onClick={save}>Create records</Button>
      </SpaceBetween>
    </Container>
  )
}

function TestRecord({ zone }) {
  const notify = useNotify()
  const [name, setName] = useState(`www.${zone.Name}`)
  const [type, setType] = useState('A')
  const [res, setRes] = useState(null)
  return (
    <Container header={<Header variant="h3" description="Ask Route 53 what it would answer (TestDNSAnswer)." actions={<Button onClick={async () => { try { setRes(await aws('route53', 'TestDNSAnswer', { HostedZoneId: zone.Id, RecordName: name, RecordType: type })) } catch (e) { notify('error', errText(e)) } }}>Get response</Button>}>Test record</Header>}>
      <SpaceBetween size="s">
        <ColumnLayout columns={2}><Input value={name} onChange={({ detail }) => setName(detail.value)} /><Input value={type} onChange={({ detail }) => setType(detail.value.toUpperCase())} /></ColumnLayout>
        {res && <Box>Response code <b>{res.ResponseCode}</b> · answer {(res.RecordData || []).join(', ') || '(none)'}</Box>}
      </SpaceBetween>
    </Container>
  )
}

function ZonePage({ id }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={crumbs(['Route 53', '#/route53'], ['Hosted zones', '#/route53'], [id, `#/route53/zone/${id}`])}
      help={r53Notes}
      load={async () => {
        const z = (await aws('route53', 'GetHostedZone', { Id: id })).HostedZone
        const recs = (await aws('route53', 'ListResourceRecordSets', { HostedZoneId: id })).ResourceRecordSets || []
        return { ...z, recs }
      }}
      title={(z) => z.Name}
      summary={(z) => [
        { label: 'Type', value: z.Config?.PrivateZone ? 'Private hosted zone' : 'Public hosted zone' },
        { label: 'Hosted zone ID', value: id },
        { label: 'Record count', value: z.ResourceRecordSetCount },
        { label: 'Name servers', value: (z.recs.find((r) => r.Type === 'NS')?.ResourceRecords || []).map((r) => r.Value).join(', ') || '-' }
      ]}
      remove={(z) => aws('route53', 'DeleteHostedZone', { Id: z.Id })}
      nameOf={(z) => z.Name}
      afterDelete="#/route53"
      what="hosted zone"
      deleteWarning="All records except NS and SOA must be deleted first."
      tabs={(z, reload) => [
        {
          id: 'records',
          label: 'Records',
          content: (
            <SpaceBetween size="l">
              <SubTable
                title="Records"
                items={z.recs.map((r, i) => ({ ...r, k: i }))}
                trackBy="k"
                columns={[
                  { id: 'n', header: 'Record name', cell: (r) => r.Name },
                  { id: 't', header: 'Type', cell: (r) => r.Type },
                  { id: 'p', header: 'Routing policy', cell: policyOf },
                  { id: 'd', header: 'Differentiator', cell: diffOf },
                  { id: 'a', header: 'Alias', cell: (r) => (r.AliasTarget ? 'Yes' : 'No') },
                  { id: 'v', header: 'Value/Route traffic to', cell: (r) => (r.AliasTarget ? r.AliasTarget.DNSName : (r.ResourceRecords || []).map((x) => x.Value).join(', ')) },
                  { id: 'ttl', header: 'TTL', cell: (r) => r.TTL ?? '-' },
                  { id: 'h', header: 'Health check', cell: (r) => (r.HealthCheckId ? r.HealthCheckId.slice(0, 8) : '-') },
                  { id: 'x', header: '', cell: (r) => (['NS', 'SOA'].includes(r.Type) && dot(r.Name) === dot(z.Name) ? '' : <Button variant="inline-link" onClick={async () => { const { k, ...rr } = r; try { await aws('route53', 'ChangeResourceRecordSets', { HostedZoneId: z.Id, ChangeBatch: { Changes: [{ Action: 'DELETE', ResourceRecordSet: rr }] } }); reload() } catch (e) { notify('error', errText(e)) } }}>Delete</Button>) }
                ]}
              />
              <AddRecord zone={z} onDone={reload} />
              <TestRecord zone={z} />
            </SpaceBetween>
          )
        }
      ]}
    />
  )
}

function HealthChecks() {
  return (
    <ResourceTable
      title="Health checks"
      description="Monitor endpoints so failover and other policies route only to healthy ones."
      help={r53Notes}
      load={async () => {
        const list = (await aws('route53', 'ListHealthChecks')).HealthChecks || []
        return Promise.all(list.map(async (h) => ({ ...h, status: await aws('route53', 'GetHealthCheckStatus', { HealthCheckId: h.Id }).then((r) => r.HealthCheckObservations?.[0]?.StatusReport?.Status).catch(() => '-') })))
      }}
      trackBy="Id"
      nameOf={(h) => h.Id}
      createHref="#/route53/health/create"
      createText="Create health check"
      what="health check"
      remove={(h) => aws('route53', 'DeleteHealthCheck', { HealthCheckId: h.Id })}
      columns={[
        { id: 'i', header: 'ID', cell: (h) => h.Id },
        { id: 'e', header: 'Endpoint', cell: (h) => `${h.HealthCheckConfig.Type.toLowerCase()}://${h.HealthCheckConfig.IPAddress || h.HealthCheckConfig.FullyQualifiedDomainName}:${h.HealthCheckConfig.Port || ''}${h.HealthCheckConfig.ResourcePath || ''}` },
        { id: 's', header: 'Last checker result', cell: (h) => (String(h.status).startsWith('Success') ? <State value="healthy" /> : <Box color="text-status-error">{h.status}</Box>) },
        { id: 'r', header: 'Interval / failure threshold', cell: (h) => `${h.HealthCheckConfig.RequestInterval} s / ${h.HealthCheckConfig.FailureThreshold}` }
      ]}
    />
  )
}

function CreateHealthCheck() {
  return (
    <CreateForm
      crumbs={crumbs(['Route 53', '#/route53'], ['Health checks', '#/route53/health'], ['Create', '#/route53/health/create'])}
      title="Create health check"
      help={r53Notes}
      sections={[{ title: 'Monitor an endpoint', fields: [
        { id: 'proto', label: 'Protocol', type: 'radio', default: 'HTTP', options: [{ value: 'HTTP', label: 'HTTP' }, { value: 'HTTPS', label: 'HTTPS' }, { value: 'TCP', label: 'TCP' }] },
        { id: 'ip', label: 'IP address', default: '127.0.0.1', description: 'The emulator really connects. 127.0.0.1 with the port of a running ALB shows a healthy check.' },
        { id: 'port', label: 'Port', type: 'number', default: 80 },
        { id: 'path', label: 'Path', default: '/', showIf: (v) => v.proto !== 'TCP' },
        { id: 'interval', label: 'Request interval', type: 'radio', default: '30', options: [{ value: '30', label: 'Standard (30 seconds)' }, { value: '10', label: 'Fast (10 seconds)' }] },
        { id: 'fail', label: 'Failure threshold', type: 'number', default: 3 }
      ] }]}
      submitText="Create health check"
      onSubmit={async (v) => {
        await aws('route53', 'CreateHealthCheck', { CallerReference: `pc-${Date.now()}`, HealthCheckConfig: { Type: v.proto, IPAddress: v.ip, Port: v.port, ...(v.proto !== 'TCP' ? { ResourcePath: v.path } : {}), RequestInterval: Number(v.interval), FailureThreshold: v.fail } })
        return '#/route53/health'
      }}
    />
  )
}

// ================================================================ CLOUDFRONT
const cfNotes = {
  title: 'Exam notes: CloudFront',
  body: (
    <div>
      <ul>
        <li>CDN with 600+ edge locations: caches content close to users and absorbs DDoS (Shield Standard included; add <b>WAF</b>).</li>
        <li>Private S3 origin: use <b>Origin Access Control (OAC)</b> plus a bucket policy allowing cloudfront.amazonaws.com with the distribution ARN. OAI is the legacy way.</li>
        <li>Behaviors: path patterns map to origins (for example /api/* to an ALB, the rest to S3), each with its own cache policy and viewer protocol policy (redirect HTTP to HTTPS).</li>
        <li>Certificates for custom domains must be in <b>ACM us-east-1</b>.</li>
        <li><b>Invalidations</b> clear cached files (first 1,000 paths/month free). Versioned file names avoid them.</li>
        <li>Signed URLs / signed cookies for private content. Geo restriction blocks countries. Price classes reduce cost by using fewer edge locations.</li>
        <li>CloudFront Functions (light, viewer events) vs Lambda@Edge (heavier, origin events). Global Accelerator: anycast IPs for TCP/UDP, not caching.</li>
        <li>Since Nov 2025: <b>flat-rate pricing plans</b> (Free, Pro $15, Business $200, Premium $1,000/month) with WAF, DDoS, Route 53 and logs bundled, no overages.</li>
      </ul>
    </div>
  )
}

function Distributions() {
  return (
    <ResourceTable
      title="Distributions"
      description="Deliver content from edge locations close to users."
      help={cfNotes}
      load={async () => ((await aws('cloudfront', 'ListDistributions')).DistributionList || {}).Items || []}
      trackBy="Id"
      nameOf={(d) => d.Id}
      createHref="#/cloudfront/create"
      createText="Create distribution"
      what="distribution"
      remove={async (d) => {
        const { ETag, Distribution } = await aws('cloudfront', 'GetDistribution', { Id: d.Id })
        if (Distribution.DistributionConfig.Enabled) throw new Error('Disable the distribution first, wait until it is Deployed, then delete.')
        await aws('cloudfront', 'DeleteDistribution', { Id: d.Id, IfMatch: ETag })
      }}
      deleteWarning="A distribution must be disabled before it can be deleted."
      columns={[
        { id: 'i', header: 'ID', cell: (d) => <Link href={`#/cloudfront/d/${d.Id}`}>{d.Id}</Link> },
        { id: 'c', header: 'Description', cell: (d) => d.Comment || '-' },
        { id: 'dn', header: 'Domain name', cell: (d) => d.DomainName },
        { id: 'o', header: 'Origins', cell: (d) => (d.Origins?.Items || []).map((o) => o.DomainName).join(', ') },
        { id: 's', header: 'Status', cell: (d) => <State value={d.Status} /> },
        { id: 'e', header: 'Enabled', cell: (d) => (d.Enabled ? 'Enabled' : 'Disabled') },
        { id: 'm', header: 'Last modified', cell: (d) => fmtDate(d.LastModifiedTime) }
      ]}
    />
  )
}

const CACHE = [
  { value: '658327ea-f89d-4fab-a63d-7e88639e58f6', label: 'CachingOptimized', description: 'Recommended for S3 and static content.' },
  { value: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad', label: 'CachingDisabled', description: 'For dynamic APIs.' }
]

function CreateDistribution() {
  return (
    <CreateForm
      crumbs={crumbs(['CloudFront', '#/cloudfront'], ['Distributions', '#/cloudfront'], ['Create', '#/cloudfront/create'])}
      title="Create distribution"
      description="Origin → default cache behavior → settings."
      help={cfNotes}
      info={<Alert type="info" header="2026: pricing plans">New distributions can use a flat-rate plan (Free, Pro, Business, Premium) instead of pay-as-you-go. Plans bundle WAF, DDoS protection, Route 53 and log ingestion with no overage charges.</Alert>}
      sections={[
        { title: 'Origin', fields: [
          { id: 'originType', label: 'Origin type', type: 'tiles', default: 's3', options: [{ value: 's3', label: 'Amazon S3', description: 'Private bucket with Origin Access Control.' }, { value: 'elb', label: 'Elastic Load Balancer', description: 'Dynamic content from an ALB.' }, { value: 'custom', label: 'Other (custom origin)', description: 'Any HTTP server.' }] },
          { id: 'bucket', label: 'S3 bucket', type: 'select', required: true, showIf: (v) => v.originType === 's3', loadOptions: async () => ((await aws('s3', 'ListBuckets')).Buckets || []).map((b) => ({ value: b.Name, label: `${b.Name}.s3.us-east-1.amazonaws.com` })) },
          { id: 'oac', label: 'Origin access', type: 'radio', default: 'oac', showIf: (v) => v.originType === 's3', options: [{ value: 'oac', label: 'Origin access control settings (recommended)', description: 'Bucket stays private; only this distribution can read it.' }, { value: 'public', label: 'Public', description: 'The bucket must allow public read.' }] },
          { id: 'policy', label: 'Update the bucket policy for me', type: 'toggle', default: true, showIf: (v) => v.originType === 's3' && v.oac === 'oac', toggleText: (on) => (on ? 'Yes: allow cloudfront.amazonaws.com with this distribution ARN' : 'No, I will copy the policy myself') },
          { id: 'lb', label: 'Load balancer', type: 'select', required: true, showIf: (v) => v.originType === 'elb', loadOptions: async () => ((await aws('elbv2', 'DescribeLoadBalancers')).LoadBalancers || []).map((l) => ({ value: l.DNSName, label: l.LoadBalancerName, description: l.DNSName })) },
          { id: 'domain', label: 'Origin domain', required: true, showIf: (v) => v.originType === 'custom', placeholder: 'origin.example.com' }
        ] },
        { title: 'Default cache behavior', fields: [
          { id: 'vpp', label: 'Viewer protocol policy', type: 'radio', default: 'redirect-to-https', options: [{ value: 'allow-all', label: 'HTTP and HTTPS' }, { value: 'redirect-to-https', label: 'Redirect HTTP to HTTPS' }, { value: 'https-only', label: 'HTTPS only' }] },
          { id: 'methods', label: 'Allowed HTTP methods', type: 'radio', default: 'GET', options: [{ value: 'GET', label: 'GET, HEAD' }, { value: 'ALL', label: 'GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE' }] },
          { id: 'cache', label: 'Cache policy', type: 'select', default: CACHE[0].value, options: CACHE }
        ] },
        { title: 'Settings', fields: [
          { id: 'price', label: 'Price class', type: 'radio', default: 'PriceClass_All', options: [{ value: 'PriceClass_All', label: 'Use all edge locations (best performance)' }, { value: 'PriceClass_200', label: 'North America, Europe, Asia, Middle East, Africa' }, { value: 'PriceClass_100', label: 'North America and Europe only (cheapest)' }] },
          { id: 'root', label: 'Default root object', default: 'index.html' },
          { id: 'comment', label: 'Description', placeholder: 'Static site' }
        ] }
      ]}
      submitText="Create distribution"
      onSubmit={async (v) => {
        let origin
        let oacId
        if (v.originType === 's3') {
          if (v.oac === 'oac') oacId = (await aws('cloudfront', 'CreateOriginAccessControl', { OriginAccessControlConfig: { Name: `oac-${v.bucket}-${Date.now() % 100000}`, SigningProtocol: 'sigv4', SigningBehavior: 'always', OriginAccessControlOriginType: 's3' } })).OriginAccessControl.Id
          origin = { Id: 's3-origin', DomainName: `${v.bucket}.s3.us-east-1.amazonaws.com`, S3OriginConfig: { OriginAccessIdentity: '' }, ...(oacId ? { OriginAccessControlId: oacId } : {}) }
        } else {
          origin = { Id: 'custom-origin', DomainName: v.originType === 'elb' ? v.lb : v.domain, CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: v.originType === 'elb' ? 'http-only' : 'https-only' } }
        }
        const methods = v.methods === 'ALL' ? ['GET', 'HEAD', 'OPTIONS', 'PUT', 'POST', 'PATCH', 'DELETE'] : ['GET', 'HEAD']
        const d = (await aws('cloudfront', 'CreateDistribution', { DistributionConfig: { CallerReference: `pc-${Date.now()}`, Comment: v.comment || '', Enabled: true, DefaultRootObject: v.root || '', PriceClass: v.price, Origins: { Quantity: 1, Items: [origin] }, DefaultCacheBehavior: { TargetOriginId: origin.Id, ViewerProtocolPolicy: v.vpp, CachePolicyId: v.cache, AllowedMethods: { Quantity: methods.length, Items: methods, CachedMethods: { Quantity: 2, Items: ['GET', 'HEAD'] } } } } })).Distribution
        if (v.originType === 's3' && v.oac === 'oac' && v.policy) {
          const pol = { Version: '2012-10-17', Statement: [{ Sid: 'AllowCloudFrontServicePrincipal', Effect: 'Allow', Principal: { Service: 'cloudfront.amazonaws.com' }, Action: 's3:GetObject', Resource: `arn:aws:s3:::${v.bucket}/*`, Condition: { StringEquals: { 'AWS:SourceArn': d.ARN } } }] }
          await aws('s3', 'PutBucketPolicy', { Bucket: v.bucket, Policy: JSON.stringify(pol) })
        }
        return `#/cloudfront/d/${d.Id}`
      }}
    />
  )
}

function DistributionPage({ id }) {
  const notify = useNotify()
  const [paths, setPaths] = useState('/*')
  return (
    <DetailPage
      crumbs={crumbs(['CloudFront', '#/cloudfront'], ['Distributions', '#/cloudfront'], [id, `#/cloudfront/d/${id}`])}
      help={cfNotes}
      load={async () => {
        const r = await aws('cloudfront', 'GetDistribution', { Id: id })
        const inv = ((await aws('cloudfront', 'ListInvalidations', { DistributionId: id })).InvalidationList || {}).Items || []
        return { ...r.Distribution, ETag: r.ETag, inv }
      }}
      title={(d) => d.Id}
      description={(d) => d.DistributionConfig.Comment}
      actions={(d, reload) => <Button onClick={async () => { try { const { ETag, DistributionConfig } = await aws('cloudfront', 'GetDistributionConfig', { Id: id }); await aws('cloudfront', 'UpdateDistribution', { Id: id, IfMatch: ETag, DistributionConfig: { ...DistributionConfig, Enabled: !DistributionConfig.Enabled } }); notify('success', DistributionConfig.Enabled ? 'Disabling. Delete it once Deployed.' : 'Enabling.'); setTimeout(reload, 1000) } catch (e) { notify('error', errText(e)) } }}>{d.DistributionConfig.Enabled ? 'Disable' : 'Enable'}</Button>}
      summary={(d) => [
        { label: 'Distribution domain name', value: <SpaceBetween size="xxs"><Box>{d.DomainName}</Box>{/^127\.0\.0\.1:\d+$/.test(d.DomainName) && <><Link external href={`http://${d.DomainName}/`}>Open (served by the emulator)</Link><Box fontSize="body-s" color="text-body-secondary">Served over plain HTTP: with "Redirect HTTP to HTTPS" you get a 301. Error responses are cached too: after fixing a bucket policy, create an invalidation.</Box></>}</SpaceBetween> },
        { label: 'ARN', value: d.ARN },
        { label: 'Status', value: <State value={d.Status} /> },
        { label: 'Enabled', value: d.DistributionConfig.Enabled ? <Badge color="green">Enabled</Badge> : <Badge>Disabled</Badge> },
        { label: 'Price class', value: d.DistributionConfig.PriceClass },
        { label: 'Default root object', value: d.DistributionConfig.DefaultRootObject || '-' }
      ]}
      remove={async (d) => {
        if (d.DistributionConfig.Enabled) throw new Error('Disable the distribution first.')
        const { ETag } = await aws('cloudfront', 'GetDistribution', { Id: id })
        await aws('cloudfront', 'DeleteDistribution', { Id: id, IfMatch: ETag })
      }}
      nameOf={(d) => d.Id}
      afterDelete="#/cloudfront"
      what="distribution"
      deleteWarning={(d) => (d.DistributionConfig.Enabled ? 'It is still enabled: disable it first.' : 'It will stop serving content.')}
      tabs={(d, reload) => [
        { id: 'origins', label: 'Origins', content: <SubTable title="Origins" items={d.DistributionConfig.Origins.Items} trackBy="Id" columns={[{ id: 'i', header: 'Origin name', cell: (o) => o.Id }, { id: 'd', header: 'Origin domain', cell: (o) => o.DomainName }, { id: 't', header: 'Type', cell: (o) => (o.S3OriginConfig ? 'S3' : 'Custom') }, { id: 'a', header: 'Origin access', cell: (o) => (o.OriginAccessControlId ? `OAC ${o.OriginAccessControlId}` : o.S3OriginConfig?.OriginAccessIdentity ? 'OAI (legacy)' : 'Public / none') }]} /> },
        { id: 'behaviors', label: 'Behaviors', content: <SubTable title="Behaviors" items={[{ ...d.DistributionConfig.DefaultCacheBehavior, PathPattern: 'Default (*)' }, ...(d.DistributionConfig.CacheBehaviors?.Items || [])]} trackBy="PathPattern" columns={[{ id: 'p', header: 'Path pattern', cell: (b) => b.PathPattern }, { id: 'o', header: 'Origin', cell: (b) => b.TargetOriginId }, { id: 'v', header: 'Viewer protocol policy', cell: (b) => b.ViewerProtocolPolicy }, { id: 'm', header: 'Allowed methods', cell: (b) => (b.AllowedMethods?.Items || []).join(', ') }, { id: 'c', header: 'Cache policy', cell: (b) => CACHE.find((c) => c.value === b.CachePolicyId)?.label || b.CachePolicyId || 'Legacy' }]} /> },
        {
          id: 'inv',
          label: 'Invalidations',
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h3" description="Removes objects from edge caches before they expire." actions={<Button onClick={async () => { try { await aws('cloudfront', 'CreateInvalidation', { DistributionId: id, InvalidationBatch: { CallerReference: `pc-${Date.now()}`, Paths: { Quantity: paths.split(/\s+/).filter(Boolean).length, Items: paths.split(/\s+/).filter(Boolean) } } }); notify('success', 'Invalidation created.'); reload() } catch (e) { notify('error', errText(e)) } }}>Create invalidation</Button>}>Create invalidation</Header>}>
                <FormField label="Object paths (space separated)"><Input value={paths} onChange={({ detail }) => setPaths(detail.value)} /></FormField>
              </Container>
              <SubTable title="Invalidations" items={d.inv} trackBy="Id" columns={[{ id: 'i', header: 'Invalidation ID', cell: (x) => x.Id }, { id: 's', header: 'Status', cell: (x) => <State value={x.Status} /> }, { id: 'c', header: 'Date created', cell: (x) => fmtDate(x.CreateTime) }]} empty="None yet." />
            </SpaceBetween>
          )
        },
        { id: 'json', label: 'Configuration (JSON)', content: <Container><Json value={d.DistributionConfig} /></Container> }
      ]}
    />
  )
}

// ================================================================ registry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
const route53 = {
  id: 'route53',
  section: 'Networking and content delivery',
  group: 'Route 53',
  nav: [{ text: 'Hosted zones', href: '#/route53' }, { text: 'Health checks', href: '#/route53/health' }],
  home: { key: 'route53', name: 'R53', color: '#8C4FFF', href: '#/route53' },
  routes: [
    r(/^\/route53$/, () => <Zones />, '#/route53', 'table', 'Route 53 hosted zones'),
    r(/^\/route53\/create$/, () => <CreateZone />, '#/route53', 'form', 'Create hosted zone'),
    r(/^\/route53\/zone\/([\w]+)$/, (m) => <ZonePage id={m[1]} />, '#/route53', 'default', (m) => `Hosted zone ${m[1]}`),
    r(/^\/route53\/health$/, () => <HealthChecks />, '#/route53/health', 'table', 'Route 53 health checks'),
    r(/^\/route53\/health\/create$/, () => <CreateHealthCheck />, '#/route53/health', 'form', 'Create health check')
  ],
  tasks: [{ title: 'Split traffic with weighted records', sub: 'With Route 53 · 4 mins', href: '#/route53/create', check: async () => ((await aws('route53', 'ListHostedZones')).HostedZones || []).length > 0 }]
}
const cloudfront = {
  id: 'cloudfront',
  section: 'Networking and content delivery',
  group: 'CloudFront',
  nav: [{ text: 'Distributions', href: '#/cloudfront' }],
  home: { key: 'cloudfront', name: 'CF', color: '#8C4FFF', href: '#/cloudfront' },
  routes: [
    r(/^\/cloudfront$/, () => <Distributions />, '#/cloudfront', 'table', 'CloudFront distributions'),
    r(/^\/cloudfront\/create$/, () => <CreateDistribution />, '#/cloudfront', 'form', 'Create distribution'),
    r(/^\/cloudfront\/d\/(\w+)$/, (m) => <DistributionPage id={m[1]} />, '#/cloudfront', 'default', (m) => `CloudFront ${m[1]}`)
  ],
  tasks: [{ title: 'Serve a private bucket through a CDN', sub: 'With CloudFront + OAC · 5 mins', href: '#/cloudfront/create', check: async () => (((await aws('cloudfront', 'ListDistributions')).DistributionList || {}).Items || []).length > 0 }]
}
export default [route53, cloudfront]
