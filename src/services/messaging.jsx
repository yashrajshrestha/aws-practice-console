// Amazon SQS and Amazon SNS: queues (standard, FIFO, DLQ, send/poll, policies) and topics
// (subscriptions incl. SQS with auto access policy and Lambda with invoke permission, filter policies, publish).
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
import Checkbox from '@cloudscape-design/components/checkbox'
import Table from '@cloudscape-design/components/table'
import Badge from '@cloudscape-design/components/badge'
import Modal from '@cloudscape-design/components/modal'
import { useNotify } from '../shell.jsx'
import { aws, fmtDate, State, ResourceTable, DetailPage, CreateForm, SubTable, Json, crumbs } from '../lib/kit.jsx'

const enc = encodeURIComponent
const dec = decodeURIComponent
const errText = (e) => `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`
const qName = (url) => url.split('/').pop()
const qArnOf = (url) => `arn:aws:sqs:us-east-1:000000000000:${qName(url)}`
const pretty = (s) => { try { return JSON.stringify(JSON.parse(s), null, 2) } catch { return s } }

const sqsNotes = {
  title: 'Exam notes: SQS',
  body: (
    <div>
      <ul>
        <li>Decouples producers and consumers; consumers <b>poll</b>. Messages kept 4 days by default (1 minute to 14 days). Max size 1 MiB (raised from 256 KiB in 2026); bigger payloads go to S3 (extended client).</li>
        <li><b>Standard</b>: nearly unlimited throughput, at-least-once, best-effort order. <b>FIFO</b>: exactly-once and ordered per message group; 300 msg/s (3,000 with batching, far more with high throughput mode). Name ends in .fifo.</li>
        <li><b>Visibility timeout</b> (default 30 s): hides a received message while it's processed. Too short = duplicates.</li>
        <li><b>Long polling</b> (ReceiveMessageWaitTimeSeconds up to 20): fewer empty responses, lower cost.</li>
        <li><b>Dead-letter queue</b>: after maxReceiveCount failed receives, the message moves aside. Redrive sends it back later.</li>
        <li>Scale consumers (EC2 Auto Scaling) on ApproximateNumberOfMessagesVisible / backlog per instance.</li>
        <li>Delay queues (0-15 min). SSE-SQS or SSE-KMS encryption. Access policy = who may send/receive (needed for SNS fan-out).</li>
      </ul>
    </div>
  )
}
const snsNotes = {
  title: 'Exam notes: SNS',
  body: (
    <div>
      <ul>
        <li>Pub/sub: <b>push</b> a message to many subscribers: SQS, Lambda, HTTP(S), email, SMS, mobile push, Firehose.</li>
        <li><b>Fan-out</b>: SNS topic → several SQS queues, each processed independently. The queues need an access policy allowing sns.amazonaws.com.</li>
        <li><b>Filter policies</b> on subscriptions: each subscriber gets only matching messages (on message attributes or body).</li>
        <li>FIFO topics deliver to FIFO (and standard) SQS queues with ordering and deduplication.</li>
        <li>Email/HTTP subscriptions must be <b>confirmed</b>. Failed deliveries can go to a subscription DLQ.</li>
        <li>SNS vs EventBridge: EventBridge for rich routing rules, schemas, SaaS sources and archives/replay.</li>
      </ul>
    </div>
  )
}

// ================================================================ SQS
const queueAttrs = async (url) => (await aws('sqs', 'GetQueueAttributes', { QueueUrl: url, AttributeNames: ['All'] })).Attributes || {}

function Queues() {
  return (
    <ResourceTable
      title="Queues"
      description="Message queues that decouple parts of an application."
      help={sqsNotes}
      load={async () => {
        const urls = (await aws('sqs', 'ListQueues')).QueueUrls || []
        return Promise.all(urls.map(async (u) => ({ url: u, name: qName(u), ...(await queueAttrs(u)) })))
      }}
      trackBy="url"
      nameOf={(q) => q.name}
      createHref="#/sqs/create"
      createText="Create queue"
      what="queue"
      remove={(q) => aws('sqs', 'DeleteQueue', { QueueUrl: q.url })}
      deleteWarning="All messages are lost. Queues using it as a dead-letter queue lose their DLQ."
      actions={(sel) => [{ id: 'purge', text: 'Purge', disabled: sel.length !== 1, done: 'Purge started: all messages are deleted (allowed once every 60 seconds).', run: async ([q]) => aws('sqs', 'PurgeQueue', { QueueUrl: q.url }) }]}
      columns={[
        { id: 'n', header: 'Name', cell: (q) => <Link href={`#/sqs/q/${enc(q.url)}`}>{q.name}</Link> },
        { id: 't', header: 'Type', cell: (q) => (q.FifoQueue === 'true' ? 'FIFO' : 'Standard') },
        { id: 'c', header: 'Created', cell: (q) => fmtDate(Number(q.CreatedTimestamp) * 1000) },
        { id: 'a', header: 'Messages available', cell: (q) => q.ApproximateNumberOfMessages },
        { id: 'f', header: 'Messages in flight', cell: (q) => q.ApproximateNumberOfMessagesNotVisible },
        { id: 'e', header: 'Encryption', cell: (q) => (q.KmsMasterKeyId ? 'SSE-KMS' : q.SqsManagedSseEnabled === 'true' ? 'SSE-SQS' : 'Disabled') },
        { id: 'd', header: 'Dead-letter queue', cell: (q) => (q.RedrivePolicy ? qName(JSON.parse(q.RedrivePolicy).deadLetterTargetArn.replace(/:/g, '/')) : '-') }
      ]}
    />
  )
}

function CreateQueue() {
  return (
    <CreateForm
      crumbs={crumbs(['Amazon SQS', '#/sqs'], ['Queues', '#/sqs'], ['Create queue', '#/sqs/create'])}
      title="Create queue"
      help={sqsNotes}
      sections={[
        { title: 'Details', fields: [
          { id: 'type', label: 'Type', type: 'tiles', default: 'standard', options: [{ value: 'standard', label: 'Standard', description: 'At-least-once delivery, best-effort ordering, nearly unlimited throughput.' }, { value: 'fifo', label: 'FIFO', description: 'First-in-first-out, exactly-once processing.' }] },
          { id: 'name', label: 'Name', required: true, placeholder: 'orders', validate: (n, v) => (v.type === 'fifo' && !n.endsWith('.fifo') ? 'A FIFO queue name must end with .fifo' : v.type === 'standard' && n.endsWith('.fifo') ? 'Only FIFO queues end with .fifo' : /^[\w-]{1,80}(\.fifo)?$/.test(n) ? '' : 'Up to 80 letters, numbers, hyphens and underscores.') }
        ] },
        { title: 'Configuration', fields: [
          { id: 'vis', label: 'Visibility timeout (seconds)', type: 'number', default: 30, description: 'Set it longer than your processing time.' },
          { id: 'ret', label: 'Message retention period (days)', type: 'number', default: 4, validate: (n) => (n < 1 / 1440 || n > 14 ? '1 minute to 14 days.' : '') },
          { id: 'delay', label: 'Delivery delay (seconds)', type: 'number', default: 0, validate: (n) => (n < 0 || n > 900 ? '0 to 900 seconds.' : '') },
          { id: 'wait', label: 'Receive message wait time (seconds)', type: 'number', default: 0, description: 'Above 0 turns on long polling (max 20).', validate: (n) => (n < 0 || n > 20 ? '0 to 20 seconds.' : '') },
          { id: 'max', label: 'Maximum message size (KiB)', type: 'number', default: 1024, description: '1 to 1,024 KiB (1 MiB since 2026).' },
          { id: 'dedupe', label: 'Content-based deduplication', type: 'toggle', default: true, showIf: (v) => v.type === 'fifo', toggleText: (on) => (on ? 'On: identical bodies within 5 minutes are dropped' : 'Off: send a deduplication ID') }
        ] },
        { title: 'Encryption', fields: [
          { id: 'sse', label: 'Server-side encryption', type: 'radio', default: 'sqs', options: [{ value: 'sqs', label: 'Amazon SQS key (SSE-SQS)' }, { value: 'kms', label: 'AWS KMS key (SSE-KMS)', description: 'alias/aws/sqs' }, { value: 'off', label: 'Disabled' }] }
        ] },
        { title: 'Dead-letter queue', fields: [
          { id: 'dlq', label: 'Dead-letter queue', type: 'select', loadOptions: async () => ((await aws('sqs', 'ListQueues')).QueueUrls || []).map((u) => ({ value: qArnOf(u), label: qName(u), tags: [u.endsWith('.fifo') ? 'fifo' : 'standard'] })), filterOptions: (o, v) => [{ value: '', label: 'None' }, ...o.filter((x) => x.tags?.includes(v.type))], description: 'Must be the same type (standard/FIFO) as this queue.' },
          { id: 'mrc', label: 'Maximum receives', type: 'number', default: 3, showIf: (v) => !!v.dlq, validate: (n) => (n < 1 || n > 1000 ? '1 to 1,000.' : '') }
        ] }
      ]}
      submitText="Create queue"
      onSubmit={async (v) => {
        const Attributes = { VisibilityTimeout: String(v.vis), MessageRetentionPeriod: String(Math.round(v.ret * 86400)), DelaySeconds: String(v.delay), ReceiveMessageWaitTimeSeconds: String(v.wait), MaximumMessageSize: String(v.max * 1024) }
        if (v.type === 'fifo') Object.assign(Attributes, { FifoQueue: 'true', ContentBasedDeduplication: String(!!v.dedupe) })
        if (v.sse === 'sqs') Attributes.SqsManagedSseEnabled = 'true'
        if (v.sse === 'kms') Attributes.KmsMasterKeyId = 'alias/aws/sqs'
        if (v.dlq) Attributes.RedrivePolicy = JSON.stringify({ deadLetterTargetArn: v.dlq, maxReceiveCount: v.mrc })
        const r = await aws('sqs', 'CreateQueue', { QueueName: v.name, Attributes })
        return `#/sqs/q/${enc(r.QueueUrl)}`
      }}
      cli={(v) => `aws sqs create-queue --queue-name ${v.name || 'NAME'} --attributes VisibilityTimeout=${v.vis},ReceiveMessageWaitTimeSeconds=${v.wait}${v.type === 'fifo' ? ',FifoQueue=true' : ''}${v.dlq ? `,RedrivePolicy='{"deadLetterTargetArn":"${v.dlq}","maxReceiveCount":"${v.mrc}"}'` : ''}`}
    />
  )
}

function SendReceive({ url, fifo, reload }) {
  const notify = useNotify()
  const [body, setBody] = useState('{"orderId": 42}')
  const [group, setGroup] = useState('orders')
  const [attr, setAttr] = useState('type=order')
  const [msgs, setMsgs] = useState([])
  const [polling, setPolling] = useState(false)
  async function send() {
    try {
      const [k, ...rest] = attr.split('=')
      await aws('sqs', 'SendMessage', { QueueUrl: url, MessageBody: body, ...(fifo ? { MessageGroupId: group } : {}), ...(attr.includes('=') && k ? { MessageAttributes: { [k.trim()]: { DataType: 'String', StringValue: rest.join('=').trim() } } } : {}) })
      notify('success', 'Message sent.')
      reload()
    } catch (e) { notify('error', errText(e)) }
  }
  async function poll() {
    setPolling(true)
    try {
      const r = await aws('sqs', 'ReceiveMessage', { QueueUrl: url, MaxNumberOfMessages: 10, WaitTimeSeconds: 1, MessageAttributeNames: ['All'], MessageSystemAttributeNames: ['All'] })
      setMsgs(r.Messages || [])
      if (!(r.Messages || []).length) notify('info', 'No messages available right now (others may be in flight, hidden by the visibility timeout).')
    } catch (e) { notify('error', errText(e)) }
    setPolling(false)
  }
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2" actions={<Button variant="primary" onClick={send}>Send message</Button>}>Send message</Header>}>
        <SpaceBetween size="s">
          <FormField label="Message body"><div className="policy-json"><Textarea value={body} onChange={({ detail }) => setBody(detail.value)} rows={3} /></div></FormField>
          <ColumnLayout columns={2}>
            {fifo && <FormField label="Message group ID" description="Messages in one group are processed in order."><Input value={group} onChange={({ detail }) => setGroup(detail.value)} /></FormField>}
            <FormField label="Message attribute (name=value)"><Input value={attr} onChange={({ detail }) => setAttr(detail.value)} /></FormField>
          </ColumnLayout>
        </SpaceBetween>
      </Container>
      <Table
        header={<Header counter={`(${msgs.length})`} description="Receiving hides each message for the visibility timeout. Delete it when processed, or it comes back (and after max receives, goes to the DLQ)." actions={<Button loading={polling} onClick={poll}>Poll for messages</Button>}>Receive messages</Header>}
        items={msgs}
        trackBy="MessageId"
        wrapLines
        columnDefinitions={[
          { id: 'b', header: 'Body', cell: (m) => <Box fontSize="body-s"><code>{m.Body.length > 200 ? `${m.Body.slice(0, 200)}…` : m.Body}</code></Box> },
          { id: 'r', header: 'Receive count', cell: (m) => m.Attributes?.ApproximateReceiveCount },
          { id: 'g', header: 'Group', cell: (m) => m.Attributes?.MessageGroupId || '-' },
          { id: 'a', header: 'Attributes', cell: (m) => Object.entries(m.MessageAttributes || {}).map(([k, v]) => `${k}=${v.StringValue}`).join(', ') || '-' },
          { id: 'x', header: '', cell: (m) => <Button variant="inline-link" onClick={async () => { try { await aws('sqs', 'DeleteMessage', { QueueUrl: url, ReceiptHandle: m.ReceiptHandle }); setMsgs((l) => l.filter((y) => y.MessageId !== m.MessageId)); notify('success', 'Message deleted (processed).'); reload() } catch (e) { notify('error', errText(e)) } }}>Delete</Button> }
        ]}
        empty={<Box textAlign="center">Poll to see messages.</Box>}
      />
    </SpaceBetween>
  )
}

async function allowSnsToQueue(queueUrl, topicArn) {
  const a = await queueAttrs(queueUrl)
  const doc = a.Policy ? JSON.parse(a.Policy) : { Version: '2012-10-17', Statement: [] }
  const sid = `AllowSNS-${topicArn.split(':').pop()}`.slice(0, 100)
  doc.Statement = (doc.Statement || []).filter((s) => s.Sid !== sid)
  doc.Statement.push({ Sid: sid, Effect: 'Allow', Principal: { Service: 'sns.amazonaws.com' }, Action: 'sqs:SendMessage', Resource: qArnOf(queueUrl), Condition: { ArnEquals: { 'aws:SourceArn': topicArn } } })
  await aws('sqs', 'SetQueueAttributes', { QueueUrl: queueUrl, Attributes: { Policy: JSON.stringify(doc) } })
}

function QueuePage({ url }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={crumbs(['Amazon SQS', '#/sqs'], ['Queues', '#/sqs'], [qName(url), `#/sqs/q/${enc(url)}`])}
      help={sqsNotes}
      load={async () => {
        const a = await queueAttrs(url)
        const sources = await aws('sqs', 'ListDeadLetterSourceQueues', { QueueUrl: url }).then((r) => r.queueUrls || []).catch(() => [])
        return { ...a, url, sources }
      }}
      title={() => qName(url)}
      actions={(q, reload) => <Button onClick={async () => { try { await aws('sqs', 'PurgeQueue', { QueueUrl: url }); notify('success', 'Purged.'); reload() } catch (e) { notify('error', errText(e)) } }}>Purge</Button>}
      summary={(q) => [
        { label: 'Type', value: q.FifoQueue === 'true' ? 'FIFO' : 'Standard' },
        { label: 'URL', value: url },
        { label: 'ARN', value: q.QueueArn },
        { label: 'Messages available', value: q.ApproximateNumberOfMessages },
        { label: 'Messages in flight', value: q.ApproximateNumberOfMessagesNotVisible },
        { label: 'Messages delayed', value: q.ApproximateNumberOfMessagesDelayed },
        { label: 'Visibility timeout', value: `${q.VisibilityTimeout} s` },
        { label: 'Retention', value: `${Math.round(Number(q.MessageRetentionPeriod) / 86400 * 10) / 10} days` },
        { label: 'Receive wait (long polling)', value: Number(q.ReceiveMessageWaitTimeSeconds) > 0 ? `${q.ReceiveMessageWaitTimeSeconds} s` : 'Off (short polling)' },
        { label: 'Encryption', value: q.KmsMasterKeyId ? `SSE-KMS (${q.KmsMasterKeyId})` : q.SqsManagedSseEnabled === 'true' ? 'SSE-SQS' : 'Disabled' },
        { label: 'Dead-letter queue', value: q.RedrivePolicy ? `${JSON.parse(q.RedrivePolicy).deadLetterTargetArn.split(':').pop()} (after ${JSON.parse(q.RedrivePolicy).maxReceiveCount} receives)` : 'None' },
        { label: 'Used as DLQ by', value: q.sources.map(qName).join(', ') || '-' }
      ]}
      remove={() => aws('sqs', 'DeleteQueue', { QueueUrl: url })}
      nameOf={() => qName(url)}
      afterDelete="#/sqs"
      what="queue"
      tabs={(q, reload) => [
        { id: 'send', label: 'Send and receive messages', content: <SendReceive url={url} fifo={q.FifoQueue === 'true'} reload={reload} /> },
        {
          id: 'dlq',
          label: 'Dead-letter queue',
          content: q.sources.length ? (
            <Container header={<Header variant="h2" description={`This queue is the DLQ for ${q.sources.map(qName).join(', ')}.`} actions={<Button variant="primary" onClick={async () => { try { await aws('sqs', 'StartMessageMoveTask', { SourceArn: q.QueueArn }); notify('success', 'DLQ redrive started: messages go back to their source queue.') ; setTimeout(reload, 1500) } catch (e) { notify('error', errText(e)) } }}>Start DLQ redrive</Button>}>Redrive</Header>}>
              <Box>Fix the consumer bug first, then redrive the failed messages back to the source queue.</Box>
            </Container>
          ) : <Box>{q.RedrivePolicy ? `Failed messages move to ${JSON.parse(q.RedrivePolicy).deadLetterTargetArn.split(':').pop()} after ${JSON.parse(q.RedrivePolicy).maxReceiveCount} receives.` : 'No dead-letter queue configured. Create a queue and pick it as the DLQ when creating (or editing) this one.'}</Box>
        },
        { id: 'policy', label: 'Access policy', content: <Container header={<Header variant="h2" description="Who may send or receive. SNS fan-out needs an Allow for sns.amazonaws.com.">Access policy</Header>}><Json value={q.Policy ? JSON.parse(q.Policy) : '(no policy: only this account, through IAM)'} /></Container> },
        { id: 'sns', label: 'SNS subscriptions', content: <SubscribeQueue url={url} reload={reload} /> }
      ]}
    />
  )
}

function SubscribeQueue({ url, reload }) {
  const notify = useNotify()
  const [topics, setTopics] = useState([])
  const [topic, setTopic] = useState(null)
  const [subs, setSubs] = useState([])
  useEffect(() => {
    aws('sns', 'ListTopics').then((r) => setTopics((r.Topics || []).map((t) => ({ value: t.TopicArn, label: t.TopicArn.split(':').pop() }))))
    aws('sns', 'ListSubscriptions').then((r) => setSubs((r.Subscriptions || []).filter((s) => s.Endpoint === qArnOf(url))))
  }, [url])
  return (
    <SpaceBetween size="l">
      <SubTable title="Subscriptions to this queue" items={subs} trackBy="SubscriptionArn" columns={[{ id: 't', header: 'Topic', cell: (s) => s.TopicArn.split(':').pop() }, { id: 'a', header: 'Subscription ARN', cell: (s) => s.SubscriptionArn }]} empty="Not subscribed to any topic." />
      <Container header={<Header variant="h3" description="Also adds the queue access policy that lets the topic send here.">Subscribe to Amazon SNS topic</Header>}>
        <SpaceBetween direction="horizontal" size="xs">
          <Select selectedOption={topic} onChange={({ detail }) => setTopic(detail.selectedOption)} options={topics} placeholder="Choose topic" empty="Create an SNS topic first" />
          <Button disabled={!topic} onClick={async () => {
            try {
              await allowSnsToQueue(url, topic.value)
              await aws('sns', 'Subscribe', { TopicArn: topic.value, Protocol: 'sqs', Endpoint: qArnOf(url) })
              notify('success', `Subscribed to ${topic.label} and added the access policy.`)
              reload()
            } catch (e) { notify('error', errText(e)) }
          }}>Save</Button>
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  )
}

// ================================================================ SNS
function Topics() {
  return (
    <ResourceTable
      title="Topics"
      description="Push messages to many subscribers at once."
      help={snsNotes}
      load={async () => (await aws('sns', 'ListTopics')).Topics || []}
      trackBy="TopicArn"
      nameOf={(t) => t.TopicArn.split(':').pop()}
      createHref="#/sns/create"
      createText="Create topic"
      what="topic"
      remove={(t) => aws('sns', 'DeleteTopic', { TopicArn: t.TopicArn })}
      deleteWarning="Its subscriptions are deleted too."
      columns={[
        { id: 'n', header: 'Name', cell: (t) => <Link href={`#/sns/t/${enc(t.TopicArn)}`}>{t.TopicArn.split(':').pop()}</Link> },
        { id: 'ty', header: 'Type', cell: (t) => (t.TopicArn.endsWith('.fifo') ? 'FIFO' : 'Standard') },
        { id: 'a', header: 'ARN', cell: (t) => t.TopicArn }
      ]}
    />
  )
}

function CreateTopic() {
  return (
    <CreateForm
      crumbs={crumbs(['Amazon SNS', '#/sns'], ['Topics', '#/sns'], ['Create topic', '#/sns/create'])}
      title="Create topic"
      help={snsNotes}
      sections={[{ title: 'Details', fields: [
        { id: 'type', label: 'Type', type: 'tiles', default: 'standard', options: [{ value: 'standard', label: 'Standard', description: 'Best-effort ordering, at-least-once. All protocols.' }, { value: 'fifo', label: 'FIFO', description: 'Strict ordering and deduplication. SQS subscribers only.' }] },
        { id: 'name', label: 'Name', required: true, placeholder: 'order-events', validate: (n, v) => (v.type === 'fifo' && !n.endsWith('.fifo') ? 'A FIFO topic name must end with .fifo' : /^[\w-]{1,256}(\.fifo)?$/.test(n) ? '' : 'Letters, numbers, hyphens and underscores.') },
        { id: 'display', label: 'Display name', placeholder: 'Orders', description: 'Shown as the sender for SMS and email.' },
        { id: 'kms', label: 'Encryption', type: 'toggle', default: false, toggleText: (on) => (on ? 'SSE with alias/aws/sns' : 'Not encrypted') }
      ] }]}
      submitText="Create topic"
      onSubmit={async (v) => {
        const Attributes = { ...(v.type === 'fifo' ? { FifoTopic: 'true', ContentBasedDeduplication: 'true' } : {}), ...(v.display ? { DisplayName: v.display } : {}), ...(v.kms ? { KmsMasterKeyId: 'alias/aws/sns' } : {}) }
        const r = await aws('sns', 'CreateTopic', { Name: v.name, Attributes })
        return `#/sns/t/${enc(r.TopicArn)}`
      }}
      cli={(v) => `aws sns create-topic --name ${v.name || 'NAME'}${v.type === 'fifo' ? ' --attributes FifoTopic=true,ContentBasedDeduplication=true' : ''}`}
    />
  )
}

function AddSubscription({ topicArn, onDone }) {
  const notify = useNotify()
  const [proto, setProto] = useState({ value: 'sqs', label: 'Amazon SQS' })
  const [targets, setTargets] = useState([])
  const [target, setTarget] = useState(null)
  const [endpoint, setEndpoint] = useState('')
  const [policy, setPolicy] = useState(true)
  const [filter, setFilter] = useState('')
  useEffect(() => {
    setTarget(null)
    if (proto.value === 'sqs') aws('sqs', 'ListQueues').then((r) => setTargets((r.QueueUrls || []).map((u) => ({ value: u, label: qName(u) }))))
    else if (proto.value === 'lambda') aws('lambda', 'ListFunctions').then((r) => setTargets((r.Functions || []).map((f) => ({ value: f.FunctionArn, label: f.FunctionName }))))
    else setTargets([])
  }, [proto])
  async function save() {
    try {
      let ep = endpoint
      if (proto.value === 'sqs') {
        ep = qArnOf(target.value)
        if (policy) await allowSnsToQueue(target.value, topicArn)
      }
      if (proto.value === 'lambda') {
        ep = target.value
        await aws('lambda', 'AddPermission', { FunctionName: target.value, StatementId: `sns-${topicArn.split(':').pop()}-${Date.now() % 10000}`, Action: 'lambda:InvokeFunction', Principal: 'sns.amazonaws.com', SourceArn: topicArn }).catch(() => {})
      }
      if (filter) JSON.parse(filter)
      await aws('sns', 'Subscribe', { TopicArn: topicArn, Protocol: proto.value, Endpoint: ep, ReturnSubscriptionArn: true, ...(filter ? { Attributes: { FilterPolicy: filter } } : {}) })
      notify('success', ['email', 'email-json', 'https', 'http'].includes(proto.value) ? 'Subscription created: pending confirmation (the endpoint must confirm).' : 'Subscription created.')
      onDone()
    } catch (e) { notify('error', errText(e)) }
  }
  return (
    <Container header={<Header variant="h3">Create subscription</Header>}>
      <SpaceBetween size="s">
        <ColumnLayout columns={2}>
          <FormField label="Protocol"><Select selectedOption={proto} onChange={({ detail }) => setProto(detail.selectedOption)} options={[{ value: 'sqs', label: 'Amazon SQS' }, { value: 'lambda', label: 'AWS Lambda' }, { value: 'email', label: 'Email' }, { value: 'https', label: 'HTTPS' }, { value: 'sms', label: 'SMS' }]} /></FormField>
          <FormField label="Endpoint">
            {['sqs', 'lambda'].includes(proto.value)
              ? <Select selectedOption={target} onChange={({ detail }) => setTarget(detail.selectedOption)} options={targets} placeholder={proto.value === 'sqs' ? 'Choose queue' : 'Choose function'} empty="None yet" />
              : <Input value={endpoint} onChange={({ detail }) => setEndpoint(detail.value)} placeholder={proto.value === 'email' ? 'name@example.com' : proto.value === 'sms' ? '+15555550100' : 'https://example.com/hook'} />}
          </FormField>
        </ColumnLayout>
        {proto.value === 'sqs' && <Checkbox checked={policy} onChange={({ detail }) => setPolicy(detail.checked)}>Add an access policy to the queue so this topic can send to it (otherwise nothing is delivered)</Checkbox>}
        {proto.value === 'lambda' && <Box color="text-body-secondary">A resource-based permission is added to the function so SNS may invoke it.</Box>}
        <FormField label="Subscription filter policy (optional)" description='JSON on message attributes, for example {"type": ["order"]}'><div className="policy-json"><Textarea value={filter} onChange={({ detail }) => setFilter(detail.value)} rows={3} placeholder='{"type": ["order"]}' /></div></FormField>
        <Button variant="primary" disabled={['sqs', 'lambda'].includes(proto.value) ? !target : !endpoint} onClick={save}>Create subscription</Button>
      </SpaceBetween>
    </Container>
  )
}

function Publish({ topicArn, fifo }) {
  const notify = useNotify()
  const [subject, setSubject] = useState('New order')
  const [msg, setMsg] = useState('{"orderId": 42, "total": 19.99}')
  const [attr, setAttr] = useState('type=order')
  const [group, setGroup] = useState('orders')
  return (
    <Container header={<Header variant="h2" description="Each subscriber whose filter policy matches the attributes receives a copy." actions={<Button variant="primary" onClick={async () => {
      try {
        const [k, ...rest] = attr.split('=')
        const r = await aws('sns', 'Publish', { TopicArn: topicArn, Message: msg, Subject: subject || undefined, ...(fifo ? { MessageGroupId: group } : {}), ...(attr.includes('=') && k ? { MessageAttributes: { [k.trim()]: { DataType: 'String', StringValue: rest.join('=').trim() } } } : {}) })
        notify('success', `Published message ${r.MessageId}.`)
      } catch (e) { notify('error', errText(e)) }
    }}>Publish message</Button>}>Publish message</Header>}>
      <SpaceBetween size="s">
        <ColumnLayout columns={fifo ? 3 : 2}>
          <FormField label="Subject"><Input value={subject} onChange={({ detail }) => setSubject(detail.value)} /></FormField>
          <FormField label="Message attribute (name=value)"><Input value={attr} onChange={({ detail }) => setAttr(detail.value)} /></FormField>
          {fifo && <FormField label="Message group ID"><Input value={group} onChange={({ detail }) => setGroup(detail.value)} /></FormField>}
        </ColumnLayout>
        <FormField label="Message body"><div className="policy-json"><Textarea value={msg} onChange={({ detail }) => setMsg(detail.value)} rows={3} /></div></FormField>
      </SpaceBetween>
    </Container>
  )
}

function FilterEditor({ sub, onDone }) {
  const notify = useNotify()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  return (
    <>
      <Button variant="inline-link" onClick={async () => { const a = (await aws('sns', 'GetSubscriptionAttributes', { SubscriptionArn: sub.SubscriptionArn })).Attributes || {}; setText(a.FilterPolicy ? pretty(a.FilterPolicy) : '{\n  "type": ["order"]\n}'); setOpen(true) }}>Filter policy</Button>
      {open && <Modal visible onDismiss={() => setOpen(false)} header="Subscription filter policy" footer={<Box float="right"><SpaceBetween direction="horizontal" size="xs"><Button variant="link" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" onClick={async () => { try { JSON.parse(text); await aws('sns', 'SetSubscriptionAttributes', { SubscriptionArn: sub.SubscriptionArn, AttributeName: 'FilterPolicy', AttributeValue: text }); notify('success', 'Filter policy saved.'); setOpen(false); onDone() } catch (e) { notify('error', errText(e)) } }}>Save</Button></SpaceBetween></Box>}><div className="policy-json"><Textarea value={text} onChange={({ detail }) => setText(detail.value)} rows={8} /></div></Modal>}
    </>
  )
}

function TopicPage({ arn }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={crumbs(['Amazon SNS', '#/sns'], ['Topics', '#/sns'], [arn.split(':').pop(), `#/sns/t/${enc(arn)}`])}
      help={snsNotes}
      load={async () => {
        const a = (await aws('sns', 'GetTopicAttributes', { TopicArn: arn })).Attributes || {}
        const subs = (await aws('sns', 'ListSubscriptionsByTopic', { TopicArn: arn })).Subscriptions || []
        return { ...a, subs }
      }}
      title={() => arn.split(':').pop()}
      summary={(t) => [
        { label: 'ARN', value: arn },
        { label: 'Type', value: t.FifoTopic === 'true' ? 'FIFO' : 'Standard' },
        { label: 'Display name', value: t.DisplayName || '-' },
        { label: 'Confirmed subscriptions', value: t.SubscriptionsConfirmed },
        { label: 'Pending subscriptions', value: t.SubscriptionsPending },
        { label: 'Encryption', value: t.KmsMasterKeyId ? `SSE (${t.KmsMasterKeyId})` : 'Not encrypted' }
      ]}
      remove={() => aws('sns', 'DeleteTopic', { TopicArn: arn })}
      nameOf={() => arn.split(':').pop()}
      afterDelete="#/sns"
      what="topic"
      tabs={(t, reload) => [
        {
          id: 'subs',
          label: 'Subscriptions',
          content: (
            <SpaceBetween size="l">
              <SubTable
                title="Subscriptions"
                items={t.subs}
                trackBy="SubscriptionArn"
                columns={[
                  { id: 'p', header: 'Protocol', cell: (s) => s.Protocol },
                  { id: 'e', header: 'Endpoint', cell: (s) => s.Endpoint },
                  { id: 's', header: 'Status', cell: (s) => (s.SubscriptionArn === 'PendingConfirmation' ? <Badge color="grey">Pending confirmation</Badge> : <State value="confirmed" />) },
                  { id: 'f', header: '', cell: (s) => (s.SubscriptionArn === 'PendingConfirmation' ? '' : <FilterEditor sub={s} onDone={reload} />) },
                  { id: 'x', header: '', cell: (s) => (s.SubscriptionArn === 'PendingConfirmation' ? '' : <Button variant="inline-link" onClick={async () => { try { await aws('sns', 'Unsubscribe', { SubscriptionArn: s.SubscriptionArn }); reload() } catch (e) { notify('error', errText(e)) } }}>Delete</Button>) }
                ]}
                empty="No subscriptions: messages published now reach nobody."
              />
              <AddSubscription topicArn={arn} onDone={reload} />
            </SpaceBetween>
          )
        },
        { id: 'publish', label: 'Publish message', content: <Publish topicArn={arn} fifo={t.FifoTopic === 'true'} /> },
        { id: 'policy', label: 'Access policy', content: <Container><Json value={t.Policy ? JSON.parse(t.Policy) : '-'} /></Container> }
      ]}
    />
  )
}

function Subscriptions() {
  return (
    <ResourceTable
      title="Subscriptions"
      description="Every endpoint that receives messages from a topic."
      help={snsNotes}
      load={async () => (await aws('sns', 'ListSubscriptions')).Subscriptions || []}
      trackBy="SubscriptionArn"
      selection={null}
      columns={[
        { id: 't', header: 'Topic', cell: (s) => <Link href={`#/sns/t/${enc(s.TopicArn)}`}>{s.TopicArn.split(':').pop()}</Link> },
        { id: 'p', header: 'Protocol', cell: (s) => s.Protocol },
        { id: 'e', header: 'Endpoint', cell: (s) => s.Endpoint },
        { id: 's', header: 'Status', cell: (s) => (s.SubscriptionArn === 'PendingConfirmation' ? 'Pending confirmation' : 'Confirmed') }
      ]}
    />
  )
}

// ================================================================ registry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
const sqs = {
  id: 'sqs',
  section: 'Application integration',
  group: 'Simple Queue Service',
  nav: [{ text: 'Queues', href: '#/sqs' }],
  home: { key: 'sqs', name: 'SQS', color: '#E7157B', href: '#/sqs' },
  routes: [
    r(/^\/sqs$/, () => <Queues />, '#/sqs', 'table', 'SQS queues'),
    r(/^\/sqs\/create$/, () => <CreateQueue />, '#/sqs', 'form', 'Create queue'),
    r(/^\/sqs\/q\/(.+)$/, (m) => <QueuePage url={dec(m[1])} />, '#/sqs', 'default', (m) => `SQS ${qName(dec(m[1]))}`)
  ],
  tasks: [{ title: 'Catch failures with a dead-letter queue', sub: 'With Amazon SQS · 4 mins', href: '#/sqs/create', check: async () => { const u = (await aws('sqs', 'ListQueues')).QueueUrls || []; for (const x of u) if ((await queueAttrs(x)).RedrivePolicy) return true; return false } }]
}
const sns = {
  id: 'sns',
  section: 'Application integration',
  group: 'Simple Notification Service',
  nav: [{ text: 'Topics', href: '#/sns' }, { text: 'Subscriptions', href: '#/sns/subscriptions' }],
  home: { key: 'sns', name: 'SNS', color: '#E7157B', href: '#/sns' },
  routes: [
    r(/^\/sns$/, () => <Topics />, '#/sns', 'table', 'SNS topics'),
    r(/^\/sns\/create$/, () => <CreateTopic />, '#/sns', 'form', 'Create topic'),
    r(/^\/sns\/subscriptions$/, () => <Subscriptions />, '#/sns/subscriptions', 'table', 'SNS subscriptions'),
    r(/^\/sns\/t\/(.+)$/, (m) => <TopicPage arn={dec(m[1])} />, '#/sns', 'default', (m) => `SNS ${dec(m[1]).split(':').pop()}`)
  ],
  tasks: [{ title: 'Fan out one event to many queues', sub: 'With SNS + SQS · 5 mins', href: '#/sns/create', check: async () => ((await aws('sns', 'ListSubscriptions')).Subscriptions || []).some((s) => s.Protocol === 'sqs') }]
}
export default [sqs, sns]
