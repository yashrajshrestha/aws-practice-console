// The rest of the real S3 console's left menu: Directory, Table and Vector buckets, Access Points,
// Multi-Region Access Points, Batch Operations, IAM Access Analyzer for S3, account Block Public Access,
// Storage Lens, plus pages for what the emulator does not have. Exports S3_NAV (the S3-only side menu).
// Paths use #/s3-... because #/s3/<name> is a bucket.
import React, { useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Badge from '@cloudscape-design/components/badge'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import Alert from '@cloudscape-design/components/alert'
import Table from '@cloudscape-design/components/table'
import Toggle from '@cloudscape-design/components/toggle'
import Input from '@cloudscape-design/components/input'
import Textarea from '@cloudscape-design/components/textarea'
import FormField from '@cloudscape-design/components/form-field'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import ContentLayout from '@cloudscape-design/components/content-layout'
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs'
import { useHelp, useNotify } from '../shell.jsx'
import { aws, fmtDate, arnTail, State, ResourceTable, CreateForm, DetailPage, SubTable, useData, crumbs } from '../lib/kit.jsx'

const ACCOUNT = '000000000000'
const errText = (e) => `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
const S3 = ['Amazon S3', '#/s3']
const enc = encodeURIComponent
const dec = decodeURIComponent
const NEW = <Badge color="green">New</Badge>
const buckets = async () => ((await aws('s3', 'ListBuckets')).Buckets || []).map((b) => ({ value: b.Name, label: b.Name }))

// ---------------------------------------------------------------- side navigation (S3 only)
export const S3_NAV = [
  { type: 'link', text: 'General purpose buckets', href: '#/s3' },
  { type: 'link', text: 'Directory buckets', href: '#/s3-directory' },
  { type: 'link', text: 'Table buckets', href: '#/s3-tables' },
  { type: 'link', text: 'Vector buckets', href: '#/s3-vectors', info: NEW },
  { type: 'link', text: 'Access Grants', href: '#/s3-access-grants' },
  { type: 'link', text: 'Access Points', href: '#/s3-access-points' },
  { type: 'link', text: 'Object Lambda Access Points', href: '#/s3-object-lambda' },
  { type: 'link', text: 'Multi-Region Access Points', href: '#/s3-mrap' },
  { type: 'link', text: 'Batch Operations', href: '#/s3-batch' },
  { type: 'link', text: 'IAM Access Analyzer for S3', href: '#/s3-access-analyzer' },
  { type: 'divider' },
  { type: 'link', text: 'Block Public Access settings for this account', href: '#/s3-block-public-access' },
  { type: 'divider' },
  { type: 'section', text: 'Storage Lens', items: [
    { type: 'link', text: 'Dashboards', href: '#/s3-lens' },
    { type: 'link', text: 'Storage Lens groups', href: '#/s3-lens-groups' },
    { type: 'link', text: 'AWS Organizations settings', href: '#/s3-lens-org' }
  ] },
  { type: 'divider' },
  { type: 'link', text: 'Feature spotlight', href: '#/s3-spotlight' },
  { type: 'divider' },
  { type: 'link', text: 'All services', href: '#/' }
]

function NotHere({ title, what, lesson }) {
  return (
    <ContentLayout header={<Header variant="h1" description={what}>{title}</Header>}>
      <Alert type="info" header={`${title} is not in the local emulator`}>{lesson}</Alert>
    </ContentLayout>
  )
}

// ---------------------------------------------------------------- Directory buckets
function DirectoryBuckets() {
  return (
    <SpaceBetween size="l">
      <ResourceTable
        title="Directory buckets" description="S3 Express One Zone: single-digit millisecond storage in one Availability Zone." selection={null}
        help={{ title: 'Exam notes: S3 Express One Zone', body: <div><ul><li><b>Directory buckets</b> hold data in <b>one Availability Zone</b> for consistent single-digit millisecond latency, up to 10x faster than S3 Standard.</li><li>Use next to compute in the same AZ: ML training, analytics, HPC scratch data. Not for data that must survive an AZ loss.</li><li>Name format: <code>name--use1-az4--x-s3</code> (the zone ID is part of the name).</li></ul></div> }}
        load={async () => (await aws('s3', 'ListDirectoryBuckets')).Buckets || []}
        trackBy="Name" nameOf={(b) => b.Name}
        emptyText="No directory buckets."
        columns={[{ id: 'n', header: 'Name', cell: (b) => b.Name }, { id: 'c', header: 'Created', cell: (b) => fmtDate(b.CreationDate) }]}
      />
      <Alert type="info" header="Creating directory buckets">The SDK sends directory-bucket requests to a separate S3 Express endpoint that the local emulator does not serve, so this console lists them but cannot create them.</Alert>
    </SpaceBetween>
  )
}

// ---------------------------------------------------------------- Table buckets (S3 Tables, Apache Iceberg)
const tablesNotes = { title: 'Exam notes: S3 Tables', body: <div><ul><li><b>Table buckets</b> store tabular data as <b>Apache Iceberg</b> tables, managed by S3 (compaction, snapshot clean-up) for faster queries.</li><li>Organised as table bucket → <b>namespace</b> → table. Query with Athena, Redshift, EMR, Spark through the AWS Glue Data Catalog integration.</li><li>Compared with plain Parquet files in a general purpose bucket: higher query throughput and no maintenance jobs to run.</li></ul></div> }

function TableBuckets() {
  return (
    <ResourceTable
      title="Table buckets" description="Buckets for Apache Iceberg tables." help={tablesNotes}
      load={async () => (await aws('s3tables', 'ListTableBuckets', {})).tableBuckets || []}
      trackBy="arn" nameOf={(b) => b.name} what="table bucket" createHref="#/s3-tables/create" createText="Create table bucket"
      deleteWarning="A table bucket must have no tables or namespaces before it can be deleted."
      remove={(b) => aws('s3tables', 'DeleteTableBucket', { tableBucketARN: b.arn })}
      columns={[{ id: 'n', header: 'Name', cell: (b) => <Link href={`#/s3-tables/b/${enc(b.arn)}`}>{b.name}</Link> }, { id: 'a', header: 'ARN', cell: (b) => b.arn }, { id: 'c', header: 'Created', cell: (b) => fmtDate(b.createdAt) }]}
    />
  )
}

function CreateTableBucket() {
  return (
    <CreateForm
      crumbs={crumbs(S3, ['Table buckets', '#/s3-tables'], ['Create', '#/s3-tables/create'])} title="Create table bucket" help={tablesNotes}
      sections={[{ title: 'General configuration', fields: [{ id: 'name', label: 'Table bucket name', required: true, placeholder: 'yeti-analytics', validate: (v) => (/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(v) ? '' : '3-63 lowercase letters, numbers and hyphens.') }] }]}
      submitText="Create table bucket"
      onSubmit={async (v) => { const x = await aws('s3tables', 'CreateTableBucket', { name: v.name }); return `#/s3-tables/b/${enc(x.arn)}` }}
    />
  )
}

function TableBucketPage({ arn }) {
  const notify = useNotify()
  const [ns, setNs] = useState('sales')
  const [table, setTable] = useState('orders')
  return (
    <DetailPage
      crumbs={crumbs(S3, ['Table buckets', '#/s3-tables'], [arnTail(arn), `#/s3-tables/b/${enc(arn)}`])} help={tablesNotes}
      load={async () => {
        const [b, n, t] = await Promise.all([aws('s3tables', 'GetTableBucket', { tableBucketARN: arn }), aws('s3tables', 'ListNamespaces', { tableBucketARN: arn }), aws('s3tables', 'ListTables', { tableBucketARN: arn })])
        return { ...b, namespaces: n.namespaces || [], tables: t.tables || [] }
      }}
      title={(b) => b.name} summary={(b) => [{ label: 'ARN', value: b.arn }, { label: 'Namespaces', value: b.namespaces.length }, { label: 'Tables', value: b.tables.length }, { label: 'Created', value: fmtDate(b.createdAt) }]}
      remove={() => aws('s3tables', 'DeleteTableBucket', { tableBucketARN: arn })} nameOf={(b) => b.name} afterDelete="#/s3-tables" what="table bucket"
      tabs={(b, reload) => [{
        id: 'tables', label: 'Tables',
        content: (
          <SpaceBetween size="l">
            <Container header={<Header variant="h2" description="A namespace groups tables, like a database schema." actions={<Button onClick={async () => { try { if (!b.namespaces.some((x) => x.namespace?.[0] === ns)) await aws('s3tables', 'CreateNamespace', { tableBucketARN: arn, namespace: [ns] }); await aws('s3tables', 'CreateTable', { tableBucketARN: arn, namespace: ns, name: table, format: 'ICEBERG' }); notify('success', `Iceberg table ${ns}.${table} created.`); reload() } catch (e) { notify('error', errText(e)) } }}>Create table</Button>}>Create an Iceberg table</Header>}>
              <ColumnLayout columns={2}><FormField label="Namespace"><Input value={ns} onChange={({ detail }) => setNs(detail.value)} /></FormField><FormField label="Table name"><Input value={table} onChange={({ detail }) => setTable(detail.value)} /></FormField></ColumnLayout>
            </Container>
            <SubTable title="Tables" items={b.tables} trackBy="tableARN" columns={[{ id: 'ns', header: 'Namespace', cell: (t) => (t.namespace || []).join('.') }, { id: 'n', header: 'Table', cell: (t) => t.name }, { id: 't', header: 'Type', cell: (t) => t.type }, { id: 'c', header: 'Created', cell: (t) => fmtDate(t.createdAt) }, { id: 'd', header: '', cell: (t) => <Button variant="inline-link" onClick={async () => { try { await aws('s3tables', 'DeleteTable', { tableBucketARN: arn, namespace: t.namespace[0], name: t.name }); reload() } catch (e) { notify('error', errText(e)) } }}>Delete</Button> }]} />
          </SpaceBetween>
        )
      }]}
    />
  )
}

// ---------------------------------------------------------------- Vector buckets (S3 Vectors)
const vecNotes = { title: 'Exam notes: S3 Vectors', body: <div><ul><li><b>Vector buckets</b> store embeddings in <b>vector indexes</b> and answer <b>similarity queries</b> (nearest neighbours) at low cost.</li><li>Use for RAG and semantic search, for example as the vector store behind <b>Bedrock Knowledge Bases</b>; move hot indexes to OpenSearch when you need very high query rates.</li><li>Each index has a fixed <b>dimension</b> and a <b>distance metric</b> (cosine or euclidean); vectors can carry metadata for filtering.</li></ul></div> }

function VectorBuckets() {
  return (
    <ResourceTable
      title="Vector buckets" description="Storage for vector embeddings with similarity search." help={vecNotes}
      load={async () => (await aws('s3vectors', 'ListVectorBuckets', {})).vectorBuckets || []}
      trackBy="vectorBucketArn" nameOf={(b) => b.vectorBucketName} what="vector bucket" createHref="#/s3-vectors/create" createText="Create vector bucket"
      deleteWarning="Delete its indexes first."
      remove={(b) => aws('s3vectors', 'DeleteVectorBucket', { vectorBucketName: b.vectorBucketName })}
      columns={[{ id: 'n', header: 'Name', cell: (b) => <Link href={`#/s3-vectors/b/${enc(b.vectorBucketName)}`}>{b.vectorBucketName}</Link> }, { id: 'a', header: 'ARN', cell: (b) => b.vectorBucketArn }, { id: 'c', header: 'Created', cell: (b) => fmtDate(b.creationTime) }]}
    />
  )
}

function CreateVectorBucket() {
  return (
    <CreateForm
      crumbs={crumbs(S3, ['Vector buckets', '#/s3-vectors'], ['Create', '#/s3-vectors/create'])} title="Create vector bucket" help={vecNotes}
      sections={[{ title: 'General configuration', fields: [{ id: 'name', label: 'Vector bucket name', required: true, placeholder: 'yeti-embeddings', validate: (v) => (/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(v) ? '' : '3-63 lowercase letters, numbers and hyphens.') }] }]}
      submitText="Create vector bucket"
      onSubmit={async (v) => { await aws('s3vectors', 'CreateVectorBucket', { vectorBucketName: v.name }); return `#/s3-vectors/b/${enc(v.name)}` }}
    />
  )
}

// Tiny bag-of-letters "embedding" so the lab works without a model: 4 numbers per text.
const embed = (text) => { const t = text.toLowerCase(); const f = (re) => (t.match(re) || []).length; const v = [f(/[aeiou]/g), f(/[bcdfgh]/g), f(/[jklmnp]/g), f(/[qrstvwxyz]/g)]; const n = Math.hypot(...v) || 1; return v.map((x) => x / n) }

function VectorBucketPage({ name }) {
  const notify = useNotify()
  const [doc, setDoc] = useState('Everest Base Camp trek, 14 days')
  const [query, setQuery] = useState('base camp hike')
  const [hits, setHits] = useState(null)
  return (
    <DetailPage
      crumbs={crumbs(S3, ['Vector buckets', '#/s3-vectors'], [name, `#/s3-vectors/b/${enc(name)}`])} help={vecNotes}
      load={async () => ({ name, indexes: (await aws('s3vectors', 'ListIndexes', { vectorBucketName: name })).indexes || [] })}
      title={() => name} summary={(b) => [{ label: 'Indexes', value: b.indexes.length }, { label: 'Bucket', value: name }]}
      remove={() => aws('s3vectors', 'DeleteVectorBucket', { vectorBucketName: name })} nameOf={() => name} afterDelete="#/s3-vectors" what="vector bucket"
      tabs={(b, reload) => [{
        id: 'lab', label: 'Indexes and search',
        content: (
          <SpaceBetween size="l">
            <Alert type="info">Practice only: texts are turned into 4-number vectors with a simple letter count, not a real embedding model (that would be Bedrock Titan Embeddings). The storage and nearest-neighbour search are the emulator's.</Alert>
            <SubTable
              title="Vector indexes" items={b.indexes} trackBy="indexName"
              actions={<Button disabled={b.indexes.some((i) => i.indexName === 'docs')} onClick={async () => { try { await aws('s3vectors', 'CreateIndex', { vectorBucketName: name, indexName: 'docs', dataType: 'float32', dimension: 4, distanceMetric: 'cosine' }); reload() } catch (e) { notify('error', errText(e)) } }}>Create index "docs" (4 dims, cosine)</Button>}
              columns={[{ id: 'n', header: 'Index', cell: (i) => i.indexName }, { id: 'c', header: 'Created', cell: (i) => fmtDate(i.creationTime) }, { id: 'd', header: '', cell: (i) => <Button variant="inline-link" onClick={async () => { try { await aws('s3vectors', 'DeleteIndex', { vectorBucketName: name, indexName: i.indexName }); reload() } catch (e) { notify('error', errText(e)) } }}>Delete</Button> }]}
            />
            {b.indexes.some((i) => i.indexName === 'docs') && (
              <ColumnLayout columns={2}>
                <Container header={<Header variant="h3" actions={<Button onClick={async () => { try { await aws('s3vectors', 'PutVectors', { vectorBucketName: name, indexName: 'docs', vectors: [{ key: doc.slice(0, 60), data: { float32: embed(doc) }, metadata: { text: doc } }] }); notify('success', 'Vector stored.') } catch (e) { notify('error', errText(e)) } }}>Put vector</Button>}>Store a text</Header>}>
                  <Textarea rows={2} value={doc} onChange={({ detail }) => setDoc(detail.value)} />
                </Container>
                <Container header={<Header variant="h3" actions={<Button variant="primary" onClick={async () => { try { setHits((await aws('s3vectors', 'QueryVectors', { vectorBucketName: name, indexName: 'docs', topK: 3, queryVector: { float32: embed(query) }, returnDistance: true, returnMetadata: true })).vectors || []) } catch (e) { notify('error', errText(e)) } }}>Query</Button>}>Find the nearest</Header>}>
                  <SpaceBetween size="s">
                    <Input value={query} onChange={({ detail }) => setQuery(detail.value)} />
                    {hits && <Table variant="embedded" items={hits} trackBy="key" columnDefinitions={[{ id: 'k', header: 'Key', cell: (h) => h.key }, { id: 'd', header: 'Distance', cell: (h) => h.distance?.toFixed(4) }]} empty={<Box>No vectors yet</Box>} />}
                  </SpaceBetween>
                </Container>
              </ColumnLayout>
            )}
          </SpaceBetween>
        )
      }]}
    />
  )
}

// ---------------------------------------------------------------- Access Points
const apNotes = { title: 'Exam notes: S3 Access Points', body: <div><ul><li>Named network endpoints on one bucket, each with its <b>own access point policy</b>. Split one huge bucket policy into one access point per team or app.</li><li><b>VPC-only access points</b> accept requests only from one VPC (through a gateway or interface endpoint).</li><li>The bucket policy can delegate: allow everything that comes through the account's access points.</li></ul></div> }

function AccessPoints() {
  return (
    <ResourceTable
      title="Access Points" description="Named endpoints with their own policy, attached to one bucket." help={apNotes}
      load={async () => (await aws('s3control', 'ListAccessPoints', { AccountId: ACCOUNT })).AccessPointList || []}
      trackBy="Name" nameOf={(a) => a.Name} what="access point" createHref="#/s3-access-points/create" createText="Create access point"
      remove={(a) => aws('s3control', 'DeleteAccessPoint', { AccountId: ACCOUNT, Name: a.Name })}
      columns={[{ id: 'n', header: 'Name', cell: (a) => a.Name }, { id: 'b', header: 'Bucket', cell: (a) => <Link href={`#/s3/${enc(a.Bucket)}`}>{a.Bucket}</Link> }, { id: 'o', header: 'Network origin', cell: (a) => (a.NetworkOrigin === 'VPC' ? `VPC (${a.VpcConfiguration?.VpcId})` : 'Internet') }, { id: 'al', header: 'Alias', cell: (a) => a.Alias || '-' }]}
    />
  )
}

function CreateAccessPoint() {
  return (
    <CreateForm
      crumbs={crumbs(S3, ['Access Points', '#/s3-access-points'], ['Create', '#/s3-access-points/create'])} title="Create access point" help={apNotes}
      sections={[{ title: 'Properties', fields: [
        { id: 'name', label: 'Access point name', required: true, placeholder: 'analytics-team', validate: (v) => (/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(v) ? '' : '3-50 lowercase letters, numbers and hyphens.') },
        { id: 'bucket', label: 'Bucket', type: 'select', required: true, loadOptions: buckets },
        { id: 'origin', label: 'Network origin', type: 'radio', default: 'Internet', options: [{ value: 'Internet', label: 'Internet' }, { value: 'VPC', label: 'Virtual private cloud (VPC)', description: 'Only requests from this VPC.' }] },
        { id: 'vpc', label: 'VPC', type: 'select', showIf: (v) => v.origin === 'VPC', loadOptions: async () => ((await aws('ec2', 'DescribeVpcs')).Vpcs || []).map((x) => ({ value: x.VpcId, label: x.VpcId })) },
        { id: 'policy', label: 'Access point policy (optional)', type: 'code', rows: 8, placeholder: '{ "Version": "2012-10-17", "Statement": [...] }' }
      ] }]}
      submitText="Create access point"
      onSubmit={async (v) => {
        await aws('s3control', 'CreateAccessPoint', { AccountId: ACCOUNT, Name: v.name, Bucket: v.bucket, ...(v.origin === 'VPC' && v.vpc ? { VpcConfiguration: { VpcId: v.vpc } } : {}) })
        if (v.policy?.trim()) await aws('s3control', 'PutAccessPointPolicy', { AccountId: ACCOUNT, Name: v.name, Policy: v.policy })
        return '#/s3-access-points'
      }}
    />
  )
}

// ---------------------------------------------------------------- Multi-Region Access Points
const mrapNotes = { title: 'Exam notes: Multi-Region Access Points', body: <div><ul><li>One global endpoint in front of buckets in several Regions. Requests go to the <b>closest</b> bucket over the AWS network (Global Accelerator underneath).</li><li>Pair with <b>Cross-Region Replication</b> to keep the buckets in sync; failover controls route traffic active/passive.</li><li>Control-plane requests for MRAPs go to us-west-2 in real AWS.</li></ul></div> }

function Mraps() {
  return (
    <ResourceTable
      title="Multi-Region Access Points" description="One global endpoint for buckets in several Regions." help={mrapNotes}
      load={async () => (await aws('s3control', 'ListMultiRegionAccessPoints', { AccountId: ACCOUNT })).AccessPoints || []}
      trackBy="Name" nameOf={(a) => a.Name} what="Multi-Region Access Point" createHref="#/s3-mrap/create" createText="Create Multi-Region Access Point"
      remove={(a) => aws('s3control', 'DeleteMultiRegionAccessPoint', { AccountId: ACCOUNT, ClientToken: `del-${Date.now()}`, Details: { Name: a.Name } })}
      columns={[{ id: 'n', header: 'Name', cell: (a) => a.Name }, { id: 'al', header: 'Alias', cell: (a) => a.Alias }, { id: 's', header: 'Status', cell: (a) => <State value={a.Status} /> }, { id: 'r', header: 'Buckets', cell: (a) => (a.Regions || []).map((x) => `${x.Bucket}${x.Region ? ` (${x.Region})` : ''}`).join(', ') }, { id: 'c', header: 'Created', cell: (a) => fmtDate(a.CreatedAt) }]}
    />
  )
}

function CreateMrap() {
  return (
    <CreateForm
      crumbs={crumbs(S3, ['Multi-Region Access Points', '#/s3-mrap'], ['Create', '#/s3-mrap/create'])} title="Create Multi-Region Access Point" help={mrapNotes}
      sections={[{ title: 'Details', fields: [
        { id: 'name', label: 'Name', required: true, placeholder: 'yeti-global' },
        { id: 'buckets', label: 'Buckets', type: 'multiselect', required: true, loadOptions: buckets, description: 'In real AWS, pick buckets in different Regions.' }
      ] }]}
      submitText="Create"
      onSubmit={async (v) => { await aws('s3control', 'CreateMultiRegionAccessPoint', { AccountId: ACCOUNT, ClientToken: `mrap-${Date.now()}`, Details: { Name: v.name, Regions: v.buckets.map((b) => ({ Bucket: b })) } }); return '#/s3-mrap' }}
    />
  )
}

// ---------------------------------------------------------------- Batch Operations
function BatchOps() {
  return (
    <ResourceTable
      title="Batch Operations jobs" description="Run one action on billions of objects: copy, tag, restore, invoke Lambda." selection={null}
      help={{ title: 'Exam notes: S3 Batch Operations', body: <div><ul><li>Takes a <b>manifest</b> (an S3 Inventory report or a CSV) and runs one operation on every object: copy, replace tags or ACLs, restore from Glacier, invoke Lambda, <b>Batch Replication</b> of existing objects.</li><li>Tracks progress, retries, and writes a completion report. Needs a role trusted by batchoperations.s3.amazonaws.com.</li><li>"Encrypt all existing unencrypted objects" → S3 Inventory + Batch Operations copy in place.</li></ul></div> }}
      load={async () => (await aws('s3control', 'ListJobs', { AccountId: ACCOUNT })).Jobs || []}
      trackBy="JobId" nameOf={(j) => j.JobId}
      emptyText="No jobs. A job needs a manifest (an S3 Inventory report or CSV) and a role for batchoperations.s3.amazonaws.com."
      columns={[{ id: 'i', header: 'Job ID', cell: (j) => j.JobId }, { id: 'o', header: 'Operation', cell: (j) => j.Operation }, { id: 's', header: 'Status', cell: (j) => <State value={j.Status} /> }, { id: 'p', header: 'Progress', cell: (j) => `${j.ProgressSummary?.NumberOfTasksSucceeded ?? 0} / ${j.ProgressSummary?.TotalNumberOfTasks ?? 0}` }, { id: 'c', header: 'Created', cell: (j) => fmtDate(j.CreationTime) }]}
    />
  )
}

// ---------------------------------------------------------------- IAM Access Analyzer for S3
function AccessAnalyzer() {
  const notify = useNotify()
  useHelp('Exam notes: IAM Access Analyzer for S3', <div><ul><li>Finds buckets that are <b>public</b> or <b>shared with other accounts</b> through bucket policies, ACLs or access points, using automated reasoning.</li><li>Needs an <b>analyzer</b> with the account (or Organization) as its zone of trust.</li><li>Also: policy validation and generating least-privilege policies from CloudTrail activity.</li></ul></div>)
  const { data, reload } = useData(async () => {
    const analyzers = (await aws('accessanalyzer', 'ListAnalyzers', {})).analyzers || []
    const a = analyzers.find((x) => x.status === 'ACTIVE') || analyzers[0]
    const findings = a ? ((await aws('accessanalyzer', 'ListFindings', { analyzerArn: a.arn, filter: { resourceType: { eq: ['AWS::S3::Bucket'] } } }).catch(() => ({}))).findings || []) : []
    return { a, findings }
  })
  if (!data) return null
  return (
    <ContentLayout header={<Header variant="h1" description="Buckets that are public or shared outside this account.">IAM Access Analyzer for S3</Header>}>
      <SpaceBetween size="l">
        {!data.a ? (
          <Alert type="info" header="No analyzer in this Region" action={<Button variant="primary" onClick={async () => { try { await aws('accessanalyzer', 'CreateAnalyzer', { analyzerName: 'account-analyzer', type: 'ACCOUNT' }); notify('success', 'Analyzer created.'); reload() } catch (e) { notify('error', errText(e)) } }}>Create analyzer</Button>}>
            Access Analyzer needs an analyzer whose zone of trust is this account.
          </Alert>
        ) : (
          <Container header={<Header variant="h2" actions={<Button iconName="refresh" ariaLabel="Refresh" onClick={reload} />}>Analyzer</Header>}>
            <KeyValuePairs columns={3} items={[{ label: 'Name', value: data.a.name }, { label: 'Zone of trust', value: data.a.type === 'ACCOUNT' ? 'This account' : 'Organization' }, { label: 'Status', value: <State value={data.a.status} /> }]} />
          </Container>
        )}
        <Table
          header={<Header counter={`(${data.findings.length})`} description="Each finding is a bucket that someone outside the zone of trust can reach.">Buckets with public or shared access</Header>}
          items={data.findings} trackBy="id"
          columnDefinitions={[{ id: 'r', header: 'Bucket', cell: (f) => arnTail(f.resource) }, { id: 's', header: 'Status', cell: (f) => <State value={f.status} /> }, { id: 'p', header: 'Shared through', cell: (f) => (f.isPublic ? 'Public' : Object.keys(f.principal || {}).join(', ') || '-') }, { id: 'a', header: 'Access', cell: (f) => (f.action || []).join(', ') }]}
          empty={<Box textAlign="center" color="text-body-secondary">No buckets are public or shared outside this account.</Box>}
        />
      </SpaceBetween>
    </ContentLayout>
  )
}

// ---------------------------------------------------------------- Account Block Public Access
const BPA_KEYS = [
  ['BlockPublicAcls', 'Block public access granted through new ACLs'],
  ['IgnorePublicAcls', 'Block public access granted through any ACLs'],
  ['BlockPublicPolicy', 'Block public access granted through new public bucket or access point policies'],
  ['RestrictPublicBuckets', 'Block public and cross-account access through any public bucket or access point policies']
]

function AccountBpa() {
  const notify = useNotify()
  useHelp('Exam notes: Block Public Access', <div><ul><li>Four switches at <b>account</b> level override every bucket: if the account blocks public policies, no bucket in it can be made public.</li><li>New buckets block public access by default (since 2023). Turn on all four at account level unless you host a public website from S3 (use CloudFront with OAC instead).</li><li>An <b>SCP</b> can stop anyone from turning it off (deny s3:PutAccountPublicAccessBlock).</li></ul></div>)
  const { data, reload } = useData(async () => (await aws('s3control', 'GetPublicAccessBlock', { AccountId: ACCOUNT }).catch((e) => (/NoSuchPublicAccessBlock/.test(e.name + e.message) ? {} : Promise.reject(e)))).PublicAccessBlockConfiguration || {})
  const [edit, setEdit] = useState(null)
  if (!data) return null
  const cur = edit || data
  const all = BPA_KEYS.every(([k]) => cur[k])
  return (
    <ContentLayout header={<Header variant="h1" description="Applies to every bucket and access point in this account, now and in the future.">Block Public Access settings for this account</Header>}>
      <Container header={<Header variant="h2" actions={edit ? <SpaceBetween direction="horizontal" size="xs"><Button variant="link" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={async () => { try { await aws('s3control', 'PutPublicAccessBlock', { AccountId: ACCOUNT, PublicAccessBlockConfiguration: Object.fromEntries(BPA_KEYS.map(([k]) => [k, !!edit[k]])) }); notify('success', 'Account Block Public Access saved.'); setEdit(null); reload() } catch (e) { notify('error', errText(e)) } }}>Save changes</Button></SpaceBetween> : <Button onClick={() => setEdit({ ...data })}>Edit</Button>}>Block all public access {all ? <Badge color="green">On</Badge> : <Badge color="red">Off</Badge>}</Header>}>
        <SpaceBetween size="m">
          {edit && <Toggle checked={all} onChange={({ detail }) => setEdit(Object.fromEntries(BPA_KEYS.map(([k]) => [k, detail.checked])))}><b>Block all public access</b></Toggle>}
          {BPA_KEYS.map(([k, label]) => (
            <div key={k} style={{ paddingLeft: 20 }}>
              {edit ? <Toggle checked={!!edit[k]} onChange={({ detail }) => setEdit({ ...edit, [k]: detail.checked })}>{label}</Toggle> : <Box>{cur[k] ? <Badge color="green">On</Badge> : <Badge>Off</Badge>} {label}</Box>}
            </div>
          ))}
        </SpaceBetween>
      </Container>
    </ContentLayout>
  )
}

// ---------------------------------------------------------------- Storage Lens
const lensNotes = { title: 'Exam notes: S3 Storage Lens', body: <div><ul><li>Organization-wide <b>usage and activity metrics</b> for S3: total bytes, object counts, growth, % unencrypted, % without lifecycle rules, incomplete multipart uploads…</li><li>A <b>default dashboard</b> is free (28 metrics, 14 days). <b>Advanced metrics</b> add activity, prefix-level detail and 15-month history for a fee; can publish to CloudWatch.</li><li>Use it to find cost savings (old versions, incomplete uploads) and data-protection gaps.</li></ul></div> }

function LensDashboards() {
  return (
    <ResourceTable
      title="Storage Lens dashboards" description="Usage and activity metrics across buckets." help={lensNotes}
      load={async () => (await aws('s3control', 'ListStorageLensConfigurations', { AccountId: ACCOUNT })).StorageLensConfigurationList || []}
      trackBy="Id" nameOf={(d) => d.Id} what="dashboard" createHref="#/s3-lens/create" createText="Create dashboard"
      remove={(d) => aws('s3control', 'DeleteStorageLensConfiguration', { AccountId: ACCOUNT, ConfigId: d.Id })}
      columns={[{ id: 'n', header: 'Dashboard name', cell: (d) => d.Id }, { id: 's', header: 'Status', cell: (d) => (d.IsEnabled ? <State value="Enabled" /> : <State value="Disabled" />) }, { id: 'r', header: 'Home Region', cell: (d) => d.HomeRegion || 'us-east-1' }]}
    />
  )
}

function CreateLens() {
  return (
    <CreateForm
      crumbs={crumbs(S3, ['Storage Lens', '#/s3-lens'], ['Create', '#/s3-lens/create'])} title="Create Storage Lens dashboard" help={lensNotes}
      sections={[{ title: 'Dashboard', fields: [
        { id: 'id', label: 'Dashboard name', required: true, placeholder: 'yeti-storage', validate: (v) => (/^[a-zA-Z0-9_.-]{1,64}$/.test(v) ? '' : 'Letters, numbers, . _ and -.') },
        { id: 'adv', label: 'Advanced metrics and recommendations', type: 'toggle', default: false, toggleText: (on) => (on ? 'On (activity, prefixes, 15 months; paid in real AWS)' : 'Free metrics only') }
      ] }]}
      submitText="Create dashboard"
      onSubmit={async (v) => {
        await aws('s3control', 'PutStorageLensConfiguration', { AccountId: ACCOUNT, ConfigId: v.id, StorageLensConfiguration: { Id: v.id, IsEnabled: true, AccountLevel: { ...(v.adv ? { ActivityMetrics: { IsEnabled: true }, AdvancedCostOptimizationMetrics: { IsEnabled: true } } : {}), BucketLevel: v.adv ? { ActivityMetrics: { IsEnabled: true }, PrefixLevel: { StorageMetrics: { IsEnabled: true } } } : {} } } })
        return '#/s3-lens'
      }}
    />
  )
}

// ---------------------------------------------------------------- Feature spotlight
function Spotlight() {
  const items = [
    ['S3 Vectors', 'Vector buckets and indexes for embeddings and similarity search; a low-cost vector store for Bedrock Knowledge Bases.', '#/s3-vectors'],
    ['S3 Tables', 'Table buckets for Apache Iceberg tables with automatic compaction; query with Athena and Spark.', '#/s3-tables'],
    ['S3 Express One Zone', 'Directory buckets with single-digit millisecond latency in one Availability Zone.', '#/s3-directory'],
    ['S3 Metadata', 'Queryable metadata tables of your objects, kept in a table bucket.', '#/s3-tables'],
    ['Conditional writes', 'If-None-Match / If-Match on PutObject to stop overwriting objects another writer changed.', '#/s3'],
    ['Default data integrity protections', 'New checksums (CRC64NVME) are added to uploads automatically.', '#/s3']
  ]
  return (
    <ContentLayout header={<Header variant="h1" description="Recent S3 features worth knowing.">Feature spotlight</Header>}>
      <ColumnLayout columns={3}>
        {items.map(([t, d, h]) => (
          <Container key={t} header={<Header variant="h3">{t}</Header>}><SpaceBetween size="s"><Box>{d}</Box><Link href={h}>Open</Link></SpaceBetween></Container>
        ))}
      </ColumnLayout>
    </ContentLayout>
  )
}

// ---------------------------------------------------------------- registry (routes only; the S3 menu is S3_NAV)
export default {
  id: 's3-more',
  nav: [],
  routes: [
    r(/^\/s3-directory$/, () => <DirectoryBuckets />, '#/s3-directory', 'table', 'Directory buckets'),
    r(/^\/s3-tables$/, () => <TableBuckets />, '#/s3-tables', 'table', 'Table buckets'),
    r(/^\/s3-tables\/create$/, () => <CreateTableBucket />, '#/s3-tables', 'form', 'Create table bucket'),
    r(/^\/s3-tables\/b\/(.+)$/, (m) => <TableBucketPage arn={dec(m[1])} />, '#/s3-tables', 'default', 'Table bucket'),
    r(/^\/s3-vectors$/, () => <VectorBuckets />, '#/s3-vectors', 'table', 'Vector buckets'),
    r(/^\/s3-vectors\/create$/, () => <CreateVectorBucket />, '#/s3-vectors', 'form', 'Create vector bucket'),
    r(/^\/s3-vectors\/b\/([^/]+)$/, (m) => <VectorBucketPage name={dec(m[1])} />, '#/s3-vectors', 'default', (m) => `Vector bucket ${dec(m[1])}`),
    r(/^\/s3-access-grants$/, () => <NotHere title="Access Grants" what="Map identities from your directory (IAM Identity Center, Entra ID) to S3 prefixes." lesson="S3 Access Grants gives directory users and groups access to S3 locations without writing bucket policies, and logs who accessed what in CloudTrail. The emulator scaffolds the API but does not implement it." />, '#/s3-access-grants', 'default', 'Access Grants'),
    r(/^\/s3-access-points$/, () => <AccessPoints />, '#/s3-access-points', 'table', 'Access Points'),
    r(/^\/s3-access-points\/create$/, () => <CreateAccessPoint />, '#/s3-access-points', 'form', 'Create access point'),
    r(/^\/s3-object-lambda$/, () => <NotHere title="Object Lambda Access Points" what="Change objects on the way out with a Lambda function (redact, resize, convert)." lesson="S3 Object Lambda runs your Lambda on GET requests through an Object Lambda Access Point: for example remove personal data before an analytics team reads a file. AWS closed it to new customers in 2025; the emulator does not implement it." />, '#/s3-object-lambda', 'default', 'Object Lambda Access Points'),
    r(/^\/s3-mrap$/, () => <Mraps />, '#/s3-mrap', 'table', 'Multi-Region Access Points'),
    r(/^\/s3-mrap\/create$/, () => <CreateMrap />, '#/s3-mrap', 'form', 'Create Multi-Region Access Point'),
    r(/^\/s3-batch$/, () => <BatchOps />, '#/s3-batch', 'table', 'Batch Operations'),
    r(/^\/s3-access-analyzer$/, () => <AccessAnalyzer />, '#/s3-access-analyzer', 'default', 'IAM Access Analyzer for S3'),
    r(/^\/s3-block-public-access$/, () => <AccountBpa />, '#/s3-block-public-access', 'default', 'Block Public Access (account)'),
    r(/^\/s3-lens$/, () => <LensDashboards />, '#/s3-lens', 'table', 'Storage Lens dashboards'),
    r(/^\/s3-lens\/create$/, () => <CreateLens />, '#/s3-lens', 'form', 'Create Storage Lens dashboard'),
    r(/^\/s3-lens-groups$/, () => <NotHere title="Storage Lens groups" what="Custom filters (prefix, tag, size, age) to aggregate Storage Lens metrics." lesson="Storage Lens groups let you see metrics for, say, all objects tagged project=yeti or older than 90 days. The emulator scaffolds the API but does not implement it." />, '#/s3-lens-groups', 'default', 'Storage Lens groups'),
    r(/^\/s3-lens-org$/, () => <NotHere title="AWS Organizations settings" what="Turn on Storage Lens across all accounts in an Organization." lesson="With trusted access, a delegated administrator can create Storage Lens dashboards for the whole Organization. The emulator has one account, so there is nothing to aggregate." />, '#/s3-lens-org', 'default', 'Storage Lens: Organizations settings'),
    r(/^\/s3-spotlight$/, () => <Spotlight />, '#/s3-spotlight', 'default', 'Feature spotlight')
  ]
}
