// Amazon DynamoDB: tables, item explorer (scan/query/put/delete), indexes, backups, streams,
// global tables, TTL, capacity modes, PartiQL editor.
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
import Toggle from '@cloudscape-design/components/toggle'
import Table from '@cloudscape-design/components/table'
import SegmentedControl from '@cloudscape-design/components/segmented-control'
import Modal from '@cloudscape-design/components/modal'
import Alert from '@cloudscape-design/components/alert'
import { useNotify } from '../shell.jsx'
import { aws, fmtDate, fmtSize, State, ResourceTable, DetailPage, CreateForm, SubTable, Json, crumbs } from '../lib/kit.jsx'

const base = (text, href) => crumbs(['DynamoDB', '#/dynamodb'], [text, href])
const enc = encodeURIComponent
const dec = decodeURIComponent

// Plain JSON <-> DynamoDB attribute values.
export function marshall(v) {
  if (v === null || v === undefined) return { NULL: true }
  if (typeof v === 'string') return { S: v }
  if (typeof v === 'number') return { N: String(v) }
  if (typeof v === 'boolean') return { BOOL: v }
  if (Array.isArray(v)) return { L: v.map(marshall) }
  if (typeof v === 'object') return { M: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, marshall(x)])) }
  return { S: String(v) }
}
export function unmarshall(a) {
  if (!a || typeof a !== 'object') return a
  if ('S' in a) return a.S
  if ('N' in a) return Number(a.N)
  if ('BOOL' in a) return a.BOOL
  if ('NULL' in a) return null
  if ('L' in a) return a.L.map(unmarshall)
  if ('M' in a) return Object.fromEntries(Object.entries(a.M).map(([k, x]) => [k, unmarshall(x)]))
  if ('SS' in a) return a.SS
  if ('NS' in a) return a.NS.map(Number)
  return a
}
// A table accepts one change at a time: wait until it is ACTIVE again (up to ~20 s).
async function waitActive(name) {
  for (let i = 0; i < 20; i++) {
    const t = (await aws('dynamodb', 'DescribeTable', { TableName: name })).Table
    if (t.TableStatus === 'ACTIVE') return
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error('The table is still updating. Try again in a moment.')
}
const itemObj = (item) => Object.fromEntries(Object.entries(item || {}).map(([k, v]) => [k, unmarshall(v)]))
const show = (v) => (v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v))

const notes = {
  title: 'Exam notes: DynamoDB',
  body: (
    <div>
      <ul>
        <li>Serverless NoSQL key-value store, single-digit millisecond latency at any scale. Data copied across 3 AZs.</li>
        <li>Primary key: <b>partition key</b> (spread data, pick high-cardinality) + optional <b>sort key</b> (ranges, begins_with).</li>
        <li><b>On-demand</b>: pay per request, no planning (default). <b>Provisioned</b>: set RCU/WCU, add auto scaling; cheaper for steady load.</li>
        <li><b>GSI</b>: any keys, added any time, its own capacity, eventually consistent. <b>LSI</b>: same partition key, only at table creation.</li>
        <li><b>DAX</b>: in-memory cache, microseconds for reads. <b>Streams</b>: change log for Lambda triggers. <b>TTL</b>: free automatic expiry.</li>
        <li><b>Global tables</b>: multi-Region, multi-active. Strong consistency across Regions (MRSC) is available since 2025.</li>
        <li>Backups: <b>PITR</b> (any second, 35 days) and on-demand backups. Export to S3 without using table capacity.</li>
        <li>Item size up to 400 KB. Scans read the whole table: prefer Query with keys or an index.</li>
      </ul>
    </div>
  )
}

// ================================================================ TABLES
function Tables() {
  return (
    <ResourceTable
      title="Tables"
      description="Key-value and document tables."
      help={notes}
      load={async () => {
        const names = (await aws('dynamodb', 'ListTables')).TableNames || []
        return Promise.all(names.map(async (n) => (await aws('dynamodb', 'DescribeTable', { TableName: n })).Table))
      }}
      trackBy="TableName"
      nameOf={(t) => t.TableName}
      createHref="#/dynamodb/create"
      createText="Create table"
      what="table"
      remove={(t) => aws('dynamodb', 'DeleteTable', { TableName: t.TableName })}
      deleteWarning={(t) => (t?.DeletionProtectionEnabled ? 'Deletion protection is on. Turn it off under Additional settings first.' : 'All items are deleted. On-demand backups are kept.')}
      columns={[
        { id: 'n', header: 'Name', cell: (t) => <Link href={`#/dynamodb/table/${enc(t.TableName)}`}>{t.TableName}</Link> },
        { id: 's', header: 'Status', cell: (t) => <State value={t.TableStatus} /> },
        { id: 'pk', header: 'Partition key', cell: (t) => keyOf(t, 'HASH') },
        { id: 'sk', header: 'Sort key', cell: (t) => keyOf(t, 'RANGE') || '-' },
        { id: 'idx', header: 'Indexes', cell: (t) => (t.GlobalSecondaryIndexes || []).length + (t.LocalSecondaryIndexes || []).length },
        { id: 'mode', header: 'Read/write capacity mode', cell: (t) => (t.BillingModeSummary?.BillingMode === 'PAY_PER_REQUEST' ? 'On-demand' : `Provisioned (${t.ProvisionedThroughput?.ReadCapacityUnits} RCU / ${t.ProvisionedThroughput?.WriteCapacityUnits} WCU)`) },
        { id: 'cls', header: 'Table class', cell: (t) => (t.TableClassSummary?.TableClass === 'STANDARD_INFREQUENT_ACCESS' ? 'Standard-IA' : 'Standard') },
        { id: 'size', header: 'Size', cell: (t) => fmtSize(t.TableSizeBytes) },
        { id: 'dp', header: 'Deletion protection', cell: (t) => (t.DeletionProtectionEnabled ? 'On' : 'Off') }
      ]}
    />
  )
}
const keyOf = (t, type) => {
  const k = (t.KeySchema || []).find((x) => x.KeyType === type)
  if (!k) return ''
  const a = (t.AttributeDefinitions || []).find((x) => x.AttributeName === k.AttributeName)
  return `${k.AttributeName} (${{ S: 'String', N: 'Number', B: 'Binary' }[a?.AttributeType] || a?.AttributeType})`
}

const TYPE = [{ value: 'S', label: 'String' }, { value: 'N', label: 'Number' }, { value: 'B', label: 'Binary' }]

function CreateTable() {
  return (
    <CreateForm
      crumbs={base('Tables', '#/dynamodb').concat({ text: 'Create table', href: '#/dynamodb/create' })}
      title="Create table"
      description="Only the keys are required. You can add items with any other attributes later."
      help={notes}
      sections={[
        { title: 'Table details', fields: [
          { id: 'name', label: 'Table name', required: true, placeholder: 'Orders', validate: (v) => (/^[a-zA-Z0-9_.-]{3,255}$/.test(v) ? '' : '3-255 letters, numbers, _ - .') },
          { id: 'pk', label: 'Partition key', required: true, placeholder: 'customerId', description: 'Spreads data across partitions. Pick something with many distinct values.' },
          { id: 'pkt', label: 'Partition key type', type: 'select', default: 'S', options: TYPE },
          { id: 'sk', label: 'Sort key - optional', placeholder: 'orderDate', description: 'Lets you store many items per partition key and query ranges.' },
          { id: 'skt', label: 'Sort key type', type: 'select', default: 'S', options: TYPE, showIf: (v) => !!v.sk }
        ] },
        { title: 'Table settings', fields: [
          { id: 'mode', label: 'Read/write capacity settings', type: 'tiles', default: 'PAY_PER_REQUEST', options: [
            { value: 'PAY_PER_REQUEST', label: 'On-demand', description: 'Pay per request. Scales instantly. Default.' },
            { value: 'PROVISIONED', label: 'Provisioned', description: 'Set read/write capacity units. Cheaper for steady, known load.' }
          ] },
          { id: 'rcu', label: 'Read capacity units', type: 'number', default: 5, showIf: (v) => v.mode === 'PROVISIONED', description: '1 RCU = one strongly consistent 4 KB read per second (or two eventually consistent).' },
          { id: 'wcu', label: 'Write capacity units', type: 'number', default: 5, showIf: (v) => v.mode === 'PROVISIONED', description: '1 WCU = one 1 KB write per second.' },
          { id: 'cls', label: 'Table class', type: 'radio', default: 'STANDARD', options: [{ value: 'STANDARD', label: 'DynamoDB Standard', description: 'Default. Most tables.' }, { value: 'STANDARD_INFREQUENT_ACCESS', label: 'DynamoDB Standard-IA', description: 'Storage ~60% cheaper, reads/writes cost more. For rarely accessed data.' }] }
        ] },
        { title: 'Secondary index (optional)', fields: [
          { id: 'gsi', label: 'Global secondary index partition key', placeholder: 'status', description: 'Query by another attribute. Leave empty to skip.' },
          { id: 'gsit', label: 'Index key type', type: 'select', default: 'S', options: TYPE, showIf: (v) => !!v.gsi }
        ] },
        { title: 'Other settings', fields: [
          { id: 'stream', label: 'DynamoDB stream', type: 'select', default: '', options: [{ value: '', label: 'Off' }, { value: 'NEW_IMAGE', label: 'New image' }, { value: 'OLD_IMAGE', label: 'Old image' }, { value: 'NEW_AND_OLD_IMAGES', label: 'New and old images' }, { value: 'KEYS_ONLY', label: 'Keys only' }], description: 'A change log, typically consumed by Lambda.' },
          { id: 'dp', label: 'Deletion protection', type: 'toggle', default: false, toggleText: (on) => (on ? 'On' : 'Off') }
        ] }
      ]}
      submitText="Create table"
      onSubmit={async (v) => {
        const defs = [{ AttributeName: v.pk, AttributeType: v.pkt }]
        const keys = [{ AttributeName: v.pk, KeyType: 'HASH' }]
        if (v.sk) {
          defs.push({ AttributeName: v.sk, AttributeType: v.skt })
          keys.push({ AttributeName: v.sk, KeyType: 'RANGE' })
        }
        if (v.gsi && !defs.some((d) => d.AttributeName === v.gsi)) defs.push({ AttributeName: v.gsi, AttributeType: v.gsit })
        const input = { TableName: v.name, AttributeDefinitions: defs, KeySchema: keys, BillingMode: v.mode, TableClass: v.cls, DeletionProtectionEnabled: !!v.dp }
        if (v.mode === 'PROVISIONED') input.ProvisionedThroughput = { ReadCapacityUnits: v.rcu, WriteCapacityUnits: v.wcu }
        if (v.gsi) input.GlobalSecondaryIndexes = [{ IndexName: `${v.gsi}-index`, KeySchema: [{ AttributeName: v.gsi, KeyType: 'HASH' }], Projection: { ProjectionType: 'ALL' }, ...(v.mode === 'PROVISIONED' ? { ProvisionedThroughput: { ReadCapacityUnits: v.rcu, WriteCapacityUnits: v.wcu } } : {}) }]
        if (v.stream) input.StreamSpecification = { StreamEnabled: true, StreamViewType: v.stream }
        await aws('dynamodb', 'CreateTable', input)
        return `#/dynamodb/table/${enc(v.name)}`
      }}
      cli={(v) => `aws dynamodb create-table --table-name ${v.name || 'NAME'} --attribute-definitions AttributeName=${v.pk || 'PK'},AttributeType=${v.pkt}${v.sk ? ` AttributeName=${v.sk},AttributeType=${v.skt}` : ''} --key-schema AttributeName=${v.pk || 'PK'},KeyType=HASH${v.sk ? ` AttributeName=${v.sk},KeyType=RANGE` : ''} --billing-mode ${v.mode}${v.mode === 'PROVISIONED' ? ` --provisioned-throughput ReadCapacityUnits=${v.rcu},WriteCapacityUnits=${v.wcu}` : ''}`}
    />
  )
}

// ================================================================ ITEM EXPLORER
function ItemEditor({ table, item, onClose, onSaved }) {
  const notify = useNotify()
  const pk = table.KeySchema.find((k) => k.KeyType === 'HASH').AttributeName
  const sk = table.KeySchema.find((k) => k.KeyType === 'RANGE')?.AttributeName
  const [text, setText] = useState(JSON.stringify(item ? itemObj(item) : { [pk]: '', ...(sk ? { [sk]: '' } : {}) }, null, 2))
  const [err, setErr] = useState('')
  async function save() {
    let obj
    try { obj = JSON.parse(text) } catch (e) { return setErr(`Not valid JSON: ${e.message}`) }
    if (obj[pk] === undefined || obj[pk] === '') return setErr(`The partition key "${pk}" is required.`)
    if (sk && (obj[sk] === undefined || obj[sk] === '')) return setErr(`The sort key "${sk}" is required.`)
    try {
      await aws('dynamodb', 'PutItem', { TableName: table.TableName, Item: Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, marshall(v)])) })
      notify('success', item ? 'Item saved (PutItem replaces the whole item).' : 'Item created.')
      onSaved()
    } catch (e) { setErr(`${e.name}: ${e.message}`) }
  }
  return (
    <Modal visible onDismiss={onClose} size="medium" header={item ? 'Edit item' : 'Create item'} footer={<Box float="right"><SpaceBetween direction="horizontal" size="xs"><Button variant="link" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>{item ? 'Save changes' : 'Create item'}</Button></SpaceBetween></Box>}>
      <div style={{ display: 'grid', gap: 12 }}>
        <Box color="text-body-secondary">Plain JSON. Strings become S, numbers N, true/false BOOL, arrays L and objects M.</Box>
        <div className="policy-json"><Textarea value={text} onChange={({ detail }) => setText(detail.value)} rows={12} spellcheck={false} /></div>
        {err && <Alert type="error">{err}</Alert>}
      </div>
    </Modal>
  )
}

function Explorer({ table }) {
  const notify = useNotify()
  const pk = table.KeySchema.find((k) => k.KeyType === 'HASH').AttributeName
  const sk = table.KeySchema.find((k) => k.KeyType === 'RANGE')?.AttributeName
  const indexes = [{ value: '', label: `Table - ${table.TableName}` }, ...(table.GlobalSecondaryIndexes || []).map((g) => ({ value: g.IndexName, label: `Index - ${g.IndexName}` }))]
  const [mode, setMode] = useState('scan')
  const [index, setIndex] = useState(indexes[0])
  const [pkVal, setPkVal] = useState('')
  const [skOp, setSkOp] = useState({ value: '=', label: 'Equal to' })
  const [skVal, setSkVal] = useState('')
  const [items, setItems] = useState(null)
  const [stats, setStats] = useState('')
  const [selected, setSelected] = useState([])
  const [edit, setEdit] = useState(null)
  const idx = (table.GlobalSecondaryIndexes || []).find((g) => g.IndexName === index.value)
  const qpk = idx ? idx.KeySchema.find((k) => k.KeyType === 'HASH').AttributeName : pk
  const qsk = idx ? idx.KeySchema.find((k) => k.KeyType === 'RANGE')?.AttributeName : sk
  const typeOf = (name) => (table.AttributeDefinitions.find((a) => a.AttributeName === name)?.AttributeType === 'N' ? (x) => ({ N: String(x) }) : (x) => ({ S: x }))

  async function run() {
    try {
      let r
      if (mode === 'scan') r = await aws('dynamodb', 'Scan', { TableName: table.TableName, ...(index.value ? { IndexName: index.value } : {}), Limit: 200 })
      else {
        if (!pkVal) return notify('error', `Enter a value for ${qpk}.`)
        const names = { '#pk': qpk }
        const values = { ':pk': typeOf(qpk)(pkVal) }
        let cond = '#pk = :pk'
        if (qsk && skVal) {
          names['#sk'] = qsk
          values[':sk'] = typeOf(qsk)(skVal)
          cond += skOp.value === 'begins_with' ? ' AND begins_with(#sk, :sk)' : ` AND #sk ${skOp.value} :sk`
        }
        r = await aws('dynamodb', 'Query', { TableName: table.TableName, ...(index.value ? { IndexName: index.value } : {}), KeyConditionExpression: cond, ExpressionAttributeNames: names, ExpressionAttributeValues: values })
      }
      setItems(r.Items || [])
      setStats(`${mode === 'scan' ? 'Scan' : 'Query'} returned ${r.Count} item(s), read ${r.ScannedCount ?? r.Count}.${mode === 'scan' ? ' A scan reads every item: on a big table, query with keys instead.' : ''}`)
      setSelected([])
    } catch (e) { notify('error', `${e.name}: ${e.message}`) }
  }
  useEffect(() => { run() }, [])

  async function remove() {
    try {
      for (const it of selected) {
        const key = { [pk]: it[pk], ...(sk ? { [sk]: it[sk] } : {}) }
        await aws('dynamodb', 'DeleteItem', { TableName: table.TableName, Key: key })
      }
      notify('success', `Deleted ${selected.length} item(s).`)
      run()
    } catch (e) { notify('error', e.message) }
  }

  const attrs = [...new Set([pk, ...(sk ? [sk] : []), ...(items || []).flatMap((i) => Object.keys(i))])]
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2" description="Scan reads everything; Query uses the key and is far cheaper.">Scan or query items</Header>}>
        <div style={{ display: 'grid', gap: 16 }}>
          <ColumnLayout key="mode" columns={2}>
            <SegmentedControl selectedId={mode} onChange={({ detail }) => setMode(detail.selectedId)} options={[{ id: 'scan', text: 'Scan' }, { id: 'query', text: 'Query' }]} />
            <Select selectedOption={index} onChange={({ detail }) => setIndex(detail.selectedOption)} options={indexes} ariaLabel="Table or index" />
          </ColumnLayout>
          {mode === 'query' && (
            <ColumnLayout key="query" columns={3}>
              <FormField label={`${qpk} (partition key)`}><Input value={pkVal} onChange={({ detail }) => setPkVal(detail.value)} /></FormField>
              {qsk && <FormField label={`${qsk} (sort key)`}><Select selectedOption={skOp} onChange={({ detail }) => setSkOp(detail.selectedOption)} options={[{ value: '=', label: 'Equal to' }, { value: '<', label: 'Less than' }, { value: '>', label: 'Greater than' }, { value: 'begins_with', label: 'Begins with' }]} /></FormField>}
              {qsk && <FormField label="Sort key value (optional)"><Input value={skVal} onChange={({ detail }) => setSkVal(detail.value)} /></FormField>}
            </ColumnLayout>
          )}
          <div><Button variant="primary" onClick={run}>Run</Button></div>
          {stats && <Box color="text-body-secondary">{stats}</Box>}
        </div>
      </Container>
      <Table
        items={items || []}
        loading={!items}
        trackBy={(i) => JSON.stringify([i[pk], sk ? i[sk] : ''])}
        selectionType="multi"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={<Header counter={items ? `(${items.length})` : ''} actions={<SpaceBetween direction="horizontal" size="xs"><Button disabled={selected.length !== 1} onClick={() => setEdit(selected[0])}>Edit item</Button><Button disabled={!selected.length} onClick={remove}>Delete items</Button><Button variant="primary" onClick={() => setEdit('new')}>Create item</Button></SpaceBetween>}>Items returned</Header>}
        columnDefinitions={attrs.map((a) => ({ id: a, header: a === pk ? `${a} (PK)` : a === sk ? `${a} (SK)` : a, cell: (i) => show(unmarshall(i[a])) }))}
        empty={<Box textAlign="center">No items</Box>}
        wrapLines
      />
      {edit && <ItemEditor table={table} item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); run() }} />}
    </SpaceBetween>
  )
}

// ================================================================ TABLE DETAIL
function Settings({ t, reload }) {
  const notify = useNotify()
  const [ttl, setTtl] = useState(null)
  const [pitr, setPitr] = useState(null)
  const [ttlAttr, setTtlAttr] = useState('expiresAt')
  useEffect(() => {
    aws('dynamodb', 'DescribeTimeToLive', { TableName: t.TableName }).then((r) => setTtl(r.TimeToLiveDescription)).catch(() => {})
    aws('dynamodb', 'DescribeContinuousBackups', { TableName: t.TableName }).then((r) => setPitr(r.ContinuousBackupsDescription?.PointInTimeRecoveryDescription?.PointInTimeRecoveryStatus)).catch(() => {})
  }, [t])
  const act = async (fn, msg) => { try { await fn(); notify('success', msg); setTimeout(reload, 800) } catch (e) { notify('error', `${e.name}: ${e.message}`) } }
  const onDemand = t.BillingModeSummary?.BillingMode === 'PAY_PER_REQUEST'
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2" actions={<Button onClick={() => act(() => aws('dynamodb', 'UpdateTable', { TableName: t.TableName, BillingMode: onDemand ? 'PROVISIONED' : 'PAY_PER_REQUEST', ...(onDemand ? { ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 } } : {}) }), `Switching to ${onDemand ? 'provisioned (5 RCU / 5 WCU)' : 'on-demand'}. You can switch once every 24 hours on AWS.`)}>Switch to {onDemand ? 'provisioned' : 'on-demand'}</Button>}>Read/write capacity</Header>}>
        <Box>{onDemand ? 'On-demand: pay per request.' : `Provisioned: ${t.ProvisionedThroughput?.ReadCapacityUnits} RCU, ${t.ProvisionedThroughput?.WriteCapacityUnits} WCU.`}{t.WarmThroughput ? ` Warm throughput: ${t.WarmThroughput.ReadUnitsPerSecond} reads/s, ${t.WarmThroughput.WriteUnitsPerSecond} writes/s.` : ''}</Box>
      </Container>
      <Container header={<Header variant="h2" description="Items expire for free once the epoch-seconds value in this attribute is in the past.">Time to Live (TTL)</Header>}>
        <SpaceBetween direction="horizontal" size="xs">
          <Box>{{ ENABLED: `On (attribute: ${ttl?.AttributeName})`, ENABLING: 'Turning on…', DISABLING: 'Turning off…' }[ttl?.TimeToLiveStatus] || 'Off'}</Box>
          {!['ENABLED', 'ENABLING'].includes(ttl?.TimeToLiveStatus) && <Input value={ttlAttr} onChange={({ detail }) => setTtlAttr(detail.value)} ariaLabel="TTL attribute" />}
          <Button disabled={['ENABLING', 'DISABLING'].includes(ttl?.TimeToLiveStatus)} onClick={() => act(() => aws('dynamodb', 'UpdateTimeToLive', { TableName: t.TableName, TimeToLiveSpecification: { Enabled: ttl?.TimeToLiveStatus !== 'ENABLED', AttributeName: ttl?.AttributeName || ttlAttr } }), `TTL ${ttl?.TimeToLiveStatus === 'ENABLED' ? 'turning off' : 'turning on'}.`)}>{ttl?.TimeToLiveStatus === 'ENABLED' ? 'Turn off' : 'Turn on'}</Button>
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2" description="Restore to any second in the last 35 days.">Point-in-time recovery (PITR)</Header>}>
        <Toggle checked={pitr === 'ENABLED'} onChange={({ detail }) => act(() => aws('dynamodb', 'UpdateContinuousBackups', { TableName: t.TableName, PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: detail.checked } }).then(() => setPitr(detail.checked ? 'ENABLED' : 'DISABLED')), `PITR ${detail.checked ? 'on' : 'off'}.`)}>{pitr === 'ENABLED' ? 'On' : 'Off'}</Toggle>
      </Container>
      <Container header={<Header variant="h2">Deletion protection</Header>}>
        <Toggle checked={!!t.DeletionProtectionEnabled} onChange={({ detail }) => act(() => aws('dynamodb', 'UpdateTable', { TableName: t.TableName, DeletionProtectionEnabled: detail.checked }), `Deletion protection ${detail.checked ? 'on' : 'off'}.`)}>{t.DeletionProtectionEnabled ? 'On' : 'Off'}</Toggle>
      </Container>
      <Container header={<Header variant="h2" description="DynamoDB Streams: an ordered change log for 24 hours. Lambda reads it for triggers.">Stream</Header>}>
        <SpaceBetween direction="horizontal" size="xs">
          <Box>{t.StreamSpecification?.StreamEnabled ? `On (${t.StreamSpecification.StreamViewType})` : 'Off'}</Box>
          <Button onClick={() => act(() => aws('dynamodb', 'UpdateTable', { TableName: t.TableName, StreamSpecification: t.StreamSpecification?.StreamEnabled ? { StreamEnabled: false } : { StreamEnabled: true, StreamViewType: 'NEW_AND_OLD_IMAGES' } }), 'Stream updated.')}>{t.StreamSpecification?.StreamEnabled ? 'Turn off' : 'Turn on (new and old images)'}</Button>
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  )
}

function Indexes({ t, reload }) {
  const notify = useNotify()
  const [name, setName] = useState('')
  const [type, setType] = useState({ value: 'S', label: 'String' })
  return (
    <SpaceBetween size="l">
      <SubTable title="Global secondary indexes" items={t.GlobalSecondaryIndexes} trackBy="IndexName" columns={[{ id: 'n', header: 'Name', cell: (g) => g.IndexName }, { id: 's', header: 'Status', cell: (g) => <State value={g.IndexStatus} /> }, { id: 'pk', header: 'Partition key', cell: (g) => g.KeySchema.find((k) => k.KeyType === 'HASH')?.AttributeName }, { id: 'sk', header: 'Sort key', cell: (g) => g.KeySchema.find((k) => k.KeyType === 'RANGE')?.AttributeName || '-' }, { id: 'p', header: 'Projected attributes', cell: (g) => g.Projection?.ProjectionType }, { id: 'x', header: '', cell: (g) => <Button variant="inline-link" onClick={async () => { try { await aws('dynamodb', 'UpdateTable', { TableName: t.TableName, GlobalSecondaryIndexUpdates: [{ Delete: { IndexName: g.IndexName } }] }); notify('success', 'Index deleting.'); setTimeout(reload, 800) } catch (e) { notify('error', e.message) } }}>Delete</Button> }]} empty="No global secondary indexes." />
      <Container header={<Header variant="h3" description="Adds a GSI with all attributes projected. Existing items are backfilled.">Create index</Header>}>
        <ColumnLayout columns={3}>
          <Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="status" ariaLabel="Index partition key" />
          <Select selectedOption={type} onChange={({ detail }) => setType(detail.selectedOption)} options={TYPE} ariaLabel="Key type" />
          <Button disabled={!name} onClick={async () => {
            try {
              const prov = t.BillingModeSummary?.BillingMode !== 'PAY_PER_REQUEST' ? { ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 } } : {}
              await aws('dynamodb', 'UpdateTable', { TableName: t.TableName, AttributeDefinitions: [...t.AttributeDefinitions.filter((a) => a.AttributeName !== name), { AttributeName: name, AttributeType: type.value }], GlobalSecondaryIndexUpdates: [{ Create: { IndexName: `${name}-index`, KeySchema: [{ AttributeName: name, KeyType: 'HASH' }], Projection: { ProjectionType: 'ALL' }, ...prov } }] })
              notify('success', `Index ${name}-index is being created.`)
              setName('')
              setTimeout(reload, 800)
            } catch (e) { notify('error', `${e.name}: ${e.message}`) }
          }}>Create index</Button>
        </ColumnLayout>
      </Container>
      <SubTable title="Local secondary indexes" items={t.LocalSecondaryIndexes} trackBy="IndexName" columns={[{ id: 'n', header: 'Name', cell: (g) => g.IndexName }, { id: 'sk', header: 'Sort key', cell: (g) => g.KeySchema.find((k) => k.KeyType === 'RANGE')?.AttributeName }]} empty="None. LSIs can only be defined when the table is created." />
    </SpaceBetween>
  )
}

function Backups({ t }) {
  const notify = useNotify()
  const [list, setList] = useState([])
  const load = () => aws('dynamodb', 'ListBackups', { TableName: t.TableName }).then((r) => setList(r.BackupSummaries || [])).catch(() => {})
  useEffect(() => { load() }, [t.TableName])
  return (
    <SpaceBetween size="l">
      <SubTable
        title="On-demand backups"
        description="Full backups kept until you delete them. They don't use table capacity."
        items={list}
        trackBy="BackupArn"
        actions={<SpaceBetween direction="horizontal" size="xs"><Button onClick={async () => { try { await aws('dynamodb', 'ExportTableToPointInTime', { TableArn: t.TableArn, S3Bucket: 'practice-exports' }); notify('success', 'Export to S3 started (needs PITR on AWS).') } catch (e) { notify('error', `${e.name}: ${e.message}`) } }}>Export to S3</Button><Button variant="primary" onClick={async () => { try { await aws('dynamodb', 'CreateBackup', { TableName: t.TableName, BackupName: `${t.TableName}-${Date.now()}` }); notify('success', 'Backup started.'); setTimeout(load, 800) } catch (e) { notify('error', e.message) } }}>Create backup</Button></SpaceBetween>}
        columns={[
          { id: 'n', header: 'Name', cell: (b) => b.BackupName },
          { id: 's', header: 'Status', cell: (b) => <State value={b.BackupStatus} /> },
          { id: 'size', header: 'Size', cell: (b) => fmtSize(b.BackupSizeBytes) },
          { id: 'c', header: 'Creation time', cell: (b) => fmtDate(b.BackupCreationDateTime) },
          { id: 'r', header: '', cell: (b) => <Button variant="inline-link" onClick={async () => { try { await aws('dynamodb', 'RestoreTableFromBackup', { TargetTableName: `${t.TableName}-restored`, BackupArn: b.BackupArn }); notify('success', `Restoring to a NEW table ${t.TableName}-restored.`) } catch (e) { notify('error', `${e.name}: ${e.message}`) } }}>Restore to new table</Button> },
          { id: 'x', header: '', cell: (b) => <Button variant="inline-link" onClick={async () => { try { await aws('dynamodb', 'DeleteBackup', { BackupArn: b.BackupArn }); load() } catch (e) { notify('error', e.message) } }}>Delete</Button> }
        ]}
        empty="No backups yet."
      />
    </SpaceBetween>
  )
}

function GlobalTables({ t, reload }) {
  const notify = useNotify()
  const [region, setRegion] = useState({ value: 'us-west-2', label: 'US West (Oregon) us-west-2' })
  return (
    <SpaceBetween size="l">
      <SubTable title="Replicas" description="Multi-active: write in any Region; changes replicate in about a second." items={[{ RegionName: 'us-east-1', ReplicaStatus: 'ACTIVE', home: true }, ...(t.Replicas || [])]} trackBy="RegionName" columns={[{ id: 'r', header: 'Region', cell: (x) => `${x.RegionName}${x.home ? ' (this table)' : ''}` }, { id: 's', header: 'Status', cell: (x) => <State value={x.ReplicaStatus} /> }]} />
      <Container header={<Header variant="h3" description="Needs streams (new and old images). Turned on for you if missing.">Create replica</Header>}>
        <SpaceBetween direction="horizontal" size="xs">
          <Select selectedOption={region} onChange={({ detail }) => setRegion(detail.selectedOption)} options={[['us-west-2', 'US West (Oregon)'], ['eu-west-1', 'Europe (Ireland)'], ['ap-southeast-1', 'Asia Pacific (Singapore)'], ['ap-south-1', 'Asia Pacific (Mumbai)']].map(([v, l]) => ({ value: v, label: `${l} ${v}` }))} />
          <Button onClick={async () => {
            try {
              if (!t.StreamSpecification?.StreamEnabled) await aws('dynamodb', 'UpdateTable', { TableName: t.TableName, StreamSpecification: { StreamEnabled: true, StreamViewType: 'NEW_AND_OLD_IMAGES' } })
              await waitActive(t.TableName)
              await aws('dynamodb', 'UpdateTable', { TableName: t.TableName, ReplicaUpdates: [{ Create: { RegionName: region.value } }] })
              notify('success', `Replica in ${region.value} is being created.`)
              setTimeout(reload, 1000)
            } catch (e) { notify('error', `${e.name}: ${e.message}`) }
          }}>Create replica</Button>
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  )
}

function TableDetail({ name }) {
  return (
    <DetailPage
      crumbs={base('Tables', '#/dynamodb').concat({ text: name, href: `#/dynamodb/table/${enc(name)}` })}
      help={notes}
      load={async () => (await aws('dynamodb', 'DescribeTable', { TableName: name })).Table}
      title={(t) => t.TableName}
      summary={(t) => [
        { label: 'Status', value: <State value={t.TableStatus} /> },
        { label: 'Partition key', value: keyOf(t, 'HASH') },
        { label: 'Sort key', value: keyOf(t, 'RANGE') || '-' },
        { label: 'Capacity mode', value: t.BillingModeSummary?.BillingMode === 'PAY_PER_REQUEST' ? 'On-demand' : 'Provisioned' },
        { label: 'Table class', value: t.TableClassSummary?.TableClass === 'STANDARD_INFREQUENT_ACCESS' ? 'Standard-IA' : 'Standard' },
        { label: 'Item count', value: `${t.ItemCount ?? 0} (updated about every 6 hours on AWS)` },
        { label: 'Table size', value: fmtSize(t.TableSizeBytes) },
        { label: 'Encryption', value: t.SSEDescription?.SSEType === 'KMS' ? 'AWS KMS key' : 'Owned by Amazon DynamoDB' },
        { label: 'ARN', value: t.TableArn }
      ]}
      remove={(t) => aws('dynamodb', 'DeleteTable', { TableName: t.TableName })}
      nameOf={(t) => t.TableName}
      afterDelete="#/dynamodb"
      what="table"
      deleteWarning={(t) => (t.DeletionProtectionEnabled ? 'Deletion protection is on: turn it off under Additional settings first.' : 'All items are deleted.')}
      tabs={(t, reload) => [
        { id: 'items', label: 'Explore items', content: <Explorer table={t} /> },
        { id: 'idx', label: 'Indexes', content: <Indexes t={t} reload={reload} /> },
        { id: 'backups', label: 'Backups', content: <Backups t={t} /> },
        { id: 'global', label: 'Global tables', content: <GlobalTables t={t} reload={reload} /> },
        { id: 'settings', label: 'Additional settings', content: <Settings t={t} reload={reload} /> }
      ]}
    />
  )
}

// ================================================================ PARTIQL
function PartiQL() {
  const notify = useNotify()
  const [stmt, setStmt] = useState('SELECT * FROM "Orders" WHERE customerId = \'c1\'')
  const [res, setRes] = useState(null)
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="SQL-compatible queries against DynamoDB. A SELECT without a key condition becomes a full scan.">PartiQL editor</Header>
      <Container>
        <SpaceBetween size="s">
          <div className="policy-json"><Textarea value={stmt} onChange={({ detail }) => setStmt(detail.value)} rows={5} spellcheck={false} /></div>
          <Button variant="primary" onClick={async () => { try { setRes(await aws('dynamodb', 'ExecuteStatement', { Statement: stmt })) } catch (e) { notify('error', `${e.name}: ${e.message}`) } }}>Run</Button>
        </SpaceBetween>
      </Container>
      {res && <Container header={<Header variant="h2" counter={`(${(res.Items || []).length})`}>Items returned</Header>}><Json value={(res.Items || []).map(itemObj)} /></Container>}
    </SpaceBetween>
  )
}

// ================================================================ registry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
export default {
  id: 'dynamodb',
  section: 'Database',
  group: 'DynamoDB',
  nav: [{ text: 'Tables', href: '#/dynamodb' }, { text: 'PartiQL editor', href: '#/dynamodb/partiql' }],
  home: { key: 'dynamodb', name: 'DDB', color: '#C925D1', href: '#/dynamodb' },
  routes: [
    r(/^\/dynamodb$/, () => <Tables />, '#/dynamodb', 'table', 'DynamoDB tables'),
    r(/^\/dynamodb\/create$/, () => <CreateTable />, '#/dynamodb', 'form', 'Create table'),
    r(/^\/dynamodb\/partiql$/, () => <PartiQL />, '#/dynamodb/partiql', 'default', 'PartiQL editor'),
    r(/^\/dynamodb\/table\/([^/]+)$/, (m) => <TableDetail name={dec(m[1])} />, '#/dynamodb', 'default', (m) => `DynamoDB ${dec(m[1])}`)
  ],
  tasks: [
    { title: 'Model data with keys and an index', sub: 'With DynamoDB · 5 mins', href: '#/dynamodb/create', check: async () => ((await aws('dynamodb', 'ListTables')).TableNames || []).length > 0 }
  ]
}
