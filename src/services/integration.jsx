// API Gateway (REST APIs, resources, methods, Lambda proxy / mock, test, deploy, stages, usage plans),
// EventBridge (buses, rules with patterns or schedules, targets with permissions, send events),
// Step Functions (state machines with role, start executions, history and output).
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
import { go, useNotify } from '../shell.jsx'
import { aws, fmtDate, State, ResourceTable, DetailPage, CreateForm, SubTable, Json, crumbs } from '../lib/kit.jsx'

const enc = encodeURIComponent
const dec = decodeURIComponent
const errText = (e) => `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`
const pretty = (s) => { try { return JSON.stringify(JSON.parse(s), null, 2) } catch { return s } }
const fnOptions = async () => ((await aws('lambda', 'ListFunctions')).Functions || []).map((f) => ({ value: f.FunctionArn, label: f.FunctionName }))

// ================================================================ API GATEWAY
const apiNotes = {
  title: 'Exam notes: API Gateway',
  body: (
    <div>
      <ul>
        <li><b>REST API</b>: full features (usage plans + API keys, request validation, caching, WAF, private endpoints). <b>HTTP API</b>: cheaper and faster, JWT authorizers. <b>WebSocket API</b>: two-way.</li>
        <li>Endpoint types: <b>Edge-optimized</b> (CloudFront in front), <b>Regional</b>, <b>Private</b> (only from a VPC through an interface endpoint).</li>
        <li><b>Lambda proxy</b> integration passes the whole request to Lambda; API Gateway needs permission to invoke the function.</li>
        <li>Changes go live only after you <b>deploy</b> to a <b>stage</b> (dev, prod). Stage variables + canary deployments.</li>
        <li>Throttling: 10,000 requests/second per Region by default; <b>usage plans</b> set per-client rate limits and quotas with API keys.</li>
        <li>Auth: IAM (SigV4), <b>Cognito user pools</b>, Lambda authorizers. Caching (0.5-237 GB) cuts backend load. Max integration timeout 29 s (raisable for Regional APIs).</li>
      </ul>
    </div>
  )
}

function Apis() {
  return (
    <ResourceTable
      title="APIs"
      description="REST APIs in API Gateway."
      help={apiNotes}
      load={async () => (await aws('apigateway', 'GetRestApis')).items || []}
      trackBy="id"
      nameOf={(a) => a.name}
      createHref="#/apigateway/create"
      createText="Create API"
      what="API"
      remove={(a) => aws('apigateway', 'DeleteRestApi', { restApiId: a.id })}
      columns={[
        { id: 'n', header: 'Name', cell: (a) => <Link href={`#/apigateway/api/${a.id}`}>{a.name}</Link> },
        { id: 'd', header: 'Description', cell: (a) => a.description || '-' },
        { id: 'i', header: 'ID', cell: (a) => a.id },
        { id: 't', header: 'Protocol', cell: () => 'REST' },
        { id: 'e', header: 'API endpoint type', cell: (a) => (a.endpointConfiguration?.types || []).join(', ') },
        { id: 'c', header: 'Created', cell: (a) => fmtDate(a.createdDate) }
      ]}
    />
  )
}

function CreateApi() {
  return (
    <CreateForm
      crumbs={crumbs(['API Gateway', '#/apigateway'], ['APIs', '#/apigateway'], ['Create', '#/apigateway/create'])}
      title="Create REST API"
      help={apiNotes}
      sections={[{ title: 'API details', fields: [
        { id: 'name', label: 'API name', required: true, placeholder: 'orders-api' },
        { id: 'desc', label: 'Description', placeholder: 'Practice API' },
        { id: 'type', label: 'API endpoint type', type: 'tiles', default: 'REGIONAL', options: [{ value: 'REGIONAL', label: 'Regional', description: 'Clients in the same Region, or add your own CloudFront.' }, { value: 'EDGE', label: 'Edge-optimized', description: 'Global clients through CloudFront edge locations.' }, { value: 'PRIVATE', label: 'Private', description: 'Only from VPCs through an interface endpoint.' }] }
      ] }]}
      submitText="Create API"
      onSubmit={async (v) => {
        const a = await aws('apigateway', 'CreateRestApi', { name: v.name, description: v.desc || undefined, endpointConfiguration: { types: [v.type] } })
        return `#/apigateway/api/${a.id}`
      }}
      cli={(v) => `aws apigateway create-rest-api --name ${v.name || 'NAME'} --endpoint-configuration types=${v.type}`}
    />
  )
}

function AddMethod({ api, resources, onDone }) {
  const notify = useNotify()
  const [path, setPath] = useState('orders')
  const [parent, setParent] = useState(null)
  const [res, setRes] = useState(null)
  const [verb, setVerb] = useState({ value: 'POST', label: 'POST' })
  const [kind, setKind] = useState({ value: 'lambda', label: 'Lambda proxy' })
  const [fn, setFn] = useState(null)
  const [fns, setFns] = useState([])
  const [mock, setMock] = useState('{"message": "hello from a mock"}')
  useEffect(() => { fnOptions().then(setFns) }, [])
  const resOpts = resources.map((r) => ({ value: r.id, label: r.path }))
  return (
    <ColumnLayout columns={2}>
      <Container header={<Header variant="h3" description="A path segment such as /orders. Use {id} for a path parameter.">Create resource</Header>}>
        <SpaceBetween size="s">
          <FormField label="Parent"><Select selectedOption={parent} onChange={({ detail }) => setParent(detail.selectedOption)} options={resOpts} placeholder="/" /></FormField>
          <FormField label="Resource name"><Input value={path} onChange={({ detail }) => setPath(detail.value)} /></FormField>
          <Button onClick={async () => { try { await aws('apigateway', 'CreateResource', { restApiId: api.id, parentId: (parent || resOpts.find((o) => o.label === '/')).value, pathPart: path }); notify('success', `Resource /${path} created.`); onDone() } catch (e) { notify('error', errText(e)) } }}>Create resource</Button>
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h3" description="Method + integration (the backend).">Create method</Header>}>
        <SpaceBetween size="s">
          <ColumnLayout columns={2}>
            <FormField label="Resource"><Select selectedOption={res} onChange={({ detail }) => setRes(detail.selectedOption)} options={resOpts} placeholder="Choose resource" /></FormField>
            <FormField label="Method type"><Select selectedOption={verb} onChange={({ detail }) => setVerb(detail.selectedOption)} options={['GET', 'POST', 'PUT', 'DELETE', 'ANY'].map((m) => ({ value: m, label: m }))} /></FormField>
          </ColumnLayout>
          <FormField label="Integration type"><Select selectedOption={kind} onChange={({ detail }) => setKind(detail.selectedOption)} options={[{ value: 'lambda', label: 'Lambda proxy', description: 'Pass the whole request to a function.' }, { value: 'mock', label: 'Mock', description: 'Return a fixed response (no backend).' }]} /></FormField>
          {kind.value === 'lambda' ? <FormField label="Lambda function"><Select selectedOption={fn} onChange={({ detail }) => setFn(detail.selectedOption)} options={fns} placeholder="Choose function" empty="Create a Lambda function first" /></FormField> : <FormField label="Mock response body"><Input value={mock} onChange={({ detail }) => setMock(detail.value)} /></FormField>}
          <Button variant="primary" disabled={!res || (kind.value === 'lambda' && !fn)} onClick={async () => {
            try {
              const b = { restApiId: api.id, resourceId: res.value, httpMethod: verb.value }
              await aws('apigateway', 'PutMethod', { ...b, authorizationType: 'NONE' })
              if (kind.value === 'lambda') {
                await aws('apigateway', 'PutIntegration', { ...b, type: 'AWS_PROXY', integrationHttpMethod: 'POST', uri: `arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/${fn.value}/invocations` })
                await aws('lambda', 'AddPermission', { FunctionName: fn.value, StatementId: `apigw-${api.id}-${Date.now() % 100000}`, Action: 'lambda:InvokeFunction', Principal: 'apigateway.amazonaws.com', SourceArn: `arn:aws:execute-api:us-east-1:000000000000:${api.id}/*/*` }).catch(() => {})
              } else {
                await aws('apigateway', 'PutIntegration', { ...b, type: 'MOCK', requestTemplates: { 'application/json': '{"statusCode": 200}' } })
                await aws('apigateway', 'PutMethodResponse', { ...b, statusCode: '200' })
                await aws('apigateway', 'PutIntegrationResponse', { ...b, statusCode: '200', responseTemplates: { 'application/json': mock } })
              }
              notify('success', `${verb.value} ${res.label} created${kind.value === 'lambda' ? ' (API Gateway may now invoke the function)' : ''}. Deploy to a stage to make it live.`)
              onDone()
            } catch (e) { notify('error', errText(e)) }
          }}>Create method</Button>
        </SpaceBetween>
      </Container>
    </ColumnLayout>
  )
}

function TestMethod({ api, methods }) {
  const notify = useNotify()
  const [m, setM] = useState(null)
  const [body, setBody] = useState('{"numbers": [40, 2]}')
  const [out, setOut] = useState(null)
  return (
    <Container header={<Header variant="h2" description="Calls the method directly, without deploying (TestInvokeMethod). With Lambda proxy, the function gets the request body as a STRING in event.body: parse it with json.loads / JSON.parse." actions={<Button variant="primary" disabled={!m} onClick={async () => { try { const [resourceId, httpMethod] = m.value.split('|'); setOut(await aws('apigateway', 'TestInvokeMethod', { restApiId: api.id, resourceId, httpMethod, body })) } catch (e) { notify('error', errText(e)) } }}>Test</Button>}>Test method</Header>}>
      <SpaceBetween size="s">
        <ColumnLayout columns={2}>
          <Select selectedOption={m} onChange={({ detail }) => setM(detail.selectedOption)} options={methods} placeholder="Choose method" empty="Create a method first" />
          <div className="policy-json"><Textarea value={body} onChange={({ detail }) => setBody(detail.value)} rows={2} /></div>
        </ColumnLayout>
        {out && <SpaceBetween size="xs"><StatusIndicator type={out.status < 400 ? 'success' : 'error'}>Status {out.status} · {out.latency} ms</StatusIndicator><Json value={pretty(out.body || '')} /></SpaceBetween>}
      </SpaceBetween>
    </Container>
  )
}

function ApiPage({ id }) {
  const notify = useNotify()
  const [stage, setStage] = useState('prod')
  return (
    <DetailPage
      crumbs={crumbs(['API Gateway', '#/apigateway'], ['APIs', '#/apigateway'], [id, `#/apigateway/api/${id}`])}
      help={apiNotes}
      load={async () => {
        const a = await aws('apigateway', 'GetRestApi', { restApiId: id })
        const resources = (await aws('apigateway', 'GetResources', { restApiId: id, embed: ['methods'] })).items || []
        const stages = (await aws('apigateway', 'GetStages', { restApiId: id })).item || []
        return { ...a, resources: resources.sort((x, y) => x.path.localeCompare(y.path)), stages }
      }}
      title={(a) => a.name}
      description={(a) => `${(a.endpointConfiguration?.types || []).join(', ')} REST API · ${a.id}`}
      actions={(a, reload) => <SpaceBetween direction="horizontal" size="xs"><Input value={stage} onChange={({ detail }) => setStage(detail.value)} ariaLabel="Stage" /><Button variant="primary" onClick={async () => { try { await aws('apigateway', 'CreateDeployment', { restApiId: id, stageName: stage, description: `Deployed ${new Date().toISOString().slice(0, 16)}` }); notify('success', `Deployed to stage ${stage}.`); reload() } catch (e) { notify('error', errText(e)) } }}>Deploy API</Button></SpaceBetween>}
      remove={() => aws('apigateway', 'DeleteRestApi', { restApiId: id })}
      nameOf={(a) => a.name}
      afterDelete="#/apigateway"
      what="API"
      tabs={(a, reload) => {
        const methods = a.resources.flatMap((r) => Object.keys(r.resourceMethods || {}).map((m) => ({ value: `${r.id}|${m}`, label: `${m} ${r.path}`, path: r.path, m, integ: r.resourceMethods[m]?.methodIntegration })))
        return [
          {
            id: 'resources',
            label: 'Resources',
            content: (
              <SpaceBetween size="l">
                <SubTable title="Resources and methods" items={a.resources.map((r) => ({ ...r, ms: Object.keys(r.resourceMethods || {}) }))} trackBy="id" columns={[{ id: 'p', header: 'Path', cell: (r) => r.path }, { id: 'm', header: 'Methods', cell: (r) => r.ms.map((m) => <Badge key={m} color="blue">{m}</Badge>) }, { id: 'i', header: 'Integration', cell: (r) => r.ms.map((m) => { const it = r.resourceMethods[m]?.methodIntegration; return it ? `${m}: ${it.type}${it.uri?.includes(':function:') ? ` → ${it.uri.split(':function:')[1].split('/')[0]}` : ''}` : `${m}: none` }).join(' · ') || '-' }]} />
                <AddMethod api={a} resources={a.resources} onDone={reload} />
                <TestMethod api={a} methods={methods} />
              </SpaceBetween>
            )
          },
          {
            id: 'stages',
            label: 'Stages',
            content: <SubTable title="Stages" description="Each stage is a snapshot (deployment) with its own invoke URL." items={a.stages} trackBy="stageName" columns={[{ id: 's', header: 'Stage', cell: (s) => s.stageName }, { id: 'u', header: 'Invoke URL', cell: (s) => <SpaceBetween size="xxs"><code>https://{id}.execute-api.us-east-1.amazonaws.com/{s.stageName}</code><Box fontSize="body-s" color="text-body-secondary">Emulator: https://{id}.execute-api.localhost.localstack.cloud:9297/{s.stageName} (private certificate)</Box></SpaceBetween> }, { id: 'd', header: 'Deployment', cell: (s) => s.deploymentId }, { id: 'c', header: 'Last updated', cell: (s) => fmtDate(s.lastUpdatedDate) }]} empty="Not deployed yet: no stage, so nothing is live." />
          }
        ]
      }}
    />
  )
}

// ================================================================ EVENTBRIDGE
const ebNotes = {
  title: 'Exam notes: EventBridge',
  body: (
    <div>
      <ul>
        <li>Serverless event bus: AWS services, your apps and SaaS partners send events; <b>rules</b> match them by pattern and send them to <b>targets</b> (Lambda, SQS, SNS, Step Functions, Kinesis, another bus…).</li>
        <li>Patterns match fields: source, detail-type, and content filters (prefix, numeric ranges, exists).</li>
        <li><b>Schedules</b>: cron or rate expressions (EventBridge Scheduler is the newer, richer option).</li>
        <li>Targets need permission: an SQS queue policy or a Lambda resource policy for events.amazonaws.com.</li>
        <li><b>Archive and replay</b> events; schema registry; cross-account buses; max event size 1 MB (2026).</li>
        <li>Pipes: point-to-point source → filter → enrich → target without code.</li>
      </ul>
    </div>
  )
}

function Rules() {
  return (
    <ResourceTable
      title="Rules"
      description="Match events on the default bus and send them to targets."
      help={ebNotes}
      load={async () => (await aws('events', 'ListRules')).Rules || []}
      trackBy="Name"
      nameOf={(r) => r.Name}
      createHref="#/eventbridge/create"
      createText="Create rule"
      what="rule"
      remove={async (r) => {
        const t = (await aws('events', 'ListTargetsByRule', { Rule: r.Name })).Targets || []
        if (t.length) await aws('events', 'RemoveTargets', { Rule: r.Name, Ids: t.map((x) => x.Id) })
        await aws('events', 'DeleteRule', { Name: r.Name })
      }}
      columns={[
        { id: 'n', header: 'Name', cell: (r) => <Link href={`#/eventbridge/rule/${enc(r.Name)}`}>{r.Name}</Link> },
        { id: 's', header: 'Status', cell: (r) => <State value={r.State === 'ENABLED' ? 'enabled' : 'disabled'} /> },
        { id: 't', header: 'Type', cell: (r) => (r.ScheduleExpression ? 'Scheduled' : 'Standard') },
        { id: 'p', header: 'Event pattern / schedule', cell: (r) => r.ScheduleExpression || (r.EventPattern || '').slice(0, 80) },
        { id: 'b', header: 'Event bus', cell: (r) => r.EventBusName || 'default' }
      ]}
    />
  )
}

async function allowTarget(arn, ruleArn) {
  if (arn.includes(':sqs:')) {
    const name = arn.split(':').pop()
    const url = ((await aws('sqs', 'ListQueues', { QueueNamePrefix: name })).QueueUrls || []).find((u) => u.endsWith(`/${name}`))
    const a = (await aws('sqs', 'GetQueueAttributes', { QueueUrl: url, AttributeNames: ['Policy'] })).Attributes || {}
    const doc = a.Policy ? JSON.parse(a.Policy) : { Version: '2012-10-17', Statement: [] }
    doc.Statement.push({ Sid: `AllowEvents-${ruleArn.split('/').pop()}`.slice(0, 100), Effect: 'Allow', Principal: { Service: 'events.amazonaws.com' }, Action: 'sqs:SendMessage', Resource: arn, Condition: { ArnEquals: { 'aws:SourceArn': ruleArn } } })
    await aws('sqs', 'SetQueueAttributes', { QueueUrl: url, Attributes: { Policy: JSON.stringify(doc) } })
  }
  if (arn.includes(':lambda:')) await aws('lambda', 'AddPermission', { FunctionName: arn, StatementId: `events-${Date.now() % 100000}`, Action: 'lambda:InvokeFunction', Principal: 'events.amazonaws.com', SourceArn: ruleArn }).catch(() => {})
}

const targetOptions = async () => {
  const q = await aws('sqs', 'ListQueues').catch(() => ({}))
  const queues = (q.QueueUrls || []).map((u) => ({ value: `arn:aws:sqs:us-east-1:000000000000:${u.split('/').pop()}`, label: `SQS queue: ${u.split('/').pop()}` }))
  const fns = (await fnOptions().catch(() => [])).map((f) => ({ ...f, label: `Lambda function: ${f.label}` }))
  const topics = (((await aws('sns', 'ListTopics').catch(() => ({}))).Topics) || []).map((t) => ({ value: t.TopicArn, label: `SNS topic: ${t.TopicArn.split(':').pop()}` }))
  return [...queues, ...fns, ...topics]
}

function CreateRule() {
  return (
    <CreateForm
      crumbs={crumbs(['EventBridge', '#/eventbridge'], ['Rules', '#/eventbridge'], ['Create rule', '#/eventbridge/create'])}
      title="Create rule"
      help={ebNotes}
      sections={[
        { title: 'Rule detail', fields: [
          { id: 'name', label: 'Name', required: true, placeholder: 'big-orders' },
          { id: 'type', label: 'Rule type', type: 'tiles', default: 'pattern', options: [{ value: 'pattern', label: 'Rule with an event pattern', description: 'React to events.' }, { value: 'schedule', label: 'Schedule', description: 'Run on a cron or rate.' }] }
        ] },
        { title: 'Event pattern', fields: [
          { id: 'source', label: 'Event source', default: 'app.orders', showIf: (v) => v.type === 'pattern', description: 'For AWS services use for example aws.ec2.' },
          { id: 'dtype', label: 'Detail type', default: 'OrderPlaced', showIf: (v) => v.type === 'pattern' },
          { id: 'detail', label: 'Detail filter (optional JSON)', type: 'code', rows: 3, default: '{"total": [{"numeric": [">", 100]}]}', showIf: (v) => v.type === 'pattern', validate: (t) => { if (!t) return ''; try { JSON.parse(t); return '' } catch (e) { return e.message } } },
          { id: 'sched', label: 'Schedule expression', default: 'rate(5 minutes)', showIf: (v) => v.type === 'schedule', description: 'rate(1 hour) or cron(0 2 * * ? *)' }
        ] },
        { title: 'Target', fields: [
          { id: 'target', label: 'Target', type: 'select', required: true, loadOptions: targetOptions, description: 'The needed permission (queue policy or function permission) is added for you.', empty: 'Create a queue, function or topic first' }
        ] }
      ]}
      submitText="Create rule"
      onSubmit={async (v) => {
        const input = { Name: v.name, State: 'ENABLED' }
        if (v.type === 'pattern') input.EventPattern = JSON.stringify({ source: [v.source], 'detail-type': [v.dtype], ...(v.detail ? { detail: JSON.parse(v.detail) } : {}) })
        else input.ScheduleExpression = v.sched
        const { RuleArn } = await aws('events', 'PutRule', input)
        await allowTarget(v.target, RuleArn)
        await aws('events', 'PutTargets', { Rule: v.name, Targets: [{ Id: 't1', Arn: v.target }] })
        return `#/eventbridge/rule/${enc(v.name)}`
      }}
    />
  )
}

function SendEvents() {
  const notify = useNotify()
  const [source, setSource] = useState('app.orders')
  const [dtype, setDtype] = useState('OrderPlaced')
  const [detail, setDetail] = useState('{"orderId": 7, "total": 250}')
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="PutEvents onto the default event bus.">Send events</Header>
      <Container header={<Header variant="h2" actions={<Button variant="primary" onClick={async () => { try { JSON.parse(detail); const r = await aws('events', 'PutEvents', { Entries: [{ Source: source, DetailType: dtype, Detail: detail }] }); notify(r.FailedEntryCount ? 'error' : 'success', r.FailedEntryCount ? 'Event rejected.' : `Event sent (${r.Entries?.[0]?.EventId}). Matching rules deliver it to their targets.`) } catch (e) { notify('error', errText(e)) } }}>Send</Button>}>Event entry</Header>}>
        <SpaceBetween size="s">
          <ColumnLayout columns={2}>
            <FormField label="Event source"><Input value={source} onChange={({ detail: d }) => setSource(d.value)} /></FormField>
            <FormField label="Detail type"><Input value={dtype} onChange={({ detail: d }) => setDtype(d.value)} /></FormField>
          </ColumnLayout>
          <FormField label="Event detail (JSON)"><div className="policy-json"><Textarea value={detail} onChange={({ detail: d }) => setDetail(d.value)} rows={4} /></div></FormField>
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  )
}

function RulePage({ name }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={crumbs(['EventBridge', '#/eventbridge'], ['Rules', '#/eventbridge'], [name, `#/eventbridge/rule/${enc(name)}`])}
      help={ebNotes}
      load={async () => ({ ...(await aws('events', 'DescribeRule', { Name: name })), targets: (await aws('events', 'ListTargetsByRule', { Rule: name })).Targets || [] })}
      title={(r) => r.Name}
      actions={(r, reload) => <Button onClick={async () => { try { await aws('events', r.State === 'ENABLED' ? 'DisableRule' : 'EnableRule', { Name: name }); reload() } catch (e) { notify('error', errText(e)) } }}>{r.State === 'ENABLED' ? 'Disable' : 'Enable'}</Button>}
      summary={(r) => [{ label: 'Status', value: <State value={r.State === 'ENABLED' ? 'enabled' : 'disabled'} /> }, { label: 'Event bus', value: r.EventBusName }, { label: 'ARN', value: r.Arn }, { label: 'Schedule', value: r.ScheduleExpression || '-' }]}
      remove={async () => { const t = (await aws('events', 'ListTargetsByRule', { Rule: name })).Targets || []; if (t.length) await aws('events', 'RemoveTargets', { Rule: name, Ids: t.map((x) => x.Id) }); await aws('events', 'DeleteRule', { Name: name }) }}
      nameOf={(r) => r.Name}
      afterDelete="#/eventbridge"
      what="rule"
      tabs={(r) => [
        { id: 'pattern', label: 'Event pattern', content: <Container><Json value={r.EventPattern ? JSON.parse(r.EventPattern) : r.ScheduleExpression} /></Container> },
        { id: 'targets', label: 'Targets', content: <SubTable title="Targets" items={r.targets} trackBy="Id" columns={[{ id: 'i', header: 'ID', cell: (t) => t.Id }, { id: 'a', header: 'Target', cell: (t) => t.Arn }]} empty="No targets: matched events go nowhere." /> }
      ]}
    />
  )
}

// ================================================================ STEP FUNCTIONS
const sfnNotes = {
  title: 'Exam notes: Step Functions',
  body: (
    <div>
      <ul>
        <li>Orchestrate steps as a state machine in Amazon States Language (JSON): Task, Choice, Parallel, Map, Wait, Pass, Succeed, Fail.</li>
        <li><b>Standard</b> workflows: up to 1 year, exactly-once, full history. <b>Express</b>: up to 5 minutes, very high volume, cheaper, at-least-once.</li>
        <li>Built-in Retry and Catch per state: error handling without code. Human approval with task tokens (waitForTaskToken).</li>
        <li>200+ direct service integrations (DynamoDB, SQS, ECS, Glue…) without Lambda glue code.</li>
        <li>The state machine's IAM role must allow every service it calls (for example lambda:InvokeFunction).</li>
      </ul>
    </div>
  )
}

const TEMPLATES = {
  hello: { StartAt: 'Greet', States: { Greet: { Type: 'Pass', Result: { message: 'Hello from Step Functions' }, Next: 'Wait' }, Wait: { Type: 'Wait', Seconds: 1, Next: 'Done' }, Done: { Type: 'Succeed' } } },
  lambda: (fn) => ({ StartAt: 'Invoke', States: { Invoke: { Type: 'Task', Resource: 'arn:aws:states:::lambda:invoke', Parameters: { FunctionName: fn, 'Payload.$': '$' }, ResultSelector: { 'body.$': '$.Payload.body' }, Retry: [{ ErrorEquals: ['States.TaskFailed'], IntervalSeconds: 1, MaxAttempts: 2 }], Next: 'Check' }, Check: { Type: 'Choice', Choices: [{ Variable: '$.body', StringMatches: '*42*', Next: 'Answer' }], Default: 'Other' }, Answer: { Type: 'Pass', Result: 'The answer is 42', End: true }, Other: { Type: 'Pass', Result: 'Not 42', End: true } } })
}

function Machines() {
  return (
    <ResourceTable
      title="State machines"
      description="Workflows that coordinate services."
      help={sfnNotes}
      load={async () => (await aws('sfn', 'ListStateMachines')).stateMachines || []}
      trackBy="stateMachineArn"
      nameOf={(m) => m.name}
      createHref="#/stepfunctions/create"
      createText="Create state machine"
      what="state machine"
      remove={(m) => aws('sfn', 'DeleteStateMachine', { stateMachineArn: m.stateMachineArn })}
      columns={[
        { id: 'n', header: 'Name', cell: (m) => <Link href={`#/stepfunctions/sm/${enc(m.stateMachineArn)}`}>{m.name}</Link> },
        { id: 't', header: 'Type', cell: (m) => m.type },
        { id: 'c', header: 'Creation date', cell: (m) => fmtDate(m.creationDate) }
      ]}
    />
  )
}

function CreateMachine() {
  return (
    <CreateForm
      crumbs={crumbs(['Step Functions', '#/stepfunctions'], ['State machines', '#/stepfunctions'], ['Create', '#/stepfunctions/create'])}
      title="Create state machine"
      help={sfnNotes}
      sections={[
        { title: 'Choose a template', fields: [
          { id: 'tpl', label: 'Template', type: 'tiles', default: 'hello', options: [{ value: 'hello', label: 'Hello world', description: 'Pass → Wait → Succeed.' }, { value: 'lambda', label: 'Invoke Lambda', description: 'Task with retry, then a Choice on the result.' }] },
          { id: 'fn', label: 'Lambda function', type: 'select', required: true, showIf: (v) => v.tpl === 'lambda', loadOptions: async () => ((await aws('lambda', 'ListFunctions')).Functions || []).map((f) => ({ value: f.FunctionName, label: f.FunctionName })) }
        ] },
        { title: 'Settings', fields: [
          { id: 'name', label: 'State machine name', required: true, placeholder: 'order-workflow' },
          { id: 'type', label: 'Type', type: 'radio', default: 'STANDARD', options: [{ value: 'STANDARD', label: 'Standard', description: 'Long-running, exactly-once, full history.' }, { value: 'EXPRESS', label: 'Express', description: 'Short, high-volume, cheaper.' }] },
          { id: 'role', label: 'Execution role', type: 'radio', default: 'new', options: [{ value: 'new', label: 'Create a new role', description: 'Trusts states.amazonaws.com and may invoke Lambda.' }, { value: 'none', label: 'Create a role WITHOUT Lambda permission', description: 'See the real AccessDenied in the execution history.' }] }
        ] }
      ]}
      submitText="Create state machine"
      onSubmit={async (v) => {
        const roleName = `${v.name}-sfn-role`.slice(0, 64)
        let roleArn
        try {
          roleArn = (await aws('iam', 'CreateRole', { RoleName: roleName, AssumeRolePolicyDocument: JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'states.amazonaws.com' }, Action: 'sts:AssumeRole' }] }) })).Role.Arn
        } catch (e) {
          if (!/EntityAlreadyExists|already exists/i.test(errText(e))) throw e
          roleArn = (await aws('iam', 'GetRole', { RoleName: roleName })).Role.Arn
        }
        if (v.role === 'new') await aws('iam', 'PutRolePolicy', { RoleName: roleName, PolicyName: 'invoke-lambda', PolicyDocument: JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: 'lambda:InvokeFunction', Resource: '*' }] }) })
        const def = v.tpl === 'lambda' ? TEMPLATES.lambda(v.fn) : TEMPLATES.hello
        const r = await aws('sfn', 'CreateStateMachine', { name: v.name, type: v.type, roleArn, definition: JSON.stringify(def) })
        return `#/stepfunctions/sm/${enc(r.stateMachineArn)}`
      }}
    />
  )
}

function Execution({ arn }) {
  const [d, setD] = useState(null)
  useEffect(() => {
    let live = true
    ;(async () => {
      for (let i = 0; i < 10 && live; i++) {
        const ex = await aws('sfn', 'DescribeExecution', { executionArn: arn })
        const hist = (await aws('sfn', 'GetExecutionHistory', { executionArn: arn })).events || []
        if (live) setD({ ex, hist })
        if (ex.status !== 'RUNNING') break
        await new Promise((r) => setTimeout(r, 1000))
      }
    })()
    return () => { live = false }
  }, [arn])
  if (!d) return <Box>Loading execution…</Box>
  const failed = d.hist.find((e) => e.taskFailedEventDetails || e.executionFailedEventDetails)
  return (
    <SpaceBetween size="m">
      <StatusIndicator type={d.ex.status === 'SUCCEEDED' ? 'success' : d.ex.status === 'RUNNING' ? 'in-progress' : 'error'}>Execution {d.ex.status}</StatusIndicator>
      {d.ex.output && <div><Box variant="awsui-key-label">Output</Box><Json value={pretty(d.ex.output)} /></div>}
      {failed && <Alert type="error" header={(failed.taskFailedEventDetails || failed.executionFailedEventDetails).error}>{(failed.taskFailedEventDetails || failed.executionFailedEventDetails).cause}</Alert>}
      <SubTable title="Event history" items={d.hist} trackBy="id" columns={[{ id: 'i', header: 'ID', cell: (e) => e.id }, { id: 't', header: 'Type', cell: (e) => e.type }, { id: 's', header: 'Step', cell: (e) => e.stateEnteredEventDetails?.name || e.stateExitedEventDetails?.name || '-' }, { id: 'ts', header: 'Timestamp', cell: (e) => fmtDate(e.timestamp) }]} />
    </SpaceBetween>
  )
}

function MachinePage({ arn }) {
  const notify = useNotify()
  const [input, setInput] = useState('{"numbers": [40, 2]}')
  const [exec, setExec] = useState(null)
  return (
    <DetailPage
      crumbs={crumbs(['Step Functions', '#/stepfunctions'], ['State machines', '#/stepfunctions'], [arn.split(':').pop(), `#/stepfunctions/sm/${enc(arn)}`])}
      help={sfnNotes}
      load={async () => ({ ...(await aws('sfn', 'DescribeStateMachine', { stateMachineArn: arn })), execs: (await aws('sfn', 'ListExecutions', { stateMachineArn: arn })).executions || [] })}
      title={(m) => m.name}
      summary={(m) => [{ label: 'Type', value: m.type }, { label: 'Status', value: <State value={m.status} /> }, { label: 'IAM role', value: m.roleArn?.split('/').pop() }, { label: 'ARN', value: m.stateMachineArn }]}
      remove={() => aws('sfn', 'DeleteStateMachine', { stateMachineArn: arn })}
      nameOf={(m) => m.name}
      afterDelete="#/stepfunctions"
      what="state machine"
      tabs={(m, reload) => [
        {
          id: 'run',
          label: 'Executions',
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2" actions={<Button variant="primary" onClick={async () => { try { JSON.parse(input); const r = await aws('sfn', 'StartExecution', { stateMachineArn: arn, input }); setExec(r.executionArn); reload() } catch (e) { notify('error', errText(e)) } }}>Start execution</Button>}>Start execution</Header>}>
                <div className="policy-json"><Textarea value={input} onChange={({ detail }) => setInput(detail.value)} rows={3} /></div>
              </Container>
              {exec && <Container header={<Header variant="h2">{exec.split(':').pop()}</Header>}><Execution key={exec} arn={exec} /></Container>}
              <SubTable title="Executions" items={m.execs} trackBy="executionArn" columns={[{ id: 'n', header: 'Name', cell: (e) => <Link onFollow={() => setExec(e.executionArn)}>{e.name}</Link> }, { id: 's', header: 'Status', cell: (e) => <State value={e.status} /> }, { id: 'st', header: 'Started', cell: (e) => fmtDate(e.startDate) }]} empty="No executions yet." />
            </SpaceBetween>
          )
        },
        { id: 'def', label: 'Definition', content: <SpaceBetween size="l"><SubTable title="States" items={Object.entries(JSON.parse(m.definition).States || {}).map(([k, s]) => ({ k, ...s }))} trackBy="k" columns={[{ id: 'n', header: 'State', cell: (s) => `${s.k}${JSON.parse(m.definition).StartAt === s.k ? ' (start)' : ''}` }, { id: 't', header: 'Type', cell: (s) => s.Type }, { id: 'nx', header: 'Next', cell: (s) => s.Next || (s.End ? 'End' : s.Choices ? s.Choices.map((c) => c.Next).concat(s.Default || []).join(' / ') : '-') }]} /><Container header={<Header variant="h3">Amazon States Language</Header>}><Json value={JSON.parse(m.definition)} /></Container></SpaceBetween> }
      ]}
    />
  )
}

// ================================================================ registry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
const apigateway = {
  id: 'apigateway', section: 'Application integration', group: 'API Gateway',
  nav: [{ text: 'APIs', href: '#/apigateway' }],
  home: { key: 'apigateway', name: 'API', color: '#E7157B', href: '#/apigateway' },
  routes: [
    r(/^\/apigateway$/, () => <Apis />, '#/apigateway', 'table', 'API Gateway'),
    r(/^\/apigateway\/create$/, () => <CreateApi />, '#/apigateway', 'form', 'Create API'),
    r(/^\/apigateway\/api\/(\w+)$/, (m) => <ApiPage id={m[1]} />, '#/apigateway', 'default', (m) => `API ${m[1]}`)
  ],
  tasks: [{ title: 'Put an HTTPS API in front of Lambda', sub: 'With API Gateway · 5 mins', href: '#/apigateway/create', check: async () => ((await aws('apigateway', 'GetRestApis')).items || []).length > 0 }]
}
const eventbridge = {
  id: 'eventbridge', section: 'Application integration', group: 'EventBridge',
  nav: [{ text: 'Rules', href: '#/eventbridge' }, { text: 'Send events', href: '#/eventbridge/send' }],
  home: { key: 'eventbridge', name: 'EB', color: '#E7157B', href: '#/eventbridge' },
  routes: [
    r(/^\/eventbridge$/, () => <Rules />, '#/eventbridge', 'table', 'EventBridge rules'),
    r(/^\/eventbridge\/create$/, () => <CreateRule />, '#/eventbridge', 'form', 'Create rule'),
    r(/^\/eventbridge\/send$/, () => <SendEvents />, '#/eventbridge/send', 'default', 'Send events'),
    r(/^\/eventbridge\/rule\/([^/]+)$/, (m) => <RulePage name={dec(m[1])} />, '#/eventbridge', 'default', (m) => `Rule ${dec(m[1])}`)
  ],
  tasks: [{ title: 'Route events by content', sub: 'With EventBridge rules · 4 mins', href: '#/eventbridge/create', check: async () => ((await aws('events', 'ListRules')).Rules || []).length > 0 }]
}
const stepfunctions = {
  id: 'stepfunctions', section: 'Application integration', group: 'Step Functions',
  nav: [{ text: 'State machines', href: '#/stepfunctions' }],
  home: { key: 'stepfunctions', name: 'SFN', color: '#E7157B', href: '#/stepfunctions' },
  routes: [
    r(/^\/stepfunctions$/, () => <Machines />, '#/stepfunctions', 'table', 'Step Functions'),
    r(/^\/stepfunctions\/create$/, () => <CreateMachine />, '#/stepfunctions', 'form', 'Create state machine'),
    r(/^\/stepfunctions\/sm\/(.+)$/, (m) => <MachinePage arn={dec(m[1])} />, '#/stepfunctions', 'default', (m) => `State machine ${dec(m[1]).split(':').pop()}`)
  ],
  tasks: [{ title: 'Orchestrate steps with retries', sub: 'With Step Functions · 4 mins', href: '#/stepfunctions/create', check: async () => ((await aws('sfn', 'ListStateMachines')).stateMachines || []).length > 0 }]
}
export default [apigateway, eventbridge, stepfunctions]
