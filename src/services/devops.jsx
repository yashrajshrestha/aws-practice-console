// DevOps services: CloudFormation (stacks, change sets, drift), ACM (DNS-validated certificates),
// AWS Config (recorder, managed rules, compliance), CodeBuild (projects, builds), CodePipeline
// (S3 source -> CodeBuild), WAF (web ACLs on load balancers), GuardDuty (detector, findings).
import React, { useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Select from '@cloudscape-design/components/select'
import Textarea from '@cloudscape-design/components/textarea'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import Alert from '@cloudscape-design/components/alert'
import Badge from '@cloudscape-design/components/badge'
import Table from '@cloudscape-design/components/table'
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs'
import SegmentedControl from '@cloudscape-design/components/segmented-control'
import { useHelp, useNotify } from '../shell.jsx'
import { aws, fmtDate, arnTail, State, ResourceTable, DetailPage, CreateForm, SubTable, Json, useData, crumbs } from '../lib/kit.jsx'

const enc = encodeURIComponent
const dec = decodeURIComponent
const errText = (e) => `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
const sleep = (ms) => new Promise((x) => setTimeout(x, ms))
const ACCOUNT = '000000000000'

async function serviceRole(name, service, inline) {
  const trust = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: service }, Action: 'sts:AssumeRole' }] }
  let arn
  try { arn = (await aws('iam', 'CreateRole', { RoleName: name, AssumeRolePolicyDocument: JSON.stringify(trust) })).Role.Arn } catch (e) {
    if (!/EntityAlreadyExists|already exists/i.test(errText(e))) throw e
    arn = (await aws('iam', 'GetRole', { RoleName: name })).Role.Arn
  }
  if (inline) await aws('iam', 'PutRolePolicy', { RoleName: name, PolicyName: 'practice-access', PolicyDocument: JSON.stringify({ Version: '2012-10-17', Statement: inline }) })
  await sleep(300)
  return arn
}
const ensureBucket = (Bucket) => aws('s3', 'CreateBucket', { Bucket }).catch((e) => { if (!/BucketAlreadyOwnedByYou|BucketAlreadyExists|already/i.test(errText(e))) throw e })
const buckets = async () => ((await aws('s3', 'ListBuckets')).Buckets || []).map((b) => ({ value: b.Name, label: b.Name }))

// ================================================================ CLOUDFORMATION
const cfnNotes = { title: 'Exam notes: CloudFormation', body: <div><ul><li><b>Infrastructure as code</b>: a template (YAML/JSON) describes resources; a <b>stack</b> creates, updates and deletes them together.</li><li><b>Change sets</b> preview what an update will add, modify or <b>replace</b> before you run it.</li><li><b>Drift detection</b> finds resources someone changed by hand. <b>DeletionPolicy: Retain/Snapshot</b> keeps data when a stack is deleted.</li><li>On failure a stack <b>rolls back</b> automatically. <b>StackSets</b> deploy one template to many accounts and Regions.</li><li>Parameters, Mappings, Conditions, Outputs, <b>!Ref / !GetAtt / !Sub</b>, cross-stack references with <b>Export / ImportValue</b>. CAPABILITY_IAM is required when a template creates IAM resources.</li><li>Terraform does the same job across clouds, with its own state file.</li></ul></div> }

const TEMPLATES = {
  bucket: { label: 'S3 bucket and SQS queue', yaml: `AWSTemplateFormatVersion: '2010-09-09'
Description: Upload bucket and a work queue
Parameters:
  BucketName:
    Type: String
    Default: yeti-uploads-cfn
Resources:
  UploadBucket:
    Type: AWS::S3::Bucket
    Properties:
      BucketName: !Ref BucketName
      VersioningConfiguration:
        Status: Enabled
  WorkQueue:
    Type: AWS::SQS::Queue
    Properties:
      VisibilityTimeout: 120
Outputs:
  BucketArn:
    Value: !GetAtt UploadBucket.Arn
  QueueUrl:
    Value: !Ref WorkQueue
` },
  vpc: { label: 'VPC with a public subnet', yaml: `AWSTemplateFormatVersion: '2010-09-09'
Description: Small VPC with one public subnet and an internet gateway
Resources:
  Vpc:
    Type: AWS::EC2::VPC
    Properties:
      CidrBlock: 10.60.0.0/16
      Tags: [{ Key: Name, Value: cfn-vpc }]
  PublicSubnet:
    Type: AWS::EC2::Subnet
    Properties:
      VpcId: !Ref Vpc
      CidrBlock: 10.60.1.0/24
      MapPublicIpOnLaunch: true
  Igw:
    Type: AWS::EC2::InternetGateway
  Attach:
    Type: AWS::EC2::VPCGatewayAttachment
    Properties:
      VpcId: !Ref Vpc
      InternetGatewayId: !Ref Igw
  PublicRoutes:
    Type: AWS::EC2::RouteTable
    Properties:
      VpcId: !Ref Vpc
  DefaultRoute:
    Type: AWS::EC2::Route
    DependsOn: Attach
    Properties:
      RouteTableId: !Ref PublicRoutes
      DestinationCidrBlock: 0.0.0.0/0
      GatewayId: !Ref Igw
  Assoc:
    Type: AWS::EC2::SubnetRouteTableAssociation
    Properties:
      SubnetId: !Ref PublicSubnet
      RouteTableId: !Ref PublicRoutes
Outputs:
  VpcId:
    Value: !Ref Vpc
    Export: { Name: cfn-vpc-id }
` },
  table: { label: 'DynamoDB table and SNS topic', yaml: `AWSTemplateFormatVersion: '2010-09-09'
Resources:
  Orders:
    Type: AWS::DynamoDB::Table
    DeletionPolicy: Retain
    Properties:
      BillingMode: PAY_PER_REQUEST
      AttributeDefinitions: [{ AttributeName: orderId, AttributeType: S }]
      KeySchema: [{ AttributeName: orderId, KeyType: HASH }]
  OrderEvents:
    Type: AWS::SNS::Topic
Outputs:
  TableName:
    Value: !Ref Orders
` }
}
const parseParams = (text) => (text || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf('='); return { ParameterKey: l.slice(0, i).trim(), ParameterValue: l.slice(i + 1).trim() } }).filter((p) => p.ParameterKey)
const CAPS = ['CAPABILITY_IAM', 'CAPABILITY_NAMED_IAM', 'CAPABILITY_AUTO_EXPAND']

function Stacks() {
  return (
    <ResourceTable
      title="Stacks" description="Groups of resources created from one template." help={cfnNotes}
      load={async () => (await aws('cloudformation', 'DescribeStacks')).Stacks || []}
      trackBy="StackId" nameOf={(s) => s.StackName} createHref="#/cloudformation/create" createText="Create stack" what="stack"
      deleteWarning="Deleting a stack deletes every resource it created (unless DeletionPolicy: Retain)."
      remove={(s) => aws('cloudformation', 'DeleteStack', { StackName: s.StackName })}
      columns={[{ id: 'n', header: 'Stack name', cell: (s) => <Link href={`#/cloudformation/stack/${enc(s.StackName)}`}>{s.StackName}</Link> }, { id: 's', header: 'Status', cell: (s) => <State value={s.StackStatus} /> }, { id: 'c', header: 'Created', cell: (s) => fmtDate(s.CreationTime) }, { id: 'd', header: 'Description', cell: (s) => s.Description || '-' }]}
    />
  )
}

function CreateStack() {
  return (
    <CreateForm
      crumbs={crumbs(['CloudFormation', '#/cloudformation'], ['Create stack', '#/cloudformation/create'])} title="Create stack" help={cfnNotes}
      description="Write or pick a template; CloudFormation creates everything in it as one stack."
      sections={[
        { title: 'Template', fields: [
          { id: 'tpl', label: 'Start from', type: 'tiles', default: 'bucket', options: Object.entries(TEMPLATES).map(([value, t]) => ({ value, label: t.label })) },
          { id: 'body', label: 'Template (YAML or JSON)', type: 'code', rows: 18, description: 'Leave empty to use the template chosen above, or paste your own.' }
        ] },
        { title: 'Stack details', fields: [
          { id: 'name', label: 'Stack name', required: true, placeholder: 'yeti-storage', validate: (v) => (/^[A-Za-z][A-Za-z0-9-]{0,127}$/.test(v) ? '' : 'Letters, numbers and hyphens; start with a letter.') },
          { id: 'params', label: 'Parameters', type: 'textarea', placeholder: 'BucketName=yeti-uploads-cfn', description: 'One Key=Value per line. Leave empty to use the defaults.' }
        ] }
      ]}
      submitText="Create stack"
      cli={(v) => `aws cloudformation create-stack --stack-name ${v.name || '<name>'} \\\n  --template-body file://template.yaml --capabilities CAPABILITY_NAMED_IAM${parseParams(v.params).map((p) => ` \\\n  --parameters ParameterKey=${p.ParameterKey},ParameterValue=${p.ParameterValue}`).join('')}`}
      onSubmit={async (v) => {
        const body = v.body?.trim() || TEMPLATES[v.tpl].yaml
        await aws('cloudformation', 'ValidateTemplate', { TemplateBody: body })
        await aws('cloudformation', 'CreateStack', { StackName: v.name, TemplateBody: body, Parameters: parseParams(v.params), Capabilities: CAPS })
        return `#/cloudformation/stack/${enc(v.name)}`
      }}
    />
  )
}

function ChangeSets({ stack, template, reload }) {
  const notify = useNotify()
  const [body, setBody] = useState(template)
  const [cs, setCs] = useState(null)
  const [busy, setBusy] = useState(false)
  async function create() {
    setBusy(true)
    try {
      const name = `edit-${Date.now()}`
      await aws('cloudformation', 'CreateChangeSet', { StackName: stack, ChangeSetName: name, TemplateBody: body, ChangeSetType: 'UPDATE', Capabilities: CAPS })
      let d
      for (let i = 0; i < 20; i++) { d = await aws('cloudformation', 'DescribeChangeSet', { StackName: stack, ChangeSetName: name }); if (!/PENDING|IN_PROGRESS/.test(d.Status)) break; await sleep(500) }
      setCs({ name, ...d })
    } catch (e) { notify('error', errText(e)) }
    setBusy(false)
  }
  async function execute() {
    try {
      await aws('cloudformation', 'ExecuteChangeSet', { StackName: stack, ChangeSetName: cs.name })
      notify('success', 'Change set executing. Watch the Events tab.')
      setCs(null)
      reload()
    } catch (e) { notify('error', errText(e)) }
  }
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2" description="Edit the template, then preview exactly what an update would change before running it." actions={<Button loading={busy} onClick={create}>Create change set</Button>}>Update with a change set</Header>}>
        <div className="policy-json"><Textarea rows={16} value={body} spellcheck={false} onChange={({ detail }) => setBody(detail.value)} /></div>
      </Container>
      {cs && (
        <Table
          header={<Header counter={`(${(cs.Changes || []).length})`} description={`${cs.Status}${cs.StatusReason ? `: ${cs.StatusReason}` : ''}`} actions={<Button variant="primary" disabled={!(cs.Changes || []).length} onClick={execute}>Execute change set</Button>}>Preview: {cs.name}</Header>}
          items={(cs.Changes || []).map((c) => c.ResourceChange || {})} trackBy="LogicalResourceId"
          columnDefinitions={[{ id: 'a', header: 'Action', cell: (c) => <Badge color={c.Action === 'Remove' ? 'red' : c.Action === 'Add' ? 'green' : 'blue'}>{c.Action}</Badge> }, { id: 'l', header: 'Logical ID', cell: (c) => c.LogicalResourceId }, { id: 't', header: 'Type', cell: (c) => c.ResourceType }, { id: 'r', header: 'Replacement', cell: (c) => (c.Replacement === 'True' ? <b>Yes (new resource, data lost)</b> : c.Replacement || '-') }]}
          empty={<Box textAlign="center">No changes</Box>}
        />
      )}
    </SpaceBetween>
  )
}

function Drift({ stack }) {
  const notify = useNotify()
  const [drift, setDrift] = useState(null)
  const [busy, setBusy] = useState(false)
  async function detect() {
    setBusy(true)
    try {
      const id = (await aws('cloudformation', 'DetectStackDrift', { StackName: stack })).StackDriftDetectionId
      let st
      for (let i = 0; i < 20; i++) { st = await aws('cloudformation', 'DescribeStackDriftDetectionStatus', { StackDriftDetectionId: id }); if (st.DetectionStatus !== 'DETECTION_IN_PROGRESS') break; await sleep(500) }
      const res = (await aws('cloudformation', 'DescribeStackResourceDrifts', { StackName: stack })).StackResourceDrifts || []
      setDrift({ status: st.StackDriftStatus, res })
    } catch (e) { notify('error', errText(e)) }
    setBusy(false)
  }
  return (
    <SubTable
      title="Drift" description="Compares each resource with the template. Change a resource by hand (for example turn off bucket versioning), then detect again."
      actions={<Button loading={busy} onClick={detect}>Detect drift</Button>}
      items={drift?.res || []} trackBy="LogicalResourceId" empty={drift ? `Stack drift status: ${drift.status}` : 'Click Detect drift.'}
      columns={[{ id: 'l', header: 'Logical ID', cell: (x) => x.LogicalResourceId }, { id: 't', header: 'Type', cell: (x) => x.ResourceType }, { id: 's', header: 'Drift', cell: (x) => <State value={x.StackResourceDriftStatus} /> }, { id: 'p', header: 'Differences', cell: (x) => (x.PropertyDifferences || []).map((p) => `${p.PropertyPath}: expected ${p.ExpectedValue}, actual ${p.ActualValue}`).join('; ') || '-' }]}
    />
  )
}

function StackPage({ name }) {
  return (
    <DetailPage
      crumbs={crumbs(['CloudFormation', '#/cloudformation'], [name, `#/cloudformation/stack/${enc(name)}`])} help={cfnNotes}
      load={async () => {
        const s = (await aws('cloudformation', 'DescribeStacks', { StackName: name })).Stacks[0]
        const [events, resources, template] = await Promise.all([
          aws('cloudformation', 'DescribeStackEvents', { StackName: name }).then((x) => x.StackEvents || []).catch(() => []),
          aws('cloudformation', 'DescribeStackResources', { StackName: name }).then((x) => x.StackResources || []).catch(() => []),
          aws('cloudformation', 'GetTemplate', { StackName: name }).then((x) => (typeof x.TemplateBody === 'string' ? x.TemplateBody : JSON.stringify(x.TemplateBody, null, 2))).catch(() => '')
        ])
        return { ...s, events, resources, template }
      }}
      title={(s) => s.StackName} description={(s) => s.Description}
      summary={(s) => [{ label: 'Status', value: <State value={s.StackStatus} /> }, { label: 'Status reason', value: s.StackStatusReason || '-' }, { label: 'Created', value: fmtDate(s.CreationTime) }, { label: 'Last updated', value: fmtDate(s.LastUpdatedTime) }, { label: 'Drift', value: s.DriftInformation?.StackDriftStatus || '-' }, { label: 'Stack ID', value: s.StackId }]}
      remove={() => aws('cloudformation', 'DeleteStack', { StackName: name })} nameOf={(s) => s.StackName} afterDelete="#/cloudformation" what="stack"
      deleteWarning="Deleting a stack deletes every resource it created (unless DeletionPolicy: Retain)."
      tabs={(s, reload) => [
        { id: 'events', label: 'Events', content: <SubTable title="Events" description="Newest first. On failure the stack rolls back." items={s.events} trackBy="EventId" columns={[{ id: 't', header: 'Time', cell: (e) => fmtDate(e.Timestamp) }, { id: 'l', header: 'Logical ID', cell: (e) => e.LogicalResourceId }, { id: 's', header: 'Status', cell: (e) => <State value={e.ResourceStatus} /> }, { id: 'r', header: 'Reason', cell: (e) => e.ResourceStatusReason || '-' }]} /> },
        { id: 'resources', label: 'Resources', content: <SubTable title="Resources" items={s.resources} trackBy="LogicalResourceId" columns={[{ id: 'l', header: 'Logical ID', cell: (x) => x.LogicalResourceId }, { id: 'p', header: 'Physical ID', cell: (x) => x.PhysicalResourceId || '-' }, { id: 't', header: 'Type', cell: (x) => x.ResourceType }, { id: 's', header: 'Status', cell: (x) => <State value={x.ResourceStatus} /> }]} /> },
        { id: 'outputs', label: 'Outputs', content: <SubTable title="Outputs" items={s.Outputs || []} trackBy="OutputKey" columns={[{ id: 'k', header: 'Key', cell: (o) => o.OutputKey }, { id: 'v', header: 'Value', cell: (o) => o.OutputValue }, { id: 'e', header: 'Export name', cell: (o) => o.ExportName || '-' }]} /> },
        { id: 'parameters', label: 'Parameters', content: <SubTable title="Parameters" items={s.Parameters || []} trackBy="ParameterKey" columns={[{ id: 'k', header: 'Key', cell: (p) => p.ParameterKey }, { id: 'v', header: 'Value', cell: (p) => p.ParameterValue }]} /> },
        { id: 'template', label: 'Template', content: <Container><Json value={s.template} /></Container> },
        { id: 'changesets', label: 'Change sets', content: <ChangeSets stack={name} template={s.template} reload={reload} /> },
        { id: 'drift', label: 'Drift', content: <Drift stack={name} /> }
      ]}
    />
  )
}

// ================================================================ ACM
const acmNotes = { title: 'Exam notes: Certificate Manager (ACM)', body: <div><ul><li>Free public TLS certificates for <b>ALB, NLB, CloudFront, API Gateway</b>; ACM renews them automatically. You cannot download the private key or install it on EC2 yourself.</li><li><b>DNS validation</b> (add a CNAME, ideally in Route 53) renews automatically; email validation needs a click each time.</li><li>Certificates are <b>Regional</b>. For <b>CloudFront</b> the certificate must be in <b>us-east-1</b>.</li><li>Private CA (AWS Private CA) issues internal certificates. Imported certificates are not renewed by ACM: watch the expiry with EventBridge / Config.</li></ul></div> }

function Certificates() {
  return (
    <ResourceTable
      title="Certificates" description="TLS certificates for load balancers, CloudFront and API Gateway." help={acmNotes}
      load={async () => (await aws('acm', 'ListCertificates', { Includes: {} })).CertificateSummaryList || []}
      trackBy="CertificateArn" nameOf={(c) => c.DomainName} createHref="#/acm/request" createText="Request certificate" what="certificate"
      remove={(c) => aws('acm', 'DeleteCertificate', { CertificateArn: c.CertificateArn })}
      columns={[{ id: 'd', header: 'Domain name', cell: (c) => <Link href={`#/acm/cert/${enc(c.CertificateArn)}`}>{c.DomainName}</Link> }, { id: 's', header: 'Status', cell: (c) => <State value={c.Status} /> }, { id: 't', header: 'Type', cell: (c) => c.Type || '-' }, { id: 'u', header: 'In use', cell: (c) => (c.InUse ? 'Yes' : 'No') }, { id: 'i', header: 'Certificate ID', cell: (c) => arnTail(c.CertificateArn) }]}
    />
  )
}

function RequestCertificate() {
  return (
    <CreateForm
      crumbs={crumbs(['Certificate Manager', '#/acm'], ['Request', '#/acm/request'])} title="Request a public certificate" help={acmNotes} successText="Certificate requested. Create its DNS record to validate it."
      sections={[{ title: 'Domain names', fields: [
        { id: 'domain', label: 'Fully qualified domain name', required: true, placeholder: 'www.yetitreks.test', description: 'Use *.example.com for a wildcard.' },
        { id: 'sans', label: 'Other names (optional)', placeholder: 'yetitreks.test, api.yetitreks.test', description: 'Comma separated.' },
        { id: 'method', label: 'Validation method', type: 'radio', default: 'DNS', options: [{ value: 'DNS', label: 'DNS validation (recommended)', description: 'Add a CNAME; renews automatically.' }, { value: 'EMAIL', label: 'Email validation', description: 'Someone must approve an email at every renewal.' }] }
      ] }]}
      submitText="Request"
      cli={(v) => `aws acm request-certificate --domain-name ${v.domain || '<domain>'} --validation-method ${v.method}${v.sans ? ` --subject-alternative-names ${v.sans.split(',').map((x) => x.trim()).filter(Boolean).join(' ')}` : ''}`}
      onSubmit={async (v) => {
        const sans = (v.sans || '').split(',').map((x) => x.trim()).filter(Boolean)
        const res = await aws('acm', 'RequestCertificate', { DomainName: v.domain.trim(), ValidationMethod: v.method, ...(sans.length ? { SubjectAlternativeNames: [v.domain.trim(), ...sans] } : {}) })
        await sleep(800)
        return `#/acm/cert/${enc(res.CertificateArn)}`
      }}
    />
  )
}

async function createValidationRecords(cert) {
  const zones = (await aws('route53', 'ListHostedZones')).HostedZones || []
  let done = 0
  const missing = []
  for (const o of cert.DomainValidationOptions || []) {
    const rr = o.ResourceRecord
    if (!rr) continue
    const zone = zones.filter((z) => `${rr.Name}`.endsWith(z.Name)).sort((a, b) => b.Name.length - a.Name.length)[0]
    if (!zone) { missing.push(o.DomainName); continue }
    await aws('route53', 'ChangeResourceRecordSets', { HostedZoneId: zone.Id, ChangeBatch: { Changes: [{ Action: 'UPSERT', ResourceRecordSet: { Name: rr.Name, Type: rr.Type, TTL: 300, ResourceRecords: [{ Value: rr.Value }] } }] } })
    done++
  }
  return { done, missing }
}

function CertificatePage({ arn }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={crumbs(['Certificate Manager', '#/acm'], [arnTail(arn), `#/acm/cert/${enc(arn)}`])} help={acmNotes}
      load={async () => (await aws('acm', 'DescribeCertificate', { CertificateArn: arn })).Certificate}
      title={(c) => c.DomainName}
      summary={(c) => [{ label: 'Status', value: <State value={c.Status} /> }, { label: 'Type', value: c.Type }, { label: 'Key algorithm', value: c.KeyAlgorithm || '-' }, { label: 'Issued', value: fmtDate(c.IssuedAt) }, { label: 'Expires', value: fmtDate(c.NotAfter) }, { label: 'Renewal eligibility', value: c.RenewalEligibility || '-' }, { label: 'In use by', value: (c.InUseBy || []).map(arnTail).join(', ') || 'Nothing yet' }, { label: 'ARN', value: c.CertificateArn }]}
      remove={() => aws('acm', 'DeleteCertificate', { CertificateArn: arn })} nameOf={(c) => c.DomainName} afterDelete="#/acm" what="certificate"
      tabs={(c, reload) => [{
        id: 'domains', label: 'Domains',
        content: (
          <SpaceBetween size="l">
            {c.Status === 'PENDING_VALIDATION' && <Alert type="info" header="Waiting for DNS validation">Create the CNAME records below in the domain's hosted zone. ACM checks them and issues the certificate, usually within a minute here.</Alert>}
            <SubTable
              title="Domains" description="Each name needs its CNAME record to prove you control the domain."
              actions={<Button disabled={c.Status !== 'PENDING_VALIDATION' || c.DomainValidationOptions?.[0]?.ValidationMethod === 'EMAIL'} onClick={async () => { try { const x = await createValidationRecords(c); notify(x.missing.length ? 'warning' : 'success', `Created ${x.done} record(s) in Route 53.${x.missing.length ? ` No hosted zone for: ${x.missing.join(', ')}. Create the zone first.` : ' Refresh in a few seconds.'}`); setTimeout(reload, 4000) } catch (e) { notify('error', errText(e)) } }}>Create records in Route 53</Button>}
              items={c.DomainValidationOptions || []} trackBy="DomainName"
              columns={[{ id: 'd', header: 'Domain', cell: (o) => o.DomainName }, { id: 's', header: 'Validation status', cell: (o) => <State value={o.ValidationStatus} /> }, { id: 'n', header: 'CNAME name', cell: (o) => <code>{o.ResourceRecord?.Name || '-'}</code> }, { id: 'v', header: 'CNAME value', cell: (o) => <code>{o.ResourceRecord?.Value || '-'}</code> }]}
            />
          </SpaceBetween>
        )
      }]}
    />
  )
}

// ================================================================ AWS CONFIG
const cfgNotes = { title: 'Exam notes: AWS Config', body: <div><ul><li>Records the <b>configuration history</b> of resources and checks them against <b>rules</b> (compliant / non-compliant). It does not block changes; it detects them.</li><li><b>Managed rules</b> (s3-bucket-versioning-enabled, encrypted-volumes, restricted-ssh…) or custom rules in Lambda / Guard. Evaluated on change or on a schedule.</li><li><b>Remediation</b> with SSM Automation documents, optionally automatic. <b>Conformance packs</b> bundle rules; <b>aggregators</b> combine accounts and Regions.</li><li>Needs a <b>configuration recorder</b> (with a role) and a <b>delivery channel</b> (S3 bucket whose policy allows config.amazonaws.com).</li><li>"What did this security group look like last Tuesday?" → Config. "Who changed it?" → CloudTrail.</li></ul></div> }
const MANAGED_RULES = [
  { value: 'S3_BUCKET_VERSIONING_ENABLED', label: 's3-bucket-versioning-enabled', description: 'S3 buckets keep old versions.', type: 'AWS::S3::Bucket' },
  { value: 'S3_BUCKET_LEVEL_PUBLIC_ACCESS_PROHIBITED', label: 's3-bucket-level-public-access-prohibited', description: 'Block Public Access is on.', type: 'AWS::S3::Bucket' },
  { value: 'ENCRYPTED_VOLUMES', label: 'encrypted-volumes', description: 'Attached EBS volumes are encrypted.', type: 'AWS::EC2::Volume' },
  { value: 'INCOMING_SSH_DISABLED', label: 'restricted-ssh', description: 'No security group allows SSH from 0.0.0.0/0.', type: 'AWS::EC2::SecurityGroup' },
  { value: 'EC2_INSTANCE_NO_PUBLIC_IP', label: 'ec2-instance-no-public-ip', description: 'Instances have no public IPv4.', type: 'AWS::EC2::Instance' },
  { value: 'RDS_MULTI_AZ_SUPPORT', label: 'rds-multi-az-support', description: 'RDS instances are Multi-AZ.', type: 'AWS::RDS::DBInstance' },
  { value: 'DYNAMODB_PITR_ENABLED', label: 'dynamodb-pitr-enabled', description: 'Point-in-time recovery is on.', type: 'AWS::DynamoDB::Table' },
  { value: 'IAM_USER_MFA_ENABLED', label: 'iam-user-mfa-enabled', description: 'IAM users have MFA.', type: 'AWS::IAM::User' }
]
const CONFIG_BUCKET = `config-delivery-${ACCOUNT}`

async function setUpConfig() {
  const role = await serviceRole('practice-config-role', 'config.amazonaws.com', [{ Effect: 'Allow', Action: ['s3:PutObject', 's3:GetBucketAcl', 'config:Put*', 'ec2:Describe*', 's3:Get*', 's3:List*', 'iam:Get*', 'iam:List*', 'rds:Describe*', 'dynamodb:Describe*'], Resource: '*' }])
  await ensureBucket(CONFIG_BUCKET)
  await aws('s3', 'PutBucketPolicy', { Bucket: CONFIG_BUCKET, Policy: JSON.stringify({ Version: '2012-10-17', Statement: [
    { Sid: 'ConfigAclCheck', Effect: 'Allow', Principal: { Service: 'config.amazonaws.com' }, Action: ['s3:GetBucketAcl', 's3:ListBucket'], Resource: `arn:aws:s3:::${CONFIG_BUCKET}` },
    { Sid: 'ConfigWrite', Effect: 'Allow', Principal: { Service: 'config.amazonaws.com' }, Action: 's3:PutObject', Resource: `arn:aws:s3:::${CONFIG_BUCKET}/AWSLogs/${ACCOUNT}/*`, Condition: { StringEquals: { 's3:x-amz-acl': 'bucket-owner-full-control' } } }
  ] }) })
  await aws('config', 'PutConfigurationRecorder', { ConfigurationRecorder: { name: 'default', roleARN: role, recordingGroup: { allSupported: true, includeGlobalResourceTypes: true } } })
  await aws('config', 'PutDeliveryChannel', { DeliveryChannel: { name: 'default', s3BucketName: CONFIG_BUCKET } })
  await aws('config', 'StartConfigurationRecorder', { ConfigurationRecorderName: 'default' })
}

function ConfigHome() {
  const notify = useNotify()
  const [busy, setBusy] = useState(false)
  const { data, reload } = useData(async () => {
    const [rec, status, rules, comp] = await Promise.all([
      aws('config', 'DescribeConfigurationRecorders').then((x) => x.ConfigurationRecorders || []),
      aws('config', 'DescribeConfigurationRecorderStatus').then((x) => x.ConfigurationRecordersStatus || []).catch(() => []),
      aws('config', 'DescribeConfigRules').then((x) => x.ConfigRules || []),
      aws('config', 'DescribeComplianceByConfigRule').then((x) => x.ComplianceByConfigRules || []).catch(() => [])
    ])
    return { rec: rec[0], recording: status[0]?.recording, rules: rules.map((r) => ({ ...r, compliance: comp.find((c) => c.ConfigRuleName === r.ConfigRuleName)?.Compliance })) }
  })
  if (!data) return null
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Records resource settings and checks them against rules.">AWS Config</Header>
      {!data.rec || !data.recording ? (
        <Alert type="info" header="AWS Config is not recording yet" action={<Button variant="primary" loading={busy} onClick={async () => { setBusy(true); try { await setUpConfig(); notify('success', 'Recorder started; delivering to ' + CONFIG_BUCKET + '.'); reload() } catch (e) { notify('error', errText(e)) } setBusy(false) }}>Set up AWS Config</Button>}>
          One click creates what real AWS asks for: a role trusted by config.amazonaws.com, an S3 bucket <b>{CONFIG_BUCKET}</b> whose policy lets Config write to it, a configuration recorder and a delivery channel.
        </Alert>
      ) : (
        <Container header={<Header variant="h2">Recorder</Header>}><KeyValuePairs columns={3} items={[{ label: 'Recorder', value: data.rec.name }, { label: 'Recording', value: <State value={data.recording ? 'active' : 'stopped'} /> }, { label: 'Role', value: arnTail(data.rec.roleARN) }]} /></Container>
      )}
      <ResourceTable
        title="Rules" description="Each rule marks resources compliant or non-compliant." help={cfgNotes}
        load={async () => data.rules} trackBy="ConfigRuleName" nameOf={(r) => r.ConfigRuleName} createHref="#/config/rules/add" createText="Add rule" what="rule"
        remove={async (r) => { await aws('config', 'DeleteConfigRule', { ConfigRuleName: r.ConfigRuleName }); reload() }}
        columns={[{ id: 'n', header: 'Name', cell: (r) => <Link href={`#/config/rule/${enc(r.ConfigRuleName)}`}>{r.ConfigRuleName}</Link> }, { id: 'c', header: 'Compliance', cell: (r) => <State value={r.compliance?.ComplianceType || 'Not evaluated'} /> }, { id: 's', header: 'Source', cell: (r) => r.Source?.SourceIdentifier }, { id: 'st', header: 'State', cell: (r) => r.ConfigRuleState }]}
      />
    </SpaceBetween>
  )
}

function AddRule() {
  return (
    <CreateForm
      crumbs={crumbs(['AWS Config', '#/config'], ['Add rule', '#/config/rules/add'])} title="Add rule" help={cfgNotes} successText="Rule added and evaluation started."
      sections={[{ title: 'AWS managed rule', fields: [
        { id: 'rule', label: 'Rule', type: 'tiles', columns: 2, default: MANAGED_RULES[0].value, options: MANAGED_RULES },
        { id: 'name', label: 'Rule name', placeholder: 'Leave empty to use the rule label' }
      ] }]}
      submitText="Add rule"
      cli={(v) => { const m = MANAGED_RULES.find((x) => x.value === v.rule); return `aws configservice put-config-rule --config-rule '{"ConfigRuleName":"${v.name || m.label}","Source":{"Owner":"AWS","SourceIdentifier":"${m.value}"},"Scope":{"ComplianceResourceTypes":["${m.type}"]}}'` }}
      onSubmit={async (v) => {
        const m = MANAGED_RULES.find((x) => x.value === v.rule)
        const name = v.name?.trim() || m.label
        await aws('config', 'PutConfigRule', { ConfigRule: { ConfigRuleName: name, Source: { Owner: 'AWS', SourceIdentifier: m.value }, Scope: { ComplianceResourceTypes: [m.type] } } })
        await aws('config', 'StartConfigRulesEvaluation', { ConfigRuleNames: [name] }).catch(() => {})
        return `#/config/rule/${enc(name)}`
      }}
    />
  )
}

function RulePage({ name }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={crumbs(['AWS Config', '#/config'], [name, `#/config/rule/${enc(name)}`])} help={cfgNotes}
      load={async () => {
        const rule = (await aws('config', 'DescribeConfigRules', { ConfigRuleNames: [name] })).ConfigRules[0]
        const results = (await aws('config', 'GetComplianceDetailsByConfigRule', { ConfigRuleName: name }).catch(() => ({}))).EvaluationResults || []
        return { ...rule, results }
      }}
      title={(r) => r.ConfigRuleName}
      actions={(r, reload) => <Button onClick={async () => { try { await aws('config', 'StartConfigRulesEvaluation', { ConfigRuleNames: [name] }); notify('success', 'Evaluation started. Refresh in a few seconds.'); setTimeout(reload, 4000) } catch (e) { notify('error', errText(e)) } }}>Re-evaluate</Button>}
      summary={(r) => [{ label: 'Managed rule', value: r.Source?.SourceIdentifier }, { label: 'Resource types', value: (r.Scope?.ComplianceResourceTypes || []).join(', ') || 'All' }, { label: 'State', value: r.ConfigRuleState }, { label: 'Non-compliant', value: r.results.filter((x) => x.ComplianceType === 'NON_COMPLIANT').length }, { label: 'Compliant', value: r.results.filter((x) => x.ComplianceType === 'COMPLIANT').length }, { label: 'ARN', value: r.ConfigRuleArn }]}
      remove={() => aws('config', 'DeleteConfigRule', { ConfigRuleName: name })} nameOf={(r) => r.ConfigRuleName} afterDelete="#/config" what="rule"
      tabs={(r) => [{ id: 'resources', label: 'Resources in scope', content: <SubTable title="Evaluation results" description="Fix a non-compliant resource (for example turn on versioning), then Re-evaluate." items={r.results.map((x) => ({ ...x, id: x.EvaluationResultIdentifier?.EvaluationResultQualifier?.ResourceId }))} trackBy="id" empty="No results yet. Re-evaluate, then refresh." columns={[{ id: 'i', header: 'Resource', cell: (x) => x.id }, { id: 't', header: 'Type', cell: (x) => x.EvaluationResultIdentifier?.EvaluationResultQualifier?.ResourceType }, { id: 'c', header: 'Compliance', cell: (x) => <State value={x.ComplianceType} /> }, { id: 'a', header: 'Evaluated', cell: (x) => fmtDate(x.ResultRecordedTime) }]} /> }]}
    />
  )
}

// ================================================================ CODEBUILD
const cbNotes = { title: 'Exam notes: CodeBuild and CodePipeline', body: <div><ul><li><b>CodeBuild</b>: managed build servers. A <b>buildspec.yml</b> lists phases (install, pre_build, build, post_build) and artifacts. Pay per build minute; no build servers to patch.</li><li>The <b>service role</b> lets the build pull source, write logs to CloudWatch Logs and push artifacts. Secrets come from <b>Secrets Manager / Parameter Store</b>, not the buildspec.</li><li>Build inside a <b>VPC</b> to reach private resources (RDS, internal APIs).</li><li><b>CodePipeline</b>: stages Source → Build → (Test) → Deploy, passing artifacts through an S3 <b>artifact store</b>. Manual approval actions. Triggers from CodeCommit/GitHub (CodeConnections), S3 or ECR.</li><li>Deploy targets: <b>CodeDeploy</b> (EC2, Lambda, ECS blue/green), CloudFormation, ECS, S3, Elastic Beanstalk.</li></ul></div> }
const BUILDSPEC = `version: 0.2
phases:
  install:
    commands:
      - echo installing tools
  build:
    commands:
      - echo building the Yeti Treks site
      - echo running tests
  post_build:
    commands:
      - echo build finished
`
const codebuildRole = () => serviceRole('practice-codebuild-role', 'codebuild.amazonaws.com', [{ Effect: 'Allow', Action: ['logs:*', 's3:*', 'secretsmanager:GetSecretValue', 'ssm:GetParameters'], Resource: '*' }])
const projects = async () => ((await aws('codebuild', 'ListProjects')).projects || []).map((p) => ({ value: p, label: p }))

function Projects() {
  return (
    <ResourceTable
      title="Build projects" description="Managed build servers that run your buildspec." help={cbNotes}
      load={async () => { const names = (await aws('codebuild', 'ListProjects')).projects || []; return names.length ? (await aws('codebuild', 'BatchGetProjects', { names })).projects || [] : [] }}
      trackBy="name" nameOf={(p) => p.name} createHref="#/codebuild/create" createText="Create build project" what="build project"
      remove={(p) => aws('codebuild', 'DeleteProject', { name: p.name })}
      columns={[{ id: 'n', header: 'Name', cell: (p) => <Link href={`#/codebuild/p/${enc(p.name)}`}>{p.name}</Link> }, { id: 's', header: 'Source', cell: (p) => p.source?.type }, { id: 'i', header: 'Image', cell: (p) => p.environment?.image }, { id: 'c', header: 'Compute', cell: (p) => p.environment?.computeType }, { id: 'm', header: 'Created', cell: (p) => fmtDate(p.created) }]}
    />
  )
}

function CreateProject() {
  return (
    <CreateForm
      crumbs={crumbs(['CodeBuild', '#/codebuild'], ['Create', '#/codebuild/create'])} title="Create build project" help={cbNotes}
      sections={[
        { title: 'Project', fields: [{ id: 'name', label: 'Project name', required: true, placeholder: 'yeti-site-build', validate: (v) => (/^[A-Za-z0-9][A-Za-z0-9_-]{1,149}$/.test(v) ? '' : 'Letters, numbers, - and _.') }] },
        { title: 'Environment', fields: [
          { id: 'image', label: 'Image', type: 'select', default: 'aws/codebuild/amazonlinux-x86_64-standard:5.0', options: [{ value: 'aws/codebuild/amazonlinux-x86_64-standard:5.0', label: 'Amazon Linux 2023 standard 5.0' }, { value: 'aws/codebuild/standard:7.0', label: 'Ubuntu standard 7.0' }] },
          { id: 'compute', label: 'Compute', type: 'radio', default: 'BUILD_GENERAL1_SMALL', options: [{ value: 'BUILD_GENERAL1_SMALL', label: 'Small', description: '2 vCPU, 3 GB' }, { value: 'BUILD_GENERAL1_MEDIUM', label: 'Medium', description: '4 vCPU, 7 GB' }] }
        ] },
        { title: 'Buildspec', description: 'Used when the source has no buildspec.yml (and for builds started here, with no source).', fields: [{ id: 'spec', label: 'buildspec.yml', type: 'code', rows: 14, default: BUILDSPEC }] }
      ]}
      submitText="Create build project"
      info={<Alert type="info">Creates or reuses the service role <b>practice-codebuild-role</b> (trusts codebuild.amazonaws.com; may write logs and use S3).</Alert>}
      onSubmit={async (v) => {
        const role = await codebuildRole()
        await aws('codebuild', 'CreateProject', { name: v.name, source: { type: 'NO_SOURCE', buildspec: v.spec }, artifacts: { type: 'NO_ARTIFACTS' }, environment: { type: 'LINUX_CONTAINER', image: v.image, computeType: v.compute }, serviceRole: role })
        return `#/codebuild/p/${enc(v.name)}`
      }}
    />
  )
}

function ProjectPage({ name }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={crumbs(['CodeBuild', '#/codebuild'], [name, `#/codebuild/p/${enc(name)}`])} help={cbNotes}
      load={async () => {
        const p = (await aws('codebuild', 'BatchGetProjects', { names: [name] })).projects[0]
        if (!p) throw Object.assign(new Error(`Project ${name} not found`), { name: 'NotFound' })
        const ids = (await aws('codebuild', 'ListBuildsForProject', { projectName: name })).ids || []
        const builds = ids.length ? (await aws('codebuild', 'BatchGetBuilds', { ids: ids.slice(0, 20) })).builds || [] : []
        return { ...p, builds }
      }}
      title={(p) => p.name}
      actions={(p, reload) => <Button variant="primary" onClick={async () => { try { const b = (await aws('codebuild', 'StartBuild', { projectName: name })).build; notify('success', `Started ${b.id.split(':').pop().slice(0, 8)}.`); for (let i = 0; i < 6; i++) { await sleep(1500); reload() } } catch (e) { notify('error', errText(e)) } }}>Start build</Button>}
      summary={(p) => [{ label: 'Source', value: p.source?.type }, { label: 'Image', value: p.environment?.image }, { label: 'Compute', value: p.environment?.computeType }, { label: 'Service role', value: arnTail(p.serviceRole) }, { label: 'Builds', value: p.builds.length }, { label: 'ARN', value: p.arn }]}
      remove={() => aws('codebuild', 'DeleteProject', { name })} nameOf={(p) => p.name} afterDelete="#/codebuild" what="build project"
      tabs={(p) => [
        { id: 'history', label: 'Build history', content: <SubTable title="Builds" items={p.builds} trackBy="id" columns={[{ id: 'n', header: 'Build', cell: (b) => `#${b.buildNumber ?? ''} ${b.id.split(':').pop().slice(0, 8)}` }, { id: 's', header: 'Status', cell: (b) => <State value={b.buildStatus} /> }, { id: 'p', header: 'Phase', cell: (b) => b.currentPhase }, { id: 'i', header: 'Initiator', cell: (b) => b.initiator || '-' }, { id: 't', header: 'Started', cell: (b) => fmtDate(b.startTime) }, { id: 'd', header: 'Duration', cell: (b) => (b.endTime ? `${Math.round((new Date(b.endTime) - new Date(b.startTime)) / 1000)} s` : '-') }]} /> },
        { id: 'phases', label: 'Phases (latest build)', content: <SubTable title="Phases" description="Each buildspec phase in order." items={(p.builds[0]?.phases || []).map((x, i) => ({ ...x, i }))} trackBy="i" columns={[{ id: 'p', header: 'Phase', cell: (x) => x.phaseType }, { id: 's', header: 'Status', cell: (x) => <State value={x.phaseStatus || 'IN_PROGRESS'} /> }, { id: 'd', header: 'Seconds', cell: (x) => x.durationInSeconds ?? '-' }]} /> },
        { id: 'buildspec', label: 'Buildspec', content: <Container><Json value={p.source?.buildspec || '(from source)'} /></Container> }
      ]}
    />
  )
}

// ================================================================ CODEPIPELINE
// A tiny source.zip (index.html + buildspec.yml) to put in the source bucket.
const SAMPLE_ZIP = 'UEsDBBQAAAAIAEpShF3xy9WxKgAAACgAAAAKAAAAaW5kZXguaHRtbPNIzcnJV0grys9VKMlIVYhMLclUCClKzS5WKM4vLUpOVUgqzUvJSeUCAFBLAwQUAAAACABKUoRdUxVLBEMAAABMAAAADQAAAGJ1aWxkc3BlYy55bWwrSy0qzszPs1Iw0DPiKshILE4ttuJSUEgqzcxJATEUFJLzc3MT81KKITwFBV2F1OSMfIiKzLx0hcrUkkyF4sySVC4AUEsBAhQDFAAAAAgASlKEXfHL1bEqAAAAKAAAAAoAAAAAAAAAAAAAAKSBAAAAAGluZGV4Lmh0bWxQSwECFAMUAAAACABKUoRdUxVLBEMAAABMAAAADQAAAAAAAAAAAAAApIFSAAAAYnVpbGRzcGVjLnltbFBLBQYAAAAAAgACAHMAAADAAAAAAAA='

function Pipelines() {
  return (
    <ResourceTable
      title="Pipelines" description="Release pipelines: source → build → deploy." help={cbNotes}
      load={async () => (await aws('codepipeline', 'ListPipelines')).pipelines || []}
      trackBy="name" nameOf={(p) => p.name} createHref="#/codepipeline/create" createText="Create pipeline" what="pipeline"
      remove={(p) => aws('codepipeline', 'DeletePipeline', { name: p.name })}
      columns={[{ id: 'n', header: 'Name', cell: (p) => <Link href={`#/codepipeline/p/${enc(p.name)}`}>{p.name}</Link> }, { id: 't', header: 'Type', cell: (p) => p.pipelineType || 'V1' }, { id: 'v', header: 'Version', cell: (p) => p.version }, { id: 'u', header: 'Updated', cell: (p) => fmtDate(p.updated) }]}
    />
  )
}

function CreatePipeline() {
  return (
    <CreateForm
      crumbs={crumbs(['CodePipeline', '#/codepipeline'], ['Create', '#/codepipeline/create'])} title="Create pipeline" help={cbNotes}
      sections={[
        { title: 'Pipeline', fields: [{ id: 'name', label: 'Pipeline name', required: true, placeholder: 'yeti-release', validate: (v) => (/^[a-z0-9][a-z0-9-]{1,40}$/.test(v) ? '' : 'Lowercase letters, numbers and hyphens (used in the artifact bucket name).') }] },
        { title: 'Source stage (Amazon S3)', description: 'The source bucket must have versioning on; it is turned on for you.', fields: [
          { id: 'bucket', label: 'Source bucket', type: 'select', required: true, loadOptions: buckets },
          { id: 'key', label: 'Object key', default: 'source.zip', required: true },
          { id: 'sample', label: 'Upload a sample source.zip to that key', type: 'toggle', default: true, toggleText: (on) => (on ? 'Yes (index.html + buildspec.yml)' : 'No, it is already there') }
        ] },
        { title: 'Build stage (CodeBuild)', fields: [{ id: 'project', label: 'Build project', type: 'select', required: true, loadOptions: projects, empty: 'Create a CodeBuild project first' }] }
      ]}
      submitText="Create pipeline"
      info={<Alert type="info">Also creates the artifact store bucket <b>&lt;name&gt;-artifacts-{ACCOUNT}</b> and the role <b>practice-codepipeline-role</b> (trusts codepipeline.amazonaws.com; may use S3 and start CodeBuild).</Alert>}
      onSubmit={async (v) => {
        const role = await serviceRole('practice-codepipeline-role', 'codepipeline.amazonaws.com', [{ Effect: 'Allow', Action: ['s3:*', 'codebuild:StartBuild', 'codebuild:BatchGetBuilds'], Resource: '*' }])
        const store = `${v.name}-artifacts-${ACCOUNT}`
        await ensureBucket(store)
        await aws('s3', 'PutBucketVersioning', { Bucket: v.bucket, VersioningConfiguration: { Status: 'Enabled' } })
        if (v.sample) await aws('s3', 'PutObject', { Bucket: v.bucket, Key: v.key, Body: { $base64: SAMPLE_ZIP }, ContentType: 'application/zip' })
        await aws('codepipeline', 'CreatePipeline', { pipeline: { name: v.name, roleArn: role, artifactStore: { type: 'S3', location: store }, stages: [
          { name: 'Source', actions: [{ name: 'S3Source', actionTypeId: { category: 'Source', owner: 'AWS', provider: 'S3', version: '1' }, configuration: { S3Bucket: v.bucket, S3ObjectKey: v.key, PollForSourceChanges: 'false' }, outputArtifacts: [{ name: 'SourceOutput' }] }] },
          { name: 'Build', actions: [{ name: 'Build', actionTypeId: { category: 'Build', owner: 'AWS', provider: 'CodeBuild', version: '1' }, configuration: { ProjectName: v.project }, inputArtifacts: [{ name: 'SourceOutput' }], outputArtifacts: [{ name: 'BuildOutput' }] }] }
        ] } })
        return `#/codepipeline/p/${enc(v.name)}`
      }}
    />
  )
}

function PipelinePage({ name }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={crumbs(['CodePipeline', '#/codepipeline'], [name, `#/codepipeline/p/${enc(name)}`])} help={cbNotes}
      load={async () => {
        const [p, st, ex] = await Promise.all([
          aws('codepipeline', 'GetPipeline', { name }),
          aws('codepipeline', 'GetPipelineState', { name }),
          aws('codepipeline', 'ListPipelineExecutions', { pipelineName: name }).catch(() => ({}))
        ])
        return { ...p.pipeline, metadata: p.metadata, stages: st.stageStates || [], execs: ex.pipelineExecutionSummaries || [] }
      }}
      title={(p) => p.name}
      actions={(p, reload) => <Button variant="primary" onClick={async () => { try { await aws('codepipeline', 'StartPipelineExecution', { name }); notify('success', 'Release started.'); for (let i = 0; i < 8; i++) { await sleep(2000); reload() } } catch (e) { notify('error', errText(e)) } }}>Release change</Button>}
      summary={(p) => [{ label: 'Artifact store', value: p.artifactStore?.location }, { label: 'Role', value: arnTail(p.roleArn) }, { label: 'Version', value: p.version }, { label: 'Latest run', value: <State value={p.execs[0]?.status || 'Never run'} /> }]}
      remove={() => aws('codepipeline', 'DeletePipeline', { name })} nameOf={(p) => p.name} afterDelete="#/codepipeline" what="pipeline"
      tabs={(p) => [
        { id: 'stages', label: 'Stages', content: (
          <SpaceBetween size="m">
            {p.stages.map((s, i) => (
              <Container key={s.stageName} header={<Header variant="h3" actions={<State value={s.latestExecution?.status || 'Not run'} />}>{`${i + 1}. ${s.stageName}`}</Header>}>
                {(s.actionStates || []).map((a) => (
                  <KeyValuePairs key={a.actionName} columns={3} items={[{ label: 'Action', value: a.actionName }, { label: 'Status', value: <State value={a.latestExecution?.status || 'Not run'} /> }, { label: 'Details', value: a.latestExecution?.errorDetails?.message || a.latestExecution?.summary || '-' }]} />
                ))}
              </Container>
            ))}
          </SpaceBetween>
        ) },
        { id: 'history', label: 'Execution history', content: <SubTable title="Executions" items={p.execs} trackBy="pipelineExecutionId" columns={[{ id: 'i', header: 'Execution', cell: (x) => x.pipelineExecutionId.slice(0, 8) }, { id: 's', header: 'Status', cell: (x) => <State value={x.status} /> }, { id: 't', header: 'Trigger', cell: (x) => x.trigger?.triggerType || '-' }, { id: 'st', header: 'Started', cell: (x) => fmtDate(x.startTime) }]} /> }
      ]}
    />
  )
}

// ================================================================ WAF
const wafNotes = { title: 'Exam notes: AWS WAF', body: <div><ul><li>Layer-7 web firewall for <b>ALB, API Gateway, CloudFront, AppSync, Cognito, App Runner</b>. Not for NLB or EC2 directly.</li><li>A <b>web ACL</b> holds rules: <b>rate-based</b> (block an IP over N requests per window), <b>IP sets</b>, <b>geo match</b>, string/regex, size, and <b>AWS managed rule groups</b> (Common rule set, SQL injection, known bad inputs, bot control).</li><li>Rules are evaluated by <b>priority</b>; the <b>default action</b> applies when nothing matches.</li><li>Scope <b>REGIONAL</b> (ALB, API Gateway) vs <b>CLOUDFRONT</b> (must be created in us-east-1).</li><li><b>Shield Standard</b> (free, layer 3/4 DDoS) is always on; <b>Shield Advanced</b> adds DDoS response team and cost protection. <b>Firewall Manager</b> applies WAF across an Organization.</li></ul></div> }
const vis = (name) => ({ SampledRequestsEnabled: true, CloudWatchMetricsEnabled: true, MetricName: name.replace(/[^A-Za-z0-9-_]/g, '-') })

function WebAcls() {
  return (
    <ResourceTable
      title="Web ACLs" description="Regional web ACLs (for load balancers and API Gateway)." help={wafNotes}
      load={async () => (await aws('wafv2', 'ListWebACLs', { Scope: 'REGIONAL' })).WebACLs || []}
      trackBy="Id" nameOf={(a) => a.Name} createHref="#/waf/create" createText="Create web ACL" what="web ACL"
      remove={async (a) => { const g = await aws('wafv2', 'GetWebACL', { Name: a.Name, Scope: 'REGIONAL', Id: a.Id }); await aws('wafv2', 'DeleteWebACL', { Name: a.Name, Scope: 'REGIONAL', Id: a.Id, LockToken: g.LockToken }) }}
      columns={[{ id: 'n', header: 'Name', cell: (a) => <Link href={`#/waf/acl/${enc(a.Name)}/${a.Id}`}>{a.Name}</Link> }, { id: 'd', header: 'Description', cell: (a) => a.Description || '-' }, { id: 'i', header: 'ID', cell: (a) => a.Id }]}
    />
  )
}

function CreateWebAcl() {
  return (
    <CreateForm
      crumbs={crumbs(['WAF', '#/waf'], ['Create web ACL', '#/waf/create'])} title="Create web ACL" help={wafNotes}
      sections={[
        { title: 'Web ACL', fields: [
          { id: 'name', label: 'Name', required: true, placeholder: 'yeti-web-acl', validate: (v) => (/^[\w-]{1,128}$/.test(v) ? '' : 'Letters, numbers, - and _.') },
          { id: 'def', label: 'Default action', type: 'radio', default: 'Allow', options: [{ value: 'Allow', label: 'Allow', description: 'Allow anything no rule blocks (usual).' }, { value: 'Block', label: 'Block', description: 'Block anything no rule allows (allow-list).' }] }
        ] },
        { title: 'Rules', description: 'Evaluated in this order.', fields: [
          { id: 'rate', label: 'Rate limit per IP', type: 'toggle', default: true, toggleText: (on) => (on ? 'Block an IP above the limit' : 'Off') },
          { id: 'limit', label: 'Requests per 5 minutes', type: 'number', default: 100, showIf: (v) => v.rate },
          { id: 'common', label: 'AWS managed: Core rule set (OWASP top 10)', type: 'toggle', default: true },
          { id: 'sqli', label: 'AWS managed: SQL injection', type: 'toggle', default: false },
          { id: 'ips', label: 'Block these IPs (IP set)', type: 'textarea', placeholder: '203.0.113.7/32\n198.51.100.0/24' },
          { id: 'geo', label: 'Block these countries', placeholder: 'KP, IR', description: 'Two-letter country codes, comma separated.' }
        ] },
        { title: 'Associate', fields: [{ id: 'alb', label: 'Load balancer (optional)', type: 'select', loadOptions: async () => [{ value: '', label: 'Not now' }, ...((await aws('elbv2', 'DescribeLoadBalancers')).LoadBalancers || []).filter((l) => l.Type === 'application').map((l) => ({ value: l.LoadBalancerArn, label: l.LoadBalancerName }))] }] }
      ]}
      submitText="Create web ACL"
      onSubmit={async (v) => {
        const rules = []
        let p = 0
        if (v.rate) rules.push({ Name: 'rate-limit', Priority: p++, Statement: { RateBasedStatement: { Limit: Number(v.limit) || 100, AggregateKeyType: 'IP' } }, Action: { Block: {} }, VisibilityConfig: vis('rate-limit') })
        const ips = (v.ips || '').split(/\s+/).map((x) => x.trim()).filter(Boolean)
        if (ips.length) {
          const set = (await aws('wafv2', 'CreateIPSet', { Name: `${v.name}-blocked-ips`, Scope: 'REGIONAL', IPAddressVersion: 'IPV4', Addresses: ips })).Summary
          rules.push({ Name: 'blocked-ips', Priority: p++, Statement: { IPSetReferenceStatement: { ARN: set.ARN } }, Action: { Block: {} }, VisibilityConfig: vis('blocked-ips') })
        }
        const geo = (v.geo || '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean)
        if (geo.length) rules.push({ Name: 'geo-block', Priority: p++, Statement: { GeoMatchStatement: { CountryCodes: geo } }, Action: { Block: {} }, VisibilityConfig: vis('geo-block') })
        if (v.common) rules.push({ Name: 'aws-common', Priority: p++, Statement: { ManagedRuleGroupStatement: { VendorName: 'AWS', Name: 'AWSManagedRulesCommonRuleSet' } }, OverrideAction: { None: {} }, VisibilityConfig: vis('aws-common') })
        if (v.sqli) rules.push({ Name: 'aws-sqli', Priority: p++, Statement: { ManagedRuleGroupStatement: { VendorName: 'AWS', Name: 'AWSManagedRulesSQLiRuleSet' } }, OverrideAction: { None: {} }, VisibilityConfig: vis('aws-sqli') })
        const acl = (await aws('wafv2', 'CreateWebACL', { Name: v.name, Scope: 'REGIONAL', DefaultAction: { [v.def]: {} }, VisibilityConfig: vis(v.name), Rules: rules })).Summary
        if (v.alb) await aws('wafv2', 'AssociateWebACL', { WebACLArn: acl.ARN, ResourceArn: v.alb })
        return `#/waf/acl/${enc(v.name)}/${acl.Id}`
      }}
    />
  )
}

const ruleKind = (s) => (s.RateBasedStatement ? `Rate limit: ${s.RateBasedStatement.Limit} per 5 min per IP` : s.ManagedRuleGroupStatement ? `Managed: ${s.ManagedRuleGroupStatement.VendorName} ${s.ManagedRuleGroupStatement.Name}` : s.IPSetReferenceStatement ? `IP set ${arnTail(s.IPSetReferenceStatement.ARN)}` : s.GeoMatchStatement ? `Countries: ${s.GeoMatchStatement.CountryCodes.join(', ')}` : Object.keys(s)[0])

function WebAclPage({ name, id }) {
  const notify = useNotify()
  const [alb, setAlb] = useState(null)
  const { data: albs } = useData(async () => ((await aws('elbv2', 'DescribeLoadBalancers')).LoadBalancers || []).filter((l) => l.Type === 'application').map((l) => ({ value: l.LoadBalancerArn, label: l.LoadBalancerName })))
  return (
    <DetailPage
      crumbs={crumbs(['WAF', '#/waf'], [name, `#/waf/acl/${enc(name)}/${id}`])} help={wafNotes}
      load={async () => {
        const g = await aws('wafv2', 'GetWebACL', { Name: name, Scope: 'REGIONAL', Id: id })
        const res = (await aws('wafv2', 'ListResourcesForWebACL', { WebACLArn: g.WebACL.ARN, ResourceType: 'APPLICATION_LOAD_BALANCER' }).catch(() => ({}))).ResourceArns || []
        return { ...g.WebACL, LockToken: g.LockToken, res }
      }}
      title={(a) => a.Name}
      summary={(a) => [{ label: 'Default action', value: Object.keys(a.DefaultAction || {})[0] }, { label: 'Rules', value: (a.Rules || []).length }, { label: 'Capacity (WCU)', value: a.Capacity ?? '-' }, { label: 'Scope', value: 'REGIONAL' }, { label: 'ARN', value: a.ARN }]}
      remove={async (a) => { for (const r of a.res) await aws('wafv2', 'DisassociateWebACL', { ResourceArn: r }); await aws('wafv2', 'DeleteWebACL', { Name: name, Scope: 'REGIONAL', Id: id, LockToken: a.LockToken }) }} nameOf={(a) => a.Name} afterDelete="#/waf" what="web ACL"
      tabs={(a, reload) => [
        { id: 'rules', label: 'Rules', content: <SubTable title="Rules" description="Lowest priority number runs first." items={a.Rules || []} trackBy="Name" columns={[{ id: 'p', header: 'Priority', cell: (x) => x.Priority }, { id: 'n', header: 'Name', cell: (x) => x.Name }, { id: 'k', header: 'Rule', cell: (x) => ruleKind(x.Statement) }, { id: 'a', header: 'Action', cell: (x) => (x.Action ? Object.keys(x.Action)[0] : 'Use rule group actions') }]} /> },
        { id: 'assoc', label: 'Associated resources', content: (
          <SubTable
            title="Associated load balancers" items={a.res.map((x) => ({ arn: x }))} trackBy="arn"
            actions={<SpaceBetween direction="horizontal" size="xs"><Select selectedOption={alb} options={albs || []} placeholder="Choose an ALB" onChange={({ detail }) => setAlb(detail.selectedOption)} /><Button disabled={!alb} onClick={async () => { try { await aws('wafv2', 'AssociateWebACL', { WebACLArn: a.ARN, ResourceArn: alb.value }); notify('success', `Protecting ${alb.label}.`); reload() } catch (e) { notify('error', errText(e)) } }}>Associate</Button></SpaceBetween>}
            columns={[{ id: 'a', header: 'Load balancer', cell: (x) => x.arn.split('/').slice(-2, -1)[0] || arnTail(x.arn) }, { id: 'r', header: 'ARN', cell: (x) => x.arn }, { id: 'd', header: '', cell: (x) => <Button variant="inline-link" onClick={async () => { try { await aws('wafv2', 'DisassociateWebACL', { ResourceArn: x.arn }); reload() } catch (e) { notify('error', errText(e)) } }}>Disassociate</Button> }]}
          />
        ) }
      ]}
    />
  )
}

// ================================================================ GUARDDUTY
const gdNotes = { title: 'Exam notes: GuardDuty', body: <div><ul><li><b>Threat detection</b> with machine learning over CloudTrail management events, <b>VPC Flow Logs</b> and <b>DNS logs</b> (you do not need to turn those logs on yourself), plus optional S3, EKS, RDS login, Lambda network, malware and runtime monitoring.</li><li>Findings such as crypto-mining, credential exfiltration, port scans, calls from known bad IPs. Severity Low (1-3.9), Medium (4-6.9), High (7-8.9), Critical (9+).</li><li>Respond automatically: <b>EventBridge rule</b> on findings → Lambda / SNS / Step Functions.</li><li>Multi-account with a delegated administrator in Organizations. Compare: <b>Inspector</b> (vulnerabilities in EC2/ECR/Lambda), <b>Macie</b> (sensitive data in S3), <b>Security Hub</b> (one dashboard of findings), <b>Detective</b> (investigate).</li></ul></div> }
const sevColor = (s) => (s >= 9 ? 'severity-critical' : s >= 7 ? 'severity-high' : s >= 4 ? 'severity-medium' : 'severity-low')
const sevName = (s) => (s >= 9 ? 'Critical' : s >= 7 ? 'High' : s >= 4 ? 'Medium' : 'Low')

function GuardDuty() {
  useHelp(gdNotes.title, gdNotes.body)
  const notify = useNotify()
  const [busy, setBusy] = useState(false)
  const [sev, setSev] = useState('all')
  const { data, reload } = useData(async () => {
    const id = ((await aws('guardduty', 'ListDetectors')).DetectorIds || [])[0]
    if (!id) return { id: null }
    const det = await aws('guardduty', 'GetDetector', { DetectorId: id })
    const ids = (await aws('guardduty', 'ListFindings', { DetectorId: id, MaxResults: 50, FindingCriteria: { Criterion: { 'service.archived': { Eq: ['false'] } } } }).catch(() => aws('guardduty', 'ListFindings', { DetectorId: id, MaxResults: 50 }))).FindingIds || []
    const findings = ids.length ? (await aws('guardduty', 'GetFindings', { DetectorId: id, FindingIds: ids })).Findings || [] : []
    return { id, det, findings: findings.sort((a, b) => b.Severity - a.Severity) }
  })
  if (!data) return null
  const act = async (fn, ok) => { setBusy(true); try { await fn(); notify('success', ok); reload() } catch (e) { notify('error', errText(e)) } setBusy(false) }
  const shown = (data.findings || []).filter((f) => sev === 'all' || sevName(f.Severity) === sev)
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Finds threats in CloudTrail, VPC Flow Logs and DNS logs." actions={data.id && <SpaceBetween direction="horizontal" size="xs"><Button loading={busy} onClick={() => act(() => aws('guardduty', 'CreateSampleFindings', { DetectorId: data.id }), 'Sample findings generated.')}>Generate sample findings</Button><Button onClick={reload} iconName="refresh" ariaLabel="Refresh" /></SpaceBetween>}>GuardDuty</Header>
      {!data.id ? (
        <Alert type="info" header="GuardDuty is off" action={<Button variant="primary" loading={busy} onClick={() => act(() => aws('guardduty', 'CreateDetector', { Enable: true, FindingPublishingFrequency: 'FIFTEEN_MINUTES' }), 'GuardDuty enabled.')}>Enable GuardDuty</Button>}>One detector per account per Region. In real AWS there is a 30-day free trial, then you pay per GB of logs analysed.</Alert>
      ) : (
        <>
          <Container header={<Header variant="h2" actions={<Button onClick={() => act(async () => { await aws('guardduty', 'DeleteDetector', { DetectorId: data.id }) }, 'GuardDuty disabled and its findings deleted.')}>Disable GuardDuty</Button>}>Detector</Header>}>
            <KeyValuePairs columns={4} items={[{ label: 'Status', value: <State value={data.det.Status} /> }, { label: 'Detector ID', value: data.id }, { label: 'Publishing frequency', value: data.det.FindingPublishingFrequency }, { label: 'Enabled', value: fmtDate(data.det.CreatedAt) }]} />
          </Container>
          <Table
            header={<Header counter={`(${shown.length})`} description="Highest severity first. Send these to EventBridge to respond automatically." actions={<SpaceBetween direction="horizontal" size="xs"><SegmentedControl selectedId={sev} onChange={({ detail }) => setSev(detail.selectedId)} options={[{ id: 'all', text: 'All' }, { id: 'Critical', text: 'Critical' }, { id: 'High', text: 'High' }, { id: 'Medium', text: 'Medium' }, { id: 'Low', text: 'Low' }]} /><Button disabled={!shown.length} onClick={() => act(() => aws('guardduty', 'ArchiveFindings', { DetectorId: data.id, FindingIds: shown.map((f) => f.Id) }), 'Findings archived.')}>Archive shown</Button></SpaceBetween>}>Findings</Header>}
            items={shown} trackBy="Id" wrapLines
            columnDefinitions={[{ id: 's', header: 'Severity', cell: (f) => <Badge color={sevColor(f.Severity)}>{`${sevName(f.Severity)} ${f.Severity}`}</Badge> }, { id: 't', header: 'Finding type', cell: (f) => <code>{f.Type}</code> }, { id: 'ti', header: 'Title', cell: (f) => f.Title }, { id: 'r', header: 'Resource', cell: (f) => f.Resource?.ResourceType }, { id: 'u', header: 'Last seen', cell: (f) => fmtDate(f.UpdatedAt) }]}
            empty={<Box textAlign="center" color="text-body-secondary">No findings. Click Generate sample findings to see what GuardDuty reports.</Box>}
          />
        </>
      )}
    </SpaceBetween>
  )
}

// ================================================================ registry
export default [
  { id: 'cloudformation', section: 'Management and governance', group: 'CloudFormation', nav: [{ text: 'Stacks', href: '#/cloudformation' }], home: { key: 'cloudformation', name: 'CFN', color: '#E7157B', href: '#/cloudformation' },
    routes: [r(/^\/cloudformation$/, () => <Stacks />, '#/cloudformation', 'table', 'CloudFormation stacks'), r(/^\/cloudformation\/create$/, () => <CreateStack />, '#/cloudformation', 'form', 'Create stack'), r(/^\/cloudformation\/stack\/([^/]+)$/, (m) => <StackPage name={dec(m[1])} />, '#/cloudformation', 'default', (m) => `Stack ${dec(m[1])}`)],
    tasks: [{ title: 'Build infrastructure from a template', sub: 'With CloudFormation · 4 mins', href: '#/cloudformation/create', check: async () => ((await aws('cloudformation', 'DescribeStacks')).Stacks || []).length > 0 }] },
  { id: 'config', section: 'Management and governance', group: 'AWS Config', nav: [{ text: 'Rules and compliance', href: '#/config' }], home: { key: 'config', name: 'CFG', color: '#E7157B', href: '#/config' },
    routes: [r(/^\/config$/, () => <ConfigHome />, '#/config', 'default', 'AWS Config'), r(/^\/config\/rules\/add$/, () => <AddRule />, '#/config', 'form', 'Add Config rule'), r(/^\/config\/rule\/([^/]+)$/, (m) => <RulePage name={dec(m[1])} />, '#/config', 'default', (m) => `Config rule ${dec(m[1])}`)],
    tasks: [{ title: 'Find buckets without versioning', sub: 'With AWS Config rules · 3 mins', href: '#/config', check: async () => ((await aws('config', 'DescribeConfigRules')).ConfigRules || []).length > 0 }] },
  { id: 'codebuild', section: 'Developer tools', group: 'CodeBuild', nav: [{ text: 'Build projects', href: '#/codebuild' }], home: { key: 'codebuild', name: 'CB', color: '#C925D1', href: '#/codebuild' },
    routes: [r(/^\/codebuild$/, () => <Projects />, '#/codebuild', 'table', 'CodeBuild projects'), r(/^\/codebuild\/create$/, () => <CreateProject />, '#/codebuild', 'form', 'Create build project'), r(/^\/codebuild\/p\/([^/]+)$/, (m) => <ProjectPage name={dec(m[1])} />, '#/codebuild', 'default', (m) => `Build project ${dec(m[1])}`)],
    tasks: [{ title: 'Build code without build servers', sub: 'With CodeBuild · 3 mins', href: '#/codebuild/create', check: async () => ((await aws('codebuild', 'ListProjects')).projects || []).length > 0 }] },
  { id: 'codepipeline', section: 'Developer tools', group: 'CodePipeline', nav: [{ text: 'Pipelines', href: '#/codepipeline' }], home: { key: 'codepipeline', name: 'CP', color: '#C925D1', href: '#/codepipeline' },
    routes: [r(/^\/codepipeline$/, () => <Pipelines />, '#/codepipeline', 'table', 'CodePipeline pipelines'), r(/^\/codepipeline\/create$/, () => <CreatePipeline />, '#/codepipeline', 'form', 'Create pipeline'), r(/^\/codepipeline\/p\/([^/]+)$/, (m) => <PipelinePage name={dec(m[1])} />, '#/codepipeline', 'default', (m) => `Pipeline ${dec(m[1])}`)],
    tasks: [{ title: 'Release on every upload', sub: 'With CodePipeline · 5 mins', href: '#/codepipeline/create', check: async () => ((await aws('codepipeline', 'ListPipelines')).pipelines || []).length > 0 }] },
  { id: 'acm', section: 'Security, identity', group: 'Certificate Manager', nav: [{ text: 'Certificates', href: '#/acm' }], home: { key: 'acm', name: 'ACM', color: '#DD344C', href: '#/acm' },
    routes: [r(/^\/acm$/, () => <Certificates />, '#/acm', 'table', 'ACM certificates'), r(/^\/acm\/request$/, () => <RequestCertificate />, '#/acm', 'form', 'Request certificate'), r(/^\/acm\/cert\/(.+)$/, (m) => <CertificatePage arn={dec(m[1])} />, '#/acm', 'default', 'Certificate')],
    tasks: [{ title: 'Get a free TLS certificate', sub: 'With ACM DNS validation · 2 mins', href: '#/acm/request', check: async () => ((await aws('acm', 'ListCertificates', {})).CertificateSummaryList || []).length > 0 }] },
  { id: 'waf', section: 'Security, identity', group: 'WAF', nav: [{ text: 'Web ACLs', href: '#/waf' }], home: { key: 'waf', name: 'WAF', color: '#DD344C', href: '#/waf' },
    routes: [r(/^\/waf$/, () => <WebAcls />, '#/waf', 'table', 'WAF web ACLs'), r(/^\/waf\/create$/, () => <CreateWebAcl />, '#/waf', 'form', 'Create web ACL'), r(/^\/waf\/acl\/([^/]+)\/([\w-]+)$/, (m) => <WebAclPage name={dec(m[1])} id={m[2]} />, '#/waf', 'default', (m) => `Web ACL ${dec(m[1])}`)],
    tasks: [{ title: 'Rate-limit attackers on your ALB', sub: 'With AWS WAF · 3 mins', href: '#/waf/create', check: async () => ((await aws('wafv2', 'ListWebACLs', { Scope: 'REGIONAL' })).WebACLs || []).length > 0 }] },
  { id: 'guardduty', section: 'Security, identity', group: 'GuardDuty', nav: [{ text: 'Findings', href: '#/guardduty' }], home: { key: 'guardduty', name: 'GD', color: '#DD344C', href: '#/guardduty' },
    routes: [r(/^\/guardduty$/, () => <GuardDuty />, '#/guardduty', 'default', 'GuardDuty')],
    tasks: [{ title: 'Detect threats in your account', sub: 'With GuardDuty · 2 mins', href: '#/guardduty', check: async () => ((await aws('guardduty', 'ListDetectors')).DetectorIds || []).length > 0 }] }
]
