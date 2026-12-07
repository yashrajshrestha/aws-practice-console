// AWS Lambda: functions, create (runtime, architecture, execution role), code editor + deploy,
// test events with logs, monitoring (CloudWatch Logs), configuration, triggers, versions and aliases.
import React, { useEffect, useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Input from '@cloudscape-design/components/input'
import Select from '@cloudscape-design/components/select'
import Textarea from '@cloudscape-design/components/textarea'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import FormField from '@cloudscape-design/components/form-field'
import Alert from '@cloudscape-design/components/alert'
import Badge from '@cloudscape-design/components/badge'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import { useNotify } from '../shell.jsx'
import { aws, fmtDate, fmtSize, State, ResourceTable, DetailPage, CreateForm, SubTable, Json, crumbs } from '../lib/kit.jsx'
import { makeZip, toBase64 } from '../lib/zip.js'
import VpcTab from './lambdaVpc.jsx'

const base = (text, href) => crumbs(['Lambda', '#/lambda'], [text, href])
const enc = encodeURIComponent
const dec = decodeURIComponent
const errText = (e) => `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`

// Runtimes as of late 2026 (Node.js 20 deprecated 2026-04-30; Amazon Linux 2 runtimes end 2026-06-30).
const RUNTIMES = [
  { value: 'python3.14', label: 'Python 3.14', file: 'lambda_function.py', handler: 'lambda_function.lambda_handler' },
  { value: 'python3.13', label: 'Python 3.13', file: 'lambda_function.py', handler: 'lambda_function.lambda_handler' },
  { value: 'python3.12', label: 'Python 3.12', file: 'lambda_function.py', handler: 'lambda_function.lambda_handler' },
  { value: 'nodejs24.x', label: 'Node.js 24.x', file: 'index.mjs', handler: 'index.handler' },
  { value: 'nodejs22.x', label: 'Node.js 22.x', file: 'index.mjs', handler: 'index.handler' },
  { value: 'nodejs20.x', label: 'Node.js 20.x (deprecated)', file: 'index.mjs', handler: 'index.handler', deprecated: true },
  { value: 'ruby3.4', label: 'Ruby 3.4', file: 'lambda_function.rb', handler: 'lambda_function.lambda_handler' }
]
const TEMPLATE = {
  py: 'import json\nimport os\n\n\ndef lambda_handler(event, context):\n    print("Received event:", json.dumps(event))\n    name = event.get("name", "world")\n    return {\n        "statusCode": 200,\n        "body": json.dumps({"message": f"Hello, {name}!", "stage": os.environ.get("STAGE", "none")}),\n    }\n',
  js: 'export const handler = async (event) => {\n  console.log("Received event:", JSON.stringify(event));\n  const name = event.name ?? "world";\n  return {\n    statusCode: 200,\n    body: JSON.stringify({ message: `Hello, ${name}!`, stage: process.env.STAGE ?? "none" }),\n  };\n};\n',
  rb: 'require "json"\n\ndef lambda_handler(event:, context:)\n  puts "Received event: #{event.to_json}"\n  { statusCode: 200, body: { message: "Hello, #{event["name"] || "world"}!" }.to_json }\nend\n'
}
const rt = (v) => RUNTIMES.find((r) => r.value === v) || RUNTIMES[0]
const templateFor = (runtime) => (runtime.startsWith('python') ? TEMPLATE.py : runtime.startsWith('ruby') ? TEMPLATE.rb : TEMPLATE.js)

// The console keeps the last code it deployed (the emulator returns code only as a zip download).
const codeKey = (fn) => `practice-lambda-code:${fn}`
const loadCode = (fn) => { try { return localStorage.getItem(codeKey(fn)) } catch { return null } }
const saveCode = (fn, code) => { try { localStorage.setItem(codeKey(fn), code) } catch {} }
const zipFor = (runtime, code) => ({ $base64: toBase64(makeZip([{ name: rt(runtime).file, text: code }])) })

const notes = {
  title: 'Exam notes: Lambda',
  body: (
    <div>
      <ul>
        <li>Serverless functions: pay per request and per GB-second. Max <b>15 minutes</b> per run, memory 128 MB-10 GB (CPU scales with memory).</li>
        <li><b>Execution role</b>: what the function may call. <b>Resource-based policy</b>: who may invoke it (S3, SNS, API Gateway…).</li>
        <li>Invocation: synchronous (API Gateway, ALB), asynchronous (S3, SNS, EventBridge: retries + DLQ/destinations), event source mappings (SQS, Kinesis, DynamoDB Streams: Lambda polls).</li>
        <li>Concurrency: 1,000 per Region by default. <b>Reserved</b> concurrency caps and guarantees; <b>provisioned</b> concurrency removes cold starts. <b>SnapStart</b> speeds Java/Python/.NET starts.</li>
        <li>Inside a VPC: needs subnets + security groups; reach the internet via NAT. Connect to RDS through <b>RDS Proxy</b>.</li>
        <li>Versions are immutable; <b>aliases</b> point to versions and can split traffic (canary).</li>
        <li>Long or chained work: <b>Step Functions</b> or durable functions (2025). Containers up to 10 GB images.</li>
      </ul>
    </div>
  )
}

// ================================================================ FUNCTIONS
function Functions() {
  return (
    <ResourceTable
      title="Functions"
      description="Run code without managing servers."
      help={notes}
      load={async () => (await aws('lambda', 'ListFunctions')).Functions || []}
      trackBy="FunctionName"
      nameOf={(f) => f.FunctionName}
      createHref="#/lambda/create"
      createText="Create function"
      what="function"
      remove={(f) => aws('lambda', 'DeleteFunction', { FunctionName: f.FunctionName })}
      deleteWarning="Its log group stays in CloudWatch Logs."
      columns={[
        { id: 'n', header: 'Function name', cell: (f) => <Link href={`#/lambda/fn/${enc(f.FunctionName)}`}>{f.FunctionName}</Link> },
        { id: 'p', header: 'Package type', cell: (f) => f.PackageType || 'Zip' },
        { id: 'r', header: 'Runtime', cell: (f) => <>{rt(f.Runtime).label}{rt(f.Runtime).deprecated && <> <Badge color="red">Deprecated</Badge></>}</> },
        { id: 'a', header: 'Architecture', cell: (f) => (f.Architectures || ['x86_64']).join(', ') },
        { id: 'm', header: 'Memory', cell: (f) => `${f.MemorySize} MB` },
        { id: 't', header: 'Timeout', cell: (f) => `${f.Timeout} s` },
        { id: 's', header: 'Code size', cell: (f) => fmtSize(f.CodeSize) },
        { id: 'l', header: 'Last modified', cell: (f) => fmtDate(f.LastModified) }
      ]}
    />
  )
}

async function ensureBasicRole(name) {
  const roleName = `${name}-role`.slice(0, 64)
  const trust = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }] }
  let arn
  try {
    arn = (await aws('iam', 'CreateRole', { RoleName: roleName, AssumeRolePolicyDocument: JSON.stringify(trust), Description: `Execution role for Lambda ${name}` })).Role.Arn
  } catch (e) {
    if (!/EntityAlreadyExists|already exists/i.test(errText(e))) throw e
    arn = (await aws('iam', 'GetRole', { RoleName: roleName })).Role.Arn
  }
  await aws('iam', 'AttachRolePolicy', { RoleName: roleName, PolicyArn: 'arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole' }).catch(() => {})
  return arn
}

async function createWithRetry(input) {
  // A brand-new role can take a moment to become assumable (IAM is eventually consistent).
  for (let i = 0; i < 5; i++) {
    try { return await aws('lambda', 'CreateFunction', input) } catch (e) {
      if (i < 4 && /cannot be assumed/i.test(e.message)) { await new Promise((r) => setTimeout(r, 1500)); continue }
      throw e
    }
  }
}

function CreateFunction() {
  return (
    <CreateForm
      crumbs={base('Functions', '#/lambda').concat({ text: 'Create function', href: '#/lambda/create' })}
      title="Create function"
      description="Author from scratch with a hello-world handler."
      help={notes}
      sections={[
        { title: 'Basic information', fields: [
          { id: 'name', label: 'Function name', required: true, placeholder: 'hello-world', validate: (v) => (/^[a-zA-Z0-9-_]{1,64}$/.test(v) ? '' : 'Up to 64 letters, numbers, hyphens and underscores.') },
          { id: 'runtime', label: 'Runtime', type: 'select', default: 'python3.13', options: RUNTIMES.map((r) => ({ value: r.value, label: r.label, description: r.deprecated ? 'Deprecated since 2026-04-30: no new security patches.' : undefined })) },
          { id: 'arch', label: 'Architecture', type: 'radio', default: 'arm64', options: [{ value: 'arm64', label: 'arm64', description: 'Graviton: up to 34% better price performance.' }, { value: 'x86_64', label: 'x86_64' }] }
        ] },
        { title: 'Permissions', description: 'The execution role decides what your function can call.', fields: [
          { id: 'roleMode', label: 'Execution role', type: 'radio', default: 'new', options: [
            { value: 'new', label: 'Create a new role with basic Lambda permissions', description: 'Trusts lambda.amazonaws.com; can write logs to CloudWatch.' },
            { value: 'existing', label: 'Use an existing role', description: 'Must trust lambda.amazonaws.com.' }
          ] },
          { id: 'role', label: 'Existing role', type: 'select', showIf: (v) => v.roleMode === 'existing', loadOptions: async () => ((await aws('iam', 'ListRoles')).Roles || []).filter((r) => decodeURIComponent(JSON.stringify(r.AssumeRolePolicyDocument || '')).includes('lambda.amazonaws.com')).map((r) => ({ value: r.Arn, label: r.RoleName })), empty: 'No roles trust Lambda yet' }
        ] },
        { title: 'Additional configuration', fields: [
          { id: 'mem', label: 'Memory (MB)', type: 'number', default: 128, validate: (n) => (n < 128 || n > 10240 ? '128 to 10,240 MB.' : '') },
          { id: 'timeout', label: 'Timeout (seconds)', type: 'number', default: 3, validate: (n) => (n < 1 || n > 900 ? '1 to 900 seconds (15 minutes).' : '') },
          { id: 'stage', label: 'Environment variable STAGE', default: 'dev' }
        ] }
      ]}
      submitText="Create function"
      onSubmit={async (v) => {
        const role = v.roleMode === 'new' ? await ensureBasicRole(v.name) : v.role
        if (!role) throw new Error('Choose an execution role.')
        const code = templateFor(v.runtime)
        await createWithRetry({ FunctionName: v.name, Runtime: v.runtime, Handler: rt(v.runtime).handler, Role: role, Architectures: [v.arch], MemorySize: v.mem, Timeout: v.timeout, Code: { ZipFile: zipFor(v.runtime, code) }, ...(v.stage ? { Environment: { Variables: { STAGE: v.stage } } } : {}) })
        saveCode(v.name, code)
        return `#/lambda/fn/${enc(v.name)}`
      }}
      cli={(v) => `zip function.zip ${rt(v.runtime).file}\naws lambda create-function --function-name ${v.name || 'NAME'} --runtime ${v.runtime} --handler ${rt(v.runtime).handler} --architectures ${v.arch} --role ${v.roleMode === 'new' ? `arn:aws:iam::000000000000:role/${v.name || 'NAME'}-role` : v.role || 'ROLE_ARN'} --zip-file fileb://function.zip --memory-size ${v.mem} --timeout ${v.timeout}`}
    />
  )
}

// ================================================================ FUNCTION PAGE
function CodeTab({ fn, reload }) {
  const notify = useNotify()
  const [code, setCode] = useState(loadCode(fn.FunctionName) ?? '')
  const [busy, setBusy] = useState(false)
  const known = loadCode(fn.FunctionName) !== null
  return (
    <Container header={<Header variant="h2" description={`Runtime ${rt(fn.Runtime).label} · Handler ${fn.Handler} · file ${rt(fn.Runtime).file}`} actions={<Button variant="primary" loading={busy} onClick={async () => {
      setBusy(true)
      try {
        await aws('lambda', 'UpdateFunctionCode', { FunctionName: fn.FunctionName, ZipFile: zipFor(fn.Runtime, code) })
        saveCode(fn.FunctionName, code)
        notify('success', 'Deployed. The new code runs on the next invocation.')
        reload()
      } catch (e) { notify('error', errText(e)) }
      setBusy(false)
    }}>Deploy</Button>}>Code source</Header>}>
      <SpaceBetween size="s">
        {!known && <Alert type="info">This function was not created in this browser, so its code is not shown. Deploying replaces it. <Button variant="inline-link" onClick={() => setCode(templateFor(fn.Runtime))}>Load a hello-world template</Button></Alert>}
        <div className="policy-json"><Textarea value={code} onChange={({ detail }) => setCode(detail.value)} rows={18} spellcheck={false} /></div>
      </SpaceBetween>
    </Container>
  )
}

function TestTab({ fn }) {
  const notify = useNotify()
  const [event, setEvent] = useState(JSON.stringify({ name: 'Yash' }, null, 2))
  const [type, setType] = useState({ value: 'RequestResponse', label: 'Synchronous (RequestResponse)' })
  const [res, setRes] = useState(null)
  const [busy, setBusy] = useState(false)
  async function run() {
    let payload
    try { payload = JSON.parse(event) } catch (e) { return notify('error', `Event JSON: ${e.message}`) }
    setBusy(true)
    const t0 = performance.now()
    try {
      const r = await aws('lambda', 'Invoke', { FunctionName: fn.FunctionName, InvocationType: type.value, LogType: type.value === 'RequestResponse' ? 'Tail' : 'None', Payload: { $base64: btoa(unescape(encodeURIComponent(JSON.stringify(payload)))) } })
      const body = r.Payload?.$base64 ? decodeURIComponent(escape(atob(r.Payload.$base64))) : ''
      const logs = r.LogResult ? decodeURIComponent(escape(atob(r.LogResult))) : ''
      setRes({ status: r.StatusCode, error: r.FunctionError, body, logs, ms: Math.round(performance.now() - t0), version: r.ExecutedVersion })
    } catch (e) { notify('error', errText(e)) }
    setBusy(false)
  }
  const pretty = (s) => { try { return JSON.stringify(JSON.parse(s), null, 2) } catch { return s } }
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2" actions={<Button variant="primary" loading={busy} onClick={run}>Test</Button>}>Test event</Header>}>
        <SpaceBetween size="s">
          <FormField label="Invocation type"><Select selectedOption={type} onChange={({ detail }) => setType(detail.selectedOption)} options={[{ value: 'RequestResponse', label: 'Synchronous (RequestResponse)' }, { value: 'Event', label: 'Asynchronous (Event)', description: 'Returns 202 at once; retries twice on error.' }, { value: 'DryRun', label: 'DryRun', description: 'Only checks permissions and parameters.' }]} /></FormField>
          <FormField label="Event JSON"><div className="policy-json"><Textarea value={event} onChange={({ detail }) => setEvent(detail.value)} rows={8} spellcheck={false} /></div></FormField>
        </SpaceBetween>
      </Container>
      {res && (
        <Container header={<Header variant="h2">{res.error ? <StatusIndicator type="error">Execution result: failed ({res.error})</StatusIndicator> : <StatusIndicator type="success">Execution result: succeeded (status {res.status})</StatusIndicator>}</Header>}>
          <SpaceBetween size="m">
            <Box color="text-body-secondary">Round trip {res.ms} ms{res.version ? ` · version ${res.version}` : ''}</Box>
            {res.body && <div><Box variant="awsui-key-label">Response</Box><Json value={pretty(res.body)} /></div>}
            {res.logs && <div><Box variant="awsui-key-label">Log output (last 4 KB)</Box><Json value={res.logs} /></div>}
            {res.status === 202 && <Box>Accepted for asynchronous processing. Check the Monitor tab for logs.</Box>}
          </SpaceBetween>
        </Container>
      )}
    </SpaceBetween>
  )
}

function MonitorTab({ fn }) {
  const [streams, setStreams] = useState(null)
  const [events, setEvents] = useState([])
  const group = `/aws/lambda/${fn.FunctionName}`
  const load = async () => {
    try {
      const s = (await aws('logs', 'DescribeLogStreams', { logGroupName: group, orderBy: 'LastEventTime', descending: true, limit: 5 })).logStreams || []
      setStreams(s)
      if (s[0]) setEvents((await aws('logs', 'GetLogEvents', { logGroupName: group, logStreamName: s[0].logStreamName, limit: 50 })).events || [])
    } catch { setStreams([]) }
  }
  useEffect(() => { load() }, [fn.FunctionName])
  return (
    <SpaceBetween size="l">
      <SubTable title="Recent log streams" description={`CloudWatch Logs group ${group}. Each execution environment writes its own stream.`} items={streams || []} trackBy="logStreamName" actions={<Button iconName="refresh" onClick={load} ariaLabel="Refresh" />} columns={[{ id: 'n', header: 'Log stream', cell: (s) => s.logStreamName }, { id: 't', header: 'Last event', cell: (s) => fmtDate(s.lastEventTimestamp) }]} empty="No logs yet. Run a test." />
      {events.length > 0 && <Container header={<Header variant="h2">Latest stream events</Header>}><Json value={events.map((e) => `${new Date(e.timestamp).toISOString()}  ${e.message.trimEnd()}`).join('\n')} /></Container>}
    </SpaceBetween>
  )
}

function ConfigTab({ fn, reload }) {
  const notify = useNotify()
  const [mem, setMem] = useState(String(fn.MemorySize))
  const [timeout, setTimeoutS] = useState(String(fn.Timeout))
  const [env, setEnv] = useState(Object.entries(fn.Environment?.Variables || {}).map(([k, v]) => `${k}=${v}`).join('\n'))
  const [url, setUrl] = useState(undefined)
  const [policy, setPolicy] = useState(null)
  const [conc, setConc] = useState(null)
  const [concVal, setConcVal] = useState('10')
  const [maps, setMaps] = useState([])
  const [src, setSrc] = useState(null)
  const [sources, setSources] = useState([])
  const act = async (fnc, msg) => { try { await fnc(); notify('success', msg); reload() } catch (e) { notify('error', errText(e)) } }
  useEffect(() => {
    aws('lambda', 'GetFunctionUrlConfig', { FunctionName: fn.FunctionName }).then((r) => setUrl(r)).catch(() => setUrl(null))
    aws('lambda', 'GetPolicy', { FunctionName: fn.FunctionName }).then((r) => setPolicy(JSON.parse(r.Policy))).catch(() => setPolicy(null))
    aws('lambda', 'GetFunctionConcurrency', { FunctionName: fn.FunctionName }).then((r) => setConc(r.ReservedConcurrentExecutions ?? null)).catch(() => {})
    aws('lambda', 'ListEventSourceMappings', { FunctionName: fn.FunctionName }).then((r) => setMaps(r.EventSourceMappings || [])).catch(() => {})
    ;(async () => {
      const q = await aws('sqs', 'ListQueues').catch(() => ({}))
      const qs = await Promise.all((q.QueueUrls || []).map(async (u) => ({ value: (await aws('sqs', 'GetQueueAttributes', { QueueUrl: u, AttributeNames: ['QueueArn'] })).Attributes.QueueArn, label: `SQS: ${u.split('/').pop()}` })))
      const t = (await aws('dynamodb', 'ListTables').catch(() => ({}))).TableNames || []
      const ds = (await Promise.all(t.map(async (n) => (await aws('dynamodb', 'DescribeTable', { TableName: n })).Table))).filter((x) => x.LatestStreamArn).map((x) => ({ value: x.LatestStreamArn, label: `DynamoDB stream: ${x.TableName}` }))
      setSources([...qs, ...ds])
    })()
  }, [fn])
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2" actions={<Button onClick={() => act(() => aws('lambda', 'UpdateFunctionConfiguration', { FunctionName: fn.FunctionName, MemorySize: Number(mem), Timeout: Number(timeout) }), 'General configuration saved.')}>Save</Button>}>General configuration</Header>}>
        <ColumnLayout columns={3}>
          <FormField label="Memory (MB)" description="CPU grows with memory."><Input value={mem} onChange={({ detail }) => setMem(detail.value)} /></FormField>
          <FormField label="Timeout (seconds)" description="Max 900 (15 min)."><Input value={timeout} onChange={({ detail }) => setTimeoutS(detail.value)} /></FormField>
          <FormField label="Ephemeral storage (/tmp)"><Box>{fn.EphemeralStorage?.Size || 512} MB</Box></FormField>
        </ColumnLayout>
      </Container>
      <Container header={<Header variant="h2" description="One KEY=value per line. Encrypted at rest with KMS. Put secrets in Secrets Manager instead." actions={<Button onClick={() => {
        const vars = Object.fromEntries(env.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => [l.split('=')[0], l.split('=').slice(1).join('=')]))
        act(() => aws('lambda', 'UpdateFunctionConfiguration', { FunctionName: fn.FunctionName, Environment: { Variables: vars } }), 'Environment variables saved.')
      }}>Save</Button>}>Environment variables</Header>}>
        <div className="policy-json"><Textarea value={env} onChange={({ detail }) => setEnv(detail.value)} rows={4} spellcheck={false} placeholder="STAGE=prod" /></div>
      </Container>
      <Container header={<Header variant="h2">Permissions</Header>}>
        <SpaceBetween size="s">
          <Box>Execution role: <Link href={`#/iam/roles/${enc(fn.Role.split('/').pop())}`}>{fn.Role.split('/').pop()}</Link></Box>
          <Box variant="awsui-key-label">Resource-based policy (who may invoke)</Box>
          {policy ? <Json value={policy} /> : <Box color="text-body-secondary">None. Services like S3 or API Gateway get an entry here when you add them as triggers.</Box>}
          <Button onClick={() => act(() => aws('lambda', 'AddPermission', { FunctionName: fn.FunctionName, StatementId: `s3-invoke-${Date.now() % 10000}`, Action: 'lambda:InvokeFunction', Principal: 's3.amazonaws.com', SourceAccount: '000000000000' }).then(() => aws('lambda', 'GetPolicy', { FunctionName: fn.FunctionName }).then((r) => setPolicy(JSON.parse(r.Policy)))), 'S3 may now invoke this function.')}>Allow S3 to invoke</Button>
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2" description="A dedicated HTTPS endpoint, no API Gateway needed.">Function URL</Header>}>
        {url ? (
          <SpaceBetween direction="horizontal" size="s" alignItems="center"><Box>{url.FunctionUrl} · auth {url.AuthType}</Box><Button onClick={() => act(() => aws('lambda', 'DeleteFunctionUrlConfig', { FunctionName: fn.FunctionName }).then(() => setUrl(null)), 'Function URL deleted.')}>Delete</Button></SpaceBetween>
        ) : (
          <SpaceBetween direction="horizontal" size="s"><Button onClick={() => act(() => aws('lambda', 'CreateFunctionUrlConfig', { FunctionName: fn.FunctionName, AuthType: 'AWS_IAM' }).then((r) => setUrl(r)), 'Function URL created (IAM auth).')}>Create (AWS_IAM auth)</Button><Button onClick={() => act(() => aws('lambda', 'CreateFunctionUrlConfig', { FunctionName: fn.FunctionName, AuthType: 'NONE' }).then((r) => setUrl(r)), 'Public function URL created (no auth).')}>Create (NONE: public)</Button></SpaceBetween>
        )}
      </Container>
      <Container header={<Header variant="h2" description="Reserve a slice of the account's 1,000 concurrent executions (also caps the function).">Concurrency</Header>}>
        <SpaceBetween direction="horizontal" size="s" alignItems="center">
          <Box>{conc === null ? 'Unreserved (uses the account pool)' : `Reserved: ${conc}`}</Box>
          <Input value={concVal} onChange={({ detail }) => setConcVal(detail.value)} ariaLabel="Reserved concurrency" />
          <Button onClick={() => act(() => aws('lambda', 'PutFunctionConcurrency', { FunctionName: fn.FunctionName, ReservedConcurrentExecutions: Number(concVal) }).then((r) => setConc(r.ReservedConcurrentExecutions)), `Reserved concurrency set to ${concVal}. 0 = throttle everything.`)}>Reserve</Button>
          {conc !== null && <Button onClick={() => act(() => aws('lambda', 'DeleteFunctionConcurrency', { FunctionName: fn.FunctionName }).then(() => setConc(null)), 'Reservation removed.')}>Remove</Button>}
        </SpaceBetween>
      </Container>
      <SubTable
        title="Triggers (event source mappings)"
        description="Lambda polls these sources for you. The execution role needs permission to read them."
        items={maps}
        trackBy="UUID"
        columns={[{ id: 's', header: 'Source', cell: (m) => m.EventSourceArn.split(':').slice(-1)[0] }, { id: 'st', header: 'State', cell: (m) => <State value={m.State} /> }, { id: 'b', header: 'Batch size', cell: (m) => m.BatchSize }, { id: 'x', header: '', cell: (m) => <Button variant="inline-link" onClick={() => act(() => aws('lambda', 'DeleteEventSourceMapping', { UUID: m.UUID }).then(() => setMaps((x) => x.filter((y) => y.UUID !== m.UUID))), 'Trigger removed.')}>Delete</Button> }]}
        actions={<SpaceBetween direction="horizontal" size="xs"><Select selectedOption={src} onChange={({ detail }) => setSrc(detail.selectedOption)} options={sources} placeholder="SQS queue or DynamoDB stream" empty="Create an SQS queue or a DynamoDB table with a stream first" /><Button disabled={!src} onClick={() => act(() => aws('lambda', 'CreateEventSourceMapping', { FunctionName: fn.FunctionName, EventSourceArn: src.value, BatchSize: 10, ...(src.value.includes(':dynamodb:') ? { StartingPosition: 'LATEST' } : {}) }).then(() => aws('lambda', 'ListEventSourceMappings', { FunctionName: fn.FunctionName }).then((r) => setMaps(r.EventSourceMappings || []))), 'Trigger added.')}>Add trigger</Button></SpaceBetween>}
        empty="No triggers."
      />
    </SpaceBetween>
  )
}

function VersionsTab({ fn }) {
  const notify = useNotify()
  const [versions, setVersions] = useState([])
  const [aliases, setAliases] = useState([])
  const [alias, setAlias] = useState('live')
  const [ver, setVer] = useState(null)
  const load = async () => {
    setVersions((await aws('lambda', 'ListVersionsByFunction', { FunctionName: fn.FunctionName })).Versions || [])
    setAliases((await aws('lambda', 'ListAliases', { FunctionName: fn.FunctionName })).Aliases || [])
  }
  useEffect(() => { load().catch(() => {}) }, [fn.FunctionName])
  const act = async (f, msg) => { try { await f(); notify('success', msg); load() } catch (e) { notify('error', errText(e)) } }
  const published = versions.filter((v) => v.Version !== '$LATEST').map((v) => ({ value: v.Version, label: `Version ${v.Version}` }))
  return (
    <SpaceBetween size="l">
      <SubTable title="Versions" description="$LATEST is editable; published versions are frozen snapshots." items={versions} trackBy="Version" actions={<Button onClick={() => act(() => aws('lambda', 'PublishVersion', { FunctionName: fn.FunctionName, Description: `Published ${new Date().toISOString().slice(0, 16)}` }), 'New version published.')}>Publish new version</Button>} columns={[{ id: 'v', header: 'Version', cell: (v) => v.Version }, { id: 'd', header: 'Description', cell: (v) => v.Description || '-' }, { id: 'r', header: 'Runtime', cell: (v) => v.Runtime }, { id: 'm', header: 'Last modified', cell: (v) => fmtDate(v.LastModified) }]} />
      <SubTable title="Aliases" description="Stable names (like prod) that point at a version. Point callers at aliases, not versions." items={aliases} trackBy="Name" columns={[{ id: 'n', header: 'Name', cell: (a) => a.Name }, { id: 'v', header: 'Version', cell: (a) => a.FunctionVersion }, { id: 'w', header: 'Weighted routing', cell: (a) => Object.entries(a.RoutingConfig?.AdditionalVersionWeights || {}).map(([k, w]) => `${Math.round(w * 100)}% to v${k}`).join(', ') || '-' }]} actions={<SpaceBetween direction="horizontal" size="xs"><Input value={alias} onChange={({ detail }) => setAlias(detail.value)} ariaLabel="Alias name" /><Select selectedOption={ver} onChange={({ detail }) => setVer(detail.selectedOption)} options={published} placeholder="Version" empty="Publish a version first" /><Button disabled={!ver} onClick={() => act(() => aws('lambda', 'CreateAlias', { FunctionName: fn.FunctionName, Name: alias, FunctionVersion: ver.value }), `Alias ${alias} → version ${ver.value}.`)}>Create alias</Button></SpaceBetween>} empty="No aliases." />
    </SpaceBetween>
  )
}

function FunctionPage({ name }) {
  return (
    <DetailPage
      crumbs={base('Functions', '#/lambda').concat({ text: name, href: `#/lambda/fn/${enc(name)}` })}
      help={notes}
      load={async () => (await aws('lambda', 'GetFunction', { FunctionName: name })).Configuration}
      title={(f) => f.FunctionName}
      summary={(f) => [
        { label: 'Runtime', value: <>{rt(f.Runtime).label}{rt(f.Runtime).deprecated && <> <Badge color="red">Deprecated</Badge></>}</> },
        { label: 'State', value: <State value={f.State} /> },
        { label: 'Last update', value: <State value={f.LastUpdateStatus} /> },
        { label: 'Architecture', value: (f.Architectures || []).join(', ') },
        { label: 'Memory / timeout', value: `${f.MemorySize} MB / ${f.Timeout} s` },
        { label: 'Function ARN', value: f.FunctionArn }
      ]}
      remove={(f) => aws('lambda', 'DeleteFunction', { FunctionName: f.FunctionName })}
      nameOf={(f) => f.FunctionName}
      afterDelete="#/lambda"
      what="function"
      tabs={(f, reload) => [
        { id: 'code', label: 'Code', content: <CodeTab fn={f} reload={reload} /> },
        { id: 'test', label: 'Test', content: <TestTab fn={f} /> },
        { id: 'monitor', label: 'Monitor', content: <MonitorTab fn={f} /> },
        { id: 'config', label: 'Configuration', content: <ConfigTab fn={f} reload={reload} /> },
        { id: 'vpc', label: 'VPC', content: <VpcTab fn={f} reload={reload} /> },
        { id: 'versions', label: 'Aliases and versions', content: <VersionsTab fn={f} /> }
      ]}
    />
  )
}

// ================================================================ registry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
export default {
  id: 'lambda',
  section: 'Compute',
  group: 'Lambda',
  nav: [{ text: 'Functions', href: '#/lambda' }],
  home: { key: 'lambda', name: 'λ', color: '#ED7100', href: '#/lambda' },
  routes: [
    r(/^\/lambda$/, () => <Functions />, '#/lambda', 'table', 'Lambda functions'),
    r(/^\/lambda\/create$/, () => <CreateFunction />, '#/lambda', 'form', 'Create function'),
    r(/^\/lambda\/fn\/([^/]+)$/, (m) => <FunctionPage name={dec(m[1])} />, '#/lambda', 'default', (m) => `Lambda ${dec(m[1])}`)
  ],
  tasks: [
    { title: 'Run code without servers', sub: 'With AWS Lambda · 4 mins', href: '#/lambda/create', check: async () => ((await aws('lambda', 'ListFunctions')).Functions || []).length > 0 }
  ]
}
