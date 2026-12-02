// Amazon S3 (complete): buckets, create bucket (2026 defaults), objects with versions, storage classes,
// presigned URLs, properties, permissions (Block Public Access, bucket policy, CORS), lifecycle, replication.
import React, { useEffect, useRef, useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import ButtonDropdown from '@cloudscape-design/components/button-dropdown'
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
import Checkbox from '@cloudscape-design/components/checkbox'
import Table from '@cloudscape-design/components/table'
import Modal from '@cloudscape-design/components/modal'
import Alert from '@cloudscape-design/components/alert'
import Badge from '@cloudscape-design/components/badge'
import TextFilter from '@cloudscape-design/components/text-filter'
import { useNotify } from '../shell.jsx'
import { aws, fmtDate, fmtSize, State, ResourceTable, DetailPage, CreateForm, SubTable, Json, crumbs } from '../lib/kit.jsx'

const base = (text, href) => crumbs(['Amazon S3', '#/s3'], [text, href])
const enc = encodeURIComponent
const dec = decodeURIComponent
const errText = (e) => `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`

const CLASSES = [
  { value: 'STANDARD', label: 'Standard', description: 'Frequent access. 3+ AZs.' },
  { value: 'INTELLIGENT_TIERING', label: 'Intelligent-Tiering', description: 'Unknown or changing access. Moves data between tiers automatically.' },
  { value: 'STANDARD_IA', label: 'Standard-IA', description: 'Infrequent access, millisecond retrieval. 30-day minimum.' },
  { value: 'ONEZONE_IA', label: 'One Zone-IA', description: 'Re-creatable infrequent data, one AZ only.' },
  { value: 'GLACIER_IR', label: 'Glacier Instant Retrieval', description: 'Archive accessed about once a quarter, millisecond retrieval.' },
  { value: 'GLACIER', label: 'Glacier Flexible Retrieval', description: 'Archive; minutes to hours to restore.' },
  { value: 'DEEP_ARCHIVE', label: 'Glacier Deep Archive', description: 'Cheapest; 12-48 hours to restore. 180-day minimum.' }
]
const classLabel = (c) => CLASSES.find((x) => x.value === (c || 'STANDARD'))?.label || c

const notes = {
  bucket: {
    title: 'Exam notes: S3 buckets',
    body: (
      <div>
        <ul>
          <li>New buckets (2023+): <b>Block Public Access on</b>, <b>ACLs disabled</b> (Bucket owner enforced), <b>SSE-S3 encryption</b> by default. Since April 2026, <b>SSE-C</b> is disabled by default on new buckets.</li>
          <li>Share content publicly with <b>CloudFront + Origin Access Control</b>, not a public bucket. Share one object for a while with a <b>presigned URL</b>.</li>
          <li>Encryption: SSE-S3 (AWS keys), SSE-KMS (audit in CloudTrail, key policies; turn on <b>Bucket Key</b> to cut KMS cost), DSSE-KMS (two layers), client-side.</li>
          <li>Force HTTPS: bucket policy denying <b>aws:SecureTransport = false</b>.</li>
          <li><b>Versioning</b> protects against overwrite and delete (delete adds a delete marker). Required for replication and Object Lock. <b>MFA Delete</b> adds protection.</li>
          <li><b>Object Lock</b> (WORM): Governance (special permission can override) or Compliance (nobody can, not even root). Plus Legal Hold.</li>
          <li>Replication: CRR (other Region: DR, latency, compliance) and SRR (same Region: log aggregation, prod-to-test). Only new objects; use Batch Replication for existing ones.</li>
          <li>Transfer Acceleration: uploads over CloudFront edge locations. Multipart upload: recommended above 100 MB, required above 5 GB.</li>
        </ul>
      </div>
    )
  },
  classes: {
    title: 'Exam notes: storage classes and lifecycle',
    body: (
      <div>
        <ul>
          {CLASSES.map((c) => <li key={c.value}><b>{c.label}</b>: {c.description}</li>)}
        </ul>
        <p>Lifecycle rules move objects to cheaper classes on a schedule and expire old objects or old versions. Use Intelligent-Tiering when you cannot predict access.</p>
      </div>
    )
  }
}

// ================================================================ BUCKETS
function Buckets() {
  return (
    <ResourceTable
      title="General purpose buckets"
      description="Buckets are containers for objects. Bucket names are unique across all of AWS."
      help={notes.bucket}
      load={async () => {
        const list = (await aws('s3', 'ListBuckets')).Buckets || []
        return Promise.all(list.map(async (b) => {
          const bpa = await aws('s3', 'GetPublicAccessBlock', { Bucket: b.Name }).then((r) => r.PublicAccessBlockConfiguration).catch(() => null)
          const pub = await aws('s3', 'GetBucketPolicyStatus', { Bucket: b.Name }).then((r) => r.PolicyStatus?.IsPublic).catch(() => false)
          const allOn = bpa && Object.values(bpa).every(Boolean)
          return { ...b, access: pub ? 'Public' : allOn ? 'Bucket and objects not public' : 'Objects can be public' }
        }))
      }}
      trackBy="Name"
      nameOf={(b) => b.Name}
      createHref="#/s3/create"
      createText="Create bucket"
      what="bucket"
      remove={(b) => aws('s3', 'DeleteBucket', { Bucket: b.Name })}
      deleteWarning="The bucket must be empty. Use Empty on the bucket page first (it also removes old versions)."
      columns={[
        { id: 'n', header: 'Name', cell: (b) => <Link href={`#/s3/${enc(b.Name)}`}>{b.Name}</Link> },
        { id: 'r', header: 'AWS Region', cell: () => 'US East (N. Virginia) us-east-1' },
        { id: 'a', header: 'Access', cell: (b) => (b.access === 'Public' ? <Badge color="red">Public</Badge> : b.access === 'Objects can be public' ? <Box color="text-status-warning">Objects can be public</Box> : b.access) },
        { id: 'c', header: 'Creation date', cell: (b) => fmtDate(b.CreationDate) }
      ]}
    />
  )
}

function CreateBucket() {
  return (
    <CreateForm
      crumbs={base('Buckets', '#/s3').concat({ text: 'Create bucket', href: '#/s3/create' })}
      title="Create bucket"
      description="General purpose bucket in US East (N. Virginia)."
      help={notes.bucket}
      sections={[
        { title: 'General configuration', fields: [
          { id: 'name', label: 'Bucket name', required: true, placeholder: 'my-company-reports-2026', validate: (v) => (/^(?!xn--)(?!.*\.\.)[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(v) && !/^\d+\.\d+\.\d+\.\d+$/.test(v) ? '' : '3-63 lowercase letters, numbers, dots and hyphens; start and end with a letter or number; not an IP address.'), description: 'Must be unique across all AWS accounts in the partition.' }
        ] },
        { title: 'Object Ownership', fields: [
          { id: 'own', label: 'Object Ownership', type: 'tiles', default: 'BucketOwnerEnforced', options: [
            { value: 'BucketOwnerEnforced', label: 'ACLs disabled (recommended)', description: 'You own every object. Access is controlled only by policies.' },
            { value: 'ObjectWriter', label: 'ACLs enabled', description: 'Objects can be owned by other accounts; ACLs grant access. Legacy.' }
          ] }
        ] },
        { title: 'Block Public Access settings for this bucket', fields: [
          { id: 'bpa', label: 'Block all public access', type: 'toggle', default: true, toggleText: (on) => (on ? 'On: all four settings (recommended)' : 'Off: objects could become public') }
        ] },
        { title: 'Bucket Versioning', fields: [
          { id: 'ver', label: 'Bucket Versioning', type: 'radio', default: 'off', options: [{ value: 'off', label: 'Disable' }, { value: 'on', label: 'Enable', description: 'Keep every version. Needed for replication and Object Lock.' }] }
        ] },
        { title: 'Default encryption', fields: [
          { id: 'sse', label: 'Encryption type', type: 'radio', default: 'AES256', options: [
            { value: 'AES256', label: 'Server-side encryption with Amazon S3 managed keys (SSE-S3)' },
            { value: 'aws:kms', label: 'Server-side encryption with AWS KMS keys (SSE-KMS)', description: 'Key usage is logged in CloudTrail; KMS request costs apply.' },
            { value: 'aws:kms:dsse', label: 'Dual-layer server-side encryption with AWS KMS keys (DSSE-KMS)' }
          ] },
          { id: 'bucketkey', label: 'Bucket Key', type: 'toggle', default: true, showIf: (v) => v.sse !== 'AES256', toggleText: (on) => (on ? 'Enable (cuts KMS calls and cost)' : 'Disable') }
        ] },
        { title: 'Advanced settings', fields: [
          { id: 'lock', label: 'Object Lock', type: 'toggle', default: false, toggleText: (on) => (on ? 'Enable (WORM; versioning turns on and cannot be suspended)' : 'Disable') }
        ] }
      ]}
      submitText="Create bucket"
      onSubmit={async (v) => {
        await aws('s3', 'CreateBucket', { Bucket: v.name, ObjectOwnership: v.own, ...(v.lock ? { ObjectLockEnabledForBucket: true } : {}) })
        if (!v.bpa) await aws('s3', 'PutPublicAccessBlock', { Bucket: v.name, PublicAccessBlockConfiguration: { BlockPublicAcls: false, IgnorePublicAcls: false, BlockPublicPolicy: false, RestrictPublicBuckets: false } })
        if (v.ver === 'on' && !v.lock) await aws('s3', 'PutBucketVersioning', { Bucket: v.name, VersioningConfiguration: { Status: 'Enabled' } })
        if (v.sse !== 'AES256') await aws('s3', 'PutBucketEncryption', { Bucket: v.name, ServerSideEncryptionConfiguration: { Rules: [{ ApplyServerSideEncryptionByDefault: { SSEAlgorithm: v.sse }, BucketKeyEnabled: !!v.bucketkey }] } })
        return `#/s3/${enc(v.name)}`
      }}
      cli={(v) => `aws s3api create-bucket --bucket ${v.name || 'NAME'} --object-ownership ${v.own}${v.lock ? ' --object-lock-enabled-for-bucket' : ''}${v.ver === 'on' ? `\naws s3api put-bucket-versioning --bucket ${v.name || 'NAME'} --versioning-configuration Status=Enabled` : ''}${v.sse !== 'AES256' ? `\naws s3api put-bucket-encryption --bucket ${v.name || 'NAME'} --server-side-encryption-configuration '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"${v.sse}"},"BucketKeyEnabled":${!!v.bucketkey}}]}'` : ''}`}
    />
  )
}

// ================================================================ OBJECTS
const toBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result).split(',')[1] || '')
  r.onerror = reject
  r.readAsDataURL(file)
})

function Objects({ bucket, versioning }) {
  const notify = useNotify()
  const picker = useRef(null)
  const [versions, setVersions] = useState(false)
  const [items, setItems] = useState(null)
  const [selected, setSelected] = useState([])
  const [filter, setFilter] = useState('')
  const [cls, setCls] = useState(CLASSES[0])
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = async () => {
    try {
      if (versions) {
        const r = await aws('s3', 'ListObjectVersions', { Bucket: bucket })
        setItems([...(r.Versions || []).map((v) => ({ ...v, kind: 'version' })), ...(r.DeleteMarkers || []).map((d) => ({ ...d, kind: 'marker' }))].sort((a, b) => a.Key.localeCompare(b.Key) || new Date(b.LastModified) - new Date(a.LastModified)))
      } else setItems(((await aws('s3', 'ListObjectsV2', { Bucket: bucket })).Contents || []).map((o) => ({ ...o, kind: 'object' })))
      setSelected([])
    } catch (e) { notify('error', errText(e)) }
  }
  useEffect(() => { load() }, [versions, bucket])

  async function upload(ev) {
    const file = ev.target.files?.[0]
    ev.target.value = ''
    if (!file) return
    if (file.size > 5 * 1024 * 1024) return notify('error', 'Keep practice files under 5 MB.')
    setBusy(true)
    try {
      await aws('s3', 'PutObject', { Bucket: bucket, Key: file.name, ContentType: file.type || 'application/octet-stream', StorageClass: cls.value, BodyBase64: await toBase64(file) })
      notify('success', `Uploaded ${file.name} as ${cls.label}.`)
      load()
    } catch (e) { notify('error', errText(e)) }
    setBusy(false)
  }

  const one = selected[0]
  const action = async (id) => {
    try {
      if (id === 'delete') {
        for (const o of selected) await aws('s3', 'DeleteObject', { Bucket: bucket, Key: o.Key, ...(versions && o.VersionId ? { VersionId: o.VersionId } : {}) })
        notify('success', versions ? `Permanently deleted ${selected.length} version(s).` : versioning === 'Enabled' ? `Added delete markers for ${selected.length} object(s). Turn on "Show versions" to see or undo them.` : `Deleted ${selected.length} object(s).`)
      }
      if (id === 'preview') {
        const r = await aws('s3', 'GetObject', { Bucket: bucket, Key: one.Key, ...(versions && one.VersionId ? { VersionId: one.VersionId } : {}) })
        const text = r.Body?.$base64 ? new TextDecoder().decode(Uint8Array.from(atob(r.Body.$base64), (c) => c.charCodeAt(0))) : ''
        setPreview({ key: one.Key, text: text.slice(0, 5000), type: r.ContentType, size: r.ContentLength })
        return
      }
      if (id === 'presign') {
        const res = await fetch('/api/presign', { method: 'POST', headers: { 'content-type': 'application/json', 'x-practice-console': '1' }, body: JSON.stringify({ bucket, key: one.Key, expires: 3600 }) })
        const d = await res.json()
        if (!res.ok) throw new Error(d.error?.message)
        setPreview({ key: one.Key, url: d.url })
        return
      }
      if (id.startsWith('class:')) {
        const target = id.slice(6)
        await aws('s3', 'CopyObject', { Bucket: bucket, Key: one.Key, CopySource: `${bucket}/${enc(one.Key)}`, StorageClass: target, MetadataDirective: 'COPY' })
        notify('success', `${one.Key} copied in place as ${classLabel(target)}.`)
      }
      if (id === 'restore') {
        await aws('s3', 'RestoreObject', { Bucket: bucket, Key: one.Key, RestoreRequest: { Days: 1, GlacierJobParameters: { Tier: 'Standard' } } })
        notify('success', `Restore requested for ${one.Key} (Standard tier: 3-5 hours on AWS). A temporary copy will be readable for 1 day.`)
      }
      load()
    } catch (e) { notify('error', errText(e)) }
  }

  const shown = (items || []).filter((o) => o.Key.toLowerCase().includes(filter.toLowerCase()))
  const archived = one && ['GLACIER', 'DEEP_ARCHIVE'].includes(one.StorageClass)
  return (
    <>
      <input ref={picker} type="file" hidden onChange={upload} />
      <Table
        items={shown}
        loading={!items}
        trackBy={(o) => `${o.Key}|${o.VersionId || ''}`}
        selectionType="multi"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        filter={<SpaceBetween direction="horizontal" size="m" alignItems="center"><TextFilter filteringText={filter} filteringPlaceholder="Find objects by prefix" onChange={({ detail }) => setFilter(detail.filteringText)} /><Toggle checked={versions} onChange={({ detail }) => setVersions(detail.checked)}>Show versions</Toggle></SpaceBetween>}
        header={
          <Header
            counter={items ? `(${items.length})` : ''}
            description={`Versioning: ${versioning || 'Disabled'}. Upload storage class: ${cls.label}.`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={load} />
                <ButtonDropdown
                  disabled={!selected.length}
                  onItemClick={({ detail }) => action(detail.id)}
                  items={[
                    { id: 'preview', text: 'Open (preview text)', disabled: selected.length !== 1 || one?.kind === 'marker' || archived },
                    { id: 'presign', text: 'Share with a presigned URL', disabled: selected.length !== 1 || one?.kind !== 'object' },
                    { id: 'restore', text: 'Initiate restore', disabled: !archived },
                    { id: 'class', text: 'Edit storage class', disabled: selected.length !== 1 || one?.kind !== 'object', items: CLASSES.map((c) => ({ id: `class:${c.value}`, text: c.label })) },
                    { id: 'delete', text: versions ? 'Permanently delete versions' : 'Delete' }
                  ]}
                >
                  Actions
                </ButtonDropdown>
                <Select selectedOption={cls} onChange={({ detail }) => setCls(detail.selectedOption)} options={CLASSES} ariaLabel="Upload storage class" expandToViewport />
                <Button variant="primary" iconName="upload" loading={busy} onClick={() => picker.current?.click()}>Upload</Button>
              </SpaceBetween>
            }
          >
            Objects
          </Header>
        }
        columnDefinitions={[
          { id: 'k', header: 'Name', cell: (o) => o.Key },
          ...(versions ? [{ id: 'v', header: 'Version ID', cell: (o) => <>{o.VersionId}{o.IsLatest ? ' ' : ''}{o.IsLatest && <Badge color="blue">Latest</Badge>}{o.kind === 'marker' && <> <Badge color="grey">Delete marker</Badge></>}</> }] : []),
          { id: 'm', header: 'Last modified', cell: (o) => fmtDate(o.LastModified) },
          { id: 's', header: 'Size', cell: (o) => (o.kind === 'marker' ? '-' : fmtSize(o.Size)) },
          { id: 'c', header: 'Storage class', cell: (o) => (o.kind === 'marker' ? '-' : classLabel(o.StorageClass)) }
        ]}
        empty={<Box textAlign="center" margin={{ vertical: 'l' }}><SpaceBetween size="s"><b>No objects</b><Button onClick={() => picker.current?.click()}>Upload</Button></SpaceBetween></Box>}
      />
      {preview && (
        <Modal visible onDismiss={() => setPreview(null)} header={preview.url ? `Presigned URL for ${preview.key}` : preview.key} size="large">
          {preview.url ? (
            <SpaceBetween size="s">
              <Box>Anyone with this link can download the object for 1 hour, using the signer's permissions. No bucket policy change needed.</Box>
              <Json value={preview.url} />
              <Alert type="info">It points at the emulator (https://127.0.0.1:9297) with a private certificate, so your browser will not trust it directly.</Alert>
            </SpaceBetween>
          ) : (
            <SpaceBetween size="s"><Box color="text-body-secondary">{preview.type} · {fmtSize(preview.size)}</Box><Json value={preview.text || '(binary or empty)'} /></SpaceBetween>
          )}
        </Modal>
      )}
    </>
  )
}

// ================================================================ PROPERTIES
function Properties({ bucket, info, reload }) {
  const notify = useNotify()
  const [idx, setIdx] = useState(info.website?.IndexDocument?.Suffix || 'index.html')
  const [err, setErr] = useState(info.website?.ErrorDocument?.Key || 'error.html')
  const act = async (fn, msg) => { try { await fn(); notify('success', msg); reload() } catch (e) { notify('error', errText(e)) } }
  const enc0 = info.encryption?.Rules?.[0]
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2" description="Keep multiple variants of objects.">Bucket Versioning</Header>}>
        <SpaceBetween direction="horizontal" size="s" alignItems="center">
          <Box>{info.versioning || 'Disabled'}{info.mfaDelete === 'Enabled' ? ' · MFA Delete on' : ''}</Box>
          <Button disabled={info.versioning === 'Enabled'} onClick={() => act(() => aws('s3', 'PutBucketVersioning', { Bucket: bucket, VersioningConfiguration: { Status: 'Enabled' } }), 'Versioning enabled.')}>Enable</Button>
          <Button disabled={info.versioning !== 'Enabled' || info.lock} onClick={() => act(() => aws('s3', 'PutBucketVersioning', { Bucket: bucket, VersioningConfiguration: { Status: 'Suspended' } }), 'Versioning suspended. Existing versions are kept; it can never be fully disabled again.')}>Suspend</Button>
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2">Default encryption</Header>}>
        <SpaceBetween direction="horizontal" size="s" alignItems="center">
          <Box>{{ AES256: 'SSE-S3 (Amazon S3 managed keys)', 'aws:kms': 'SSE-KMS (AWS KMS keys)', 'aws:kms:dsse': 'DSSE-KMS' }[enc0?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm] || 'SSE-S3'}{enc0?.BucketKeyEnabled ? ' · Bucket Key on' : ''}</Box>
          <Button onClick={() => act(() => aws('s3', 'PutBucketEncryption', { Bucket: bucket, ServerSideEncryptionConfiguration: { Rules: [{ ApplyServerSideEncryptionByDefault: { SSEAlgorithm: 'aws:kms' }, BucketKeyEnabled: true }] } }), 'Default encryption set to SSE-KMS with Bucket Key.')}>Use SSE-KMS</Button>
          <Button onClick={() => act(() => aws('s3', 'PutBucketEncryption', { Bucket: bucket, ServerSideEncryptionConfiguration: { Rules: [{ ApplyServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } }] } }), 'Default encryption set to SSE-S3.')}>Use SSE-S3</Button>
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2" description="Serve a static site straight from the bucket (HTTP only). For HTTPS and a custom domain, put CloudFront in front.">Static website hosting</Header>}>
        <SpaceBetween size="s">
          <Box>{info.website ? `Enabled · index ${info.website.IndexDocument?.Suffix} · error ${info.website.ErrorDocument?.Key || '-'} · endpoint http://${bucket}.s3-website-us-east-1.amazonaws.com` : 'Disabled'}</Box>
          <ColumnLayout columns={3}>
            <FormField label="Index document"><Input value={idx} onChange={({ detail }) => setIdx(detail.value)} /></FormField>
            <FormField label="Error document"><Input value={err} onChange={({ detail }) => setErr(detail.value)} /></FormField>
            <FormField label="&nbsp;"><SpaceBetween direction="horizontal" size="xs"><Button onClick={() => act(() => aws('s3', 'PutBucketWebsite', { Bucket: bucket, WebsiteConfiguration: { IndexDocument: { Suffix: idx }, ErrorDocument: { Key: err } } }), 'Static website hosting enabled. Visitors also need read access (a public policy or CloudFront).')}>Enable</Button><Button disabled={!info.website} onClick={() => act(() => aws('s3', 'DeleteBucketWebsite', { Bucket: bucket }), 'Website hosting disabled.')}>Disable</Button></SpaceBetween></FormField>
          </ColumnLayout>
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2" description="Faster long-distance uploads through CloudFront edge locations (extra cost).">Transfer acceleration</Header>}>
        <Toggle checked={info.accel === 'Enabled'} onChange={({ detail }) => act(() => aws('s3', 'PutBucketAccelerateConfiguration', { Bucket: bucket, AccelerateConfiguration: { Status: detail.checked ? 'Enabled' : 'Suspended' } }), `Transfer acceleration ${detail.checked ? 'on' : 'off'}.`)}>{info.accel === 'Enabled' ? 'Enabled' : 'Disabled'}</Toggle>
      </Container>
      <Container header={<Header variant="h2" description="Object Lock can only be turned on at bucket creation (or by AWS support).">Object Lock</Header>}>
        <Box>{info.lock ? `Enabled${info.lock.Rule?.DefaultRetention ? ` · default ${info.lock.Rule.DefaultRetention.Mode} ${info.lock.Rule.DefaultRetention.Days || info.lock.Rule.DefaultRetention.Years} days` : ''}` : 'Disabled'}</Box>
        {info.lock && !info.lock.Rule && <Box padding={{ top: 's' }}><Button onClick={() => act(() => aws('s3', 'PutObjectLockConfiguration', { Bucket: bucket, ObjectLockConfiguration: { ObjectLockEnabled: 'Enabled', Rule: { DefaultRetention: { Mode: 'GOVERNANCE', Days: 1 } } } }), 'Default retention: Governance, 1 day.')}>Set default retention (Governance, 1 day)</Button></Box>}
      </Container>
      <SubTable title="Tags" items={info.tags} trackBy="Key" columns={[{ id: 'k', header: 'Key', cell: (t) => t.Key }, { id: 'v', header: 'Value', cell: (t) => t.Value }]} empty="No tags." />
    </SpaceBetween>
  )
}

// ================================================================ PERMISSIONS
const POLICY_TEMPLATES = (bucket) => [
  { id: 'https', label: 'Deny requests that are not HTTPS', doc: { Version: '2012-10-17', Statement: [{ Sid: 'DenyInsecureTransport', Effect: 'Deny', Principal: '*', Action: 's3:*', Resource: [`arn:aws:s3:::${bucket}`, `arn:aws:s3:::${bucket}/*`], Condition: { Bool: { 'aws:SecureTransport': 'false' } } }] } },
  { id: 'oac', label: 'Allow CloudFront (Origin Access Control) to read', doc: { Version: '2012-10-17', Statement: [{ Sid: 'AllowCloudFrontServicePrincipal', Effect: 'Allow', Principal: { Service: 'cloudfront.amazonaws.com' }, Action: 's3:GetObject', Resource: `arn:aws:s3:::${bucket}/*`, Condition: { StringEquals: { 'AWS:SourceArn': 'arn:aws:cloudfront::000000000000:distribution/EDFDVBD6EXAMPLE' } } }] } },
  { id: 'xacct', label: 'Allow another account to read', doc: { Version: '2012-10-17', Statement: [{ Sid: 'CrossAccountRead', Effect: 'Allow', Principal: { AWS: 'arn:aws:iam::111122223333:root' }, Action: ['s3:GetObject', 's3:ListBucket'], Resource: [`arn:aws:s3:::${bucket}`, `arn:aws:s3:::${bucket}/*`] }] } },
  { id: 'public', label: 'Public read (blocked while Block Public Access is on)', doc: { Version: '2012-10-17', Statement: [{ Sid: 'PublicRead', Effect: 'Allow', Principal: '*', Action: 's3:GetObject', Resource: `arn:aws:s3:::${bucket}/*` }] } },
  { id: 'vpce', label: 'Only from a VPC endpoint', doc: { Version: '2012-10-17', Statement: [{ Sid: 'OnlyFromVpce', Effect: 'Deny', Principal: '*', Action: 's3:*', Resource: [`arn:aws:s3:::${bucket}`, `arn:aws:s3:::${bucket}/*`], Condition: { StringNotEquals: { 'aws:SourceVpce': 'vpce-0123456789abcdef0' } } }] } }
]

function Permissions({ bucket, info, reload }) {
  const notify = useNotify()
  const [bpa, setBpa] = useState(info.bpa || { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true })
  const [policy, setPolicy] = useState(info.policy ? JSON.stringify(JSON.parse(info.policy), null, 2) : '')
  const [cors, setCors] = useState(info.cors ? JSON.stringify(info.cors, null, 2) : JSON.stringify([{ AllowedOrigins: ['https://example.com'], AllowedMethods: ['GET'], AllowedHeaders: ['*'], MaxAgeSeconds: 3000 }], null, 2))
  const act = async (fn, msg) => { try { await fn(); notify('success', msg); reload() } catch (e) { notify('error', errText(e)) } }
  const BPA = [['BlockPublicAcls', 'Block public access granted through new ACLs'], ['IgnorePublicAcls', 'Block public access granted through any ACLs'], ['BlockPublicPolicy', 'Block public access granted through new public bucket policies'], ['RestrictPublicBuckets', 'Block public and cross-account access through any public bucket policy']]
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2" description="Account-level and organization-level settings can also enforce this." actions={<Button onClick={() => act(() => aws('s3', 'PutPublicAccessBlock', { Bucket: bucket, PublicAccessBlockConfiguration: bpa }), 'Block Public Access saved.')}>Save changes</Button>}>Block public access (bucket settings)</Header>}>
        <SpaceBetween size="xs">
          <Checkbox checked={Object.values(bpa).every(Boolean)} onChange={({ detail }) => setBpa(Object.fromEntries(BPA.map(([k]) => [k, detail.checked])))}><b>Block all public access</b></Checkbox>
          {BPA.map(([k, t]) => <Box key={k} padding={{ left: 'l' }}><Checkbox checked={!!bpa[k]} onChange={({ detail }) => setBpa((b) => ({ ...b, [k]: detail.checked }))}>{t}</Checkbox></Box>)}
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2" description={`Policy status: ${info.policyPublic ? 'Public' : 'Not public'}. A resource-based policy: it has a Principal.`} actions={<SpaceBetween direction="horizontal" size="xs"><ButtonDropdown items={POLICY_TEMPLATES(bucket).map((p) => ({ id: p.id, text: p.label }))} onItemClick={({ detail }) => setPolicy(JSON.stringify(POLICY_TEMPLATES(bucket).find((p) => p.id === detail.id).doc, null, 2))}>Policy examples</ButtonDropdown><Button disabled={!info.policy} onClick={() => act(() => aws('s3', 'DeleteBucketPolicy', { Bucket: bucket }).then(() => setPolicy('')), 'Bucket policy deleted.')}>Delete</Button><Button variant="primary" onClick={() => { try { JSON.parse(policy) } catch (e) { return notify('error', `Not valid JSON: ${e.message}`) } act(() => aws('s3', 'PutBucketPolicy', { Bucket: bucket, Policy: policy }), 'Bucket policy saved.') }}>Save policy</Button></SpaceBetween>}>Bucket policy</Header>}>
        <div className="policy-json"><Textarea value={policy} onChange={({ detail }) => setPolicy(detail.value)} rows={14} placeholder="No policy. Pick an example to start." spellcheck={false} /></div>
      </Container>
      <Container header={<Header variant="h2">Object Ownership</Header>}>
        <Box>{info.ownership === 'BucketOwnerEnforced' ? 'Bucket owner enforced: ACLs are disabled. All objects belong to this account.' : `${info.ownership || 'ObjectWriter'}: ACLs are enabled.`}</Box>
      </Container>
      <Container header={<Header variant="h2" description="Lets web pages from other domains call this bucket from the browser." actions={<Button onClick={() => { let rules; try { rules = JSON.parse(cors) } catch (e) { return notify('error', `Not valid JSON: ${e.message}`) } act(() => aws('s3', 'PutBucketCors', { Bucket: bucket, CORSConfiguration: { CORSRules: rules } }), 'CORS saved.') }}>Save CORS</Button>}>Cross-origin resource sharing (CORS)</Header>}>
        <div className="policy-json"><Textarea value={cors} onChange={({ detail }) => setCors(detail.value)} rows={8} spellcheck={false} /></div>
      </Container>
    </SpaceBetween>
  )
}

// ================================================================ MANAGEMENT
function Management({ bucket, info, reload }) {
  const notify = useNotify()
  const [prefix, setPrefix] = useState('logs/')
  const [ia, setIa] = useState('30')
  const [gl, setGl] = useState('90')
  const [exp, setExp] = useState('365')
  const [dest, setDest] = useState(null)
  const [buckets, setBuckets] = useState([])
  useEffect(() => { aws('s3', 'ListBuckets').then((r) => setBuckets((r.Buckets || []).filter((b) => b.Name !== bucket).map((b) => ({ value: b.Name, label: b.Name })))) }, [bucket])
  const act = async (fn, msg) => { try { await fn(); notify('success', msg); reload() } catch (e) { notify('error', errText(e)) } }
  const rules = info.lifecycle || []
  return (
    <SpaceBetween size="l">
      <SubTable
        title="Lifecycle rules"
        description="Move objects to cheaper storage classes over time and expire them."
        items={rules}
        trackBy="ID"
        columns={[
          { id: 'id', header: 'Lifecycle rule name', cell: (r) => r.ID },
          { id: 's', header: 'Status', cell: (r) => <State value={r.Status === 'Enabled' ? 'enabled' : 'disabled'} /> },
          { id: 'f', header: 'Scope', cell: (r) => (r.Filter?.Prefix ? `Prefix ${r.Filter.Prefix}` : 'Entire bucket') },
          { id: 't', header: 'Transitions', cell: (r) => (r.Transitions || []).map((t) => `${t.Days}d → ${classLabel(t.StorageClass)}`).join(', ') || '-' },
          { id: 'e', header: 'Expiration', cell: (r) => (r.Expiration?.Days ? `${r.Expiration.Days} days` : '-') + (r.NoncurrentVersionExpiration ? ` · old versions ${r.NoncurrentVersionExpiration.NoncurrentDays}d` : '') },
          { id: 'x', header: '', cell: (r) => <Button variant="inline-link" onClick={() => act(() => (rules.length > 1 ? aws('s3', 'PutBucketLifecycleConfiguration', { Bucket: bucket, LifecycleConfiguration: { Rules: rules.filter((x) => x.ID !== r.ID) } }) : aws('s3', 'DeleteBucketLifecycle', { Bucket: bucket })), `Rule ${r.ID} deleted.`)}>Delete</Button> }
        ]}
        empty="No lifecycle rules."
      />
      <Container header={<Header variant="h3" description="Standard-IA needs at least 30 days; Glacier classes have minimum storage durations too.">Create lifecycle rule</Header>}>
        <SpaceBetween size="s">
          <ColumnLayout columns={4}>
            <FormField label="Prefix filter (empty = whole bucket)"><Input value={prefix} onChange={({ detail }) => setPrefix(detail.value)} /></FormField>
            <FormField label="Days to Standard-IA"><Input value={ia} onChange={({ detail }) => setIa(detail.value)} /></FormField>
            <FormField label="Days to Glacier Flexible Retrieval"><Input value={gl} onChange={({ detail }) => setGl(detail.value)} /></FormField>
            <FormField label="Days to expire"><Input value={exp} onChange={({ detail }) => setExp(detail.value)} /></FormField>
          </ColumnLayout>
          <Button onClick={() => {
            const rule = { ID: `rule-${(prefix || 'all').replace(/[^a-z0-9]/gi, '')}-${rules.length + 1}`, Status: 'Enabled', Filter: { Prefix: prefix }, Transitions: [...(ia ? [{ Days: Number(ia), StorageClass: 'STANDARD_IA' }] : []), ...(gl ? [{ Days: Number(gl), StorageClass: 'GLACIER' }] : [])], ...(exp ? { Expiration: { Days: Number(exp) } } : {}), ...(info.versioning === 'Enabled' ? { NoncurrentVersionExpiration: { NoncurrentDays: 30 } } : {}) }
            act(() => aws('s3', 'PutBucketLifecycleConfiguration', { Bucket: bucket, LifecycleConfiguration: { Rules: [...rules, rule] } }), `Lifecycle rule ${rule.ID} created.`)
          }}>Create rule</Button>
        </SpaceBetween>
      </Container>
      <SubTable
        title="Replication rules"
        description="Copies NEW objects to another bucket (CRR or SRR). Both buckets need versioning."
        items={info.replication?.Rules || []}
        trackBy="ID"
        columns={[{ id: 'id', header: 'Replication rule name', cell: (r) => r.ID }, { id: 's', header: 'Status', cell: (r) => r.Status }, { id: 'd', header: 'Destination bucket', cell: (r) => r.Destination?.Bucket?.split(':::')[1] }, { id: 'c', header: 'Destination storage class', cell: (r) => classLabel(r.Destination?.StorageClass) }, { id: 'p', header: 'Priority', cell: (r) => r.Priority ?? '-' }]}
        empty="No replication rules."
      />
      <Container header={<Header variant="h3">Create replication rule</Header>}>
        <SpaceBetween size="s">
          {info.versioning !== 'Enabled' && <Alert type="warning">Turn on versioning for this bucket first (Properties tab).</Alert>}
          <SpaceBetween direction="horizontal" size="xs">
            <Select selectedOption={dest} onChange={({ detail }) => setDest(detail.selectedOption)} options={buckets} placeholder="Destination bucket" />
            <Button disabled={!dest || info.versioning !== 'Enabled'} onClick={async () => {
              try {
                const dv = await aws('s3', 'GetBucketVersioning', { Bucket: dest.value })
                if (dv.Status !== 'Enabled') throw new Error(`Destination ${dest.value} must have versioning enabled too.`)
                const roles = (await aws('iam', 'ListRoles')).Roles || []
                const role = roles.find((r) => /s3|replication/i.test(r.RoleName)) || roles[0]
                if (!role) throw new Error('Replication needs an IAM role that S3 can assume. Create one under IAM roles.')
                await aws('s3', 'PutBucketReplication', { Bucket: bucket, ReplicationConfiguration: { Role: role.Arn, Rules: [...(info.replication?.Rules || []), { ID: `to-${dest.value}`, Status: 'Enabled', Priority: (info.replication?.Rules || []).length + 1, Filter: {}, DeleteMarkerReplication: { Status: 'Disabled' }, Destination: { Bucket: `arn:aws:s3:::${dest.value}`, StorageClass: 'STANDARD_IA' } }] } })
                notify('success', `Replication to ${dest.value} configured (role ${role.RoleName}). In the emulator objects are not actually copied.`)
                reload()
              } catch (e) { notify('error', errText(e)) }
            }}>Create replication rule</Button>
          </SpaceBetween>
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  )
}

// ================================================================ BUCKET PAGE
async function emptyBucket(bucket) {
  const r = await aws('s3', 'ListObjectVersions', { Bucket: bucket })
  for (const v of [...(r.Versions || []), ...(r.DeleteMarkers || [])]) await aws('s3', 'DeleteObject', { Bucket: bucket, Key: v.Key, VersionId: v.VersionId, BypassGovernanceRetention: true })
  const rest = (await aws('s3', 'ListObjectsV2', { Bucket: bucket })).Contents || []
  for (const o of rest) await aws('s3', 'DeleteObject', { Bucket: bucket, Key: o.Key })
}

function BucketPage({ bucket }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={base('Buckets', '#/s3').concat({ text: bucket, href: `#/s3/${enc(bucket)}` })}
      help={notes.bucket}
      load={async () => {
        const safe = (p, f = null) => p.catch(() => f)
        const [ver, encr, bpa, pol, polStatus, own, web, accel, lock, tags, lc, rep, cors] = await Promise.all([
          aws('s3', 'GetBucketVersioning', { Bucket: bucket }),
          safe(aws('s3', 'GetBucketEncryption', { Bucket: bucket }).then((r) => r.ServerSideEncryptionConfiguration)),
          safe(aws('s3', 'GetPublicAccessBlock', { Bucket: bucket }).then((r) => r.PublicAccessBlockConfiguration)),
          safe(aws('s3', 'GetBucketPolicy', { Bucket: bucket }).then((r) => r.Policy)),
          safe(aws('s3', 'GetBucketPolicyStatus', { Bucket: bucket }).then((r) => r.PolicyStatus?.IsPublic), false),
          safe(aws('s3', 'GetBucketOwnershipControls', { Bucket: bucket }).then((r) => r.OwnershipControls?.Rules?.[0]?.ObjectOwnership)),
          safe(aws('s3', 'GetBucketWebsite', { Bucket: bucket })),
          safe(aws('s3', 'GetBucketAccelerateConfiguration', { Bucket: bucket }).then((r) => r.Status)),
          safe(aws('s3', 'GetObjectLockConfiguration', { Bucket: bucket }).then((r) => r.ObjectLockConfiguration)),
          safe(aws('s3', 'GetBucketTagging', { Bucket: bucket }).then((r) => r.TagSet), []),
          safe(aws('s3', 'GetBucketLifecycleConfiguration', { Bucket: bucket }).then((r) => r.Rules), []),
          safe(aws('s3', 'GetBucketReplication', { Bucket: bucket }).then((r) => r.ReplicationConfiguration)),
          safe(aws('s3', 'GetBucketCors', { Bucket: bucket }).then((r) => r.CORSRules))
        ])
        return { versioning: ver.Status, mfaDelete: ver.MFADelete, encryption: encr, bpa, policy: pol, policyPublic: polStatus, ownership: own, website: web?.IndexDocument ? web : null, accel, lock, tags, lifecycle: lc, replication: rep, cors }
      }}
      title={() => bucket}
      description={() => 'General purpose bucket · US East (N. Virginia) us-east-1'}
      actions={(i, reload) => <Button onClick={async () => { if (!window.confirm(`Empty ${bucket}? This permanently deletes every object and every version.`)) return; try { await emptyBucket(bucket); notify('success', `${bucket} is empty.`); reload() } catch (e) { notify('error', errText(e)) } }}>Empty</Button>}
      remove={() => aws('s3', 'DeleteBucket', { Bucket: bucket })}
      nameOf={() => bucket}
      afterDelete="#/s3"
      what="bucket"
      deleteWarning="Empty the bucket first (including old versions). Bucket names become available to others after deletion."
      tabs={(i, reload) => [
        { id: 'objects', label: 'Objects', content: <Objects bucket={bucket} versioning={i.versioning} /> },
        { id: 'props', label: 'Properties', content: <Properties bucket={bucket} info={i} reload={reload} /> },
        { id: 'perms', label: 'Permissions', content: <Permissions key={JSON.stringify([i.bpa, i.policy])} bucket={bucket} info={i} reload={reload} /> },
        { id: 'mgmt', label: 'Management', content: <Management bucket={bucket} info={i} reload={reload} /> }
      ]}
    />
  )
}

// ================================================================ registry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
export default {
  id: 's3',
  section: 'Storage',
  nav: [],
  routes: [
    r(/^\/s3$/, () => <Buckets />, '#/s3', 'table', 'S3 buckets'),
    r(/^\/s3\/create$/, () => <CreateBucket />, '#/s3', 'form', 'Create bucket'),
    r(/^\/s3\/([^/]+)$/, (m) => <BucketPage bucket={dec(m[1])} />, '#/s3', 'default', (m) => `S3: ${dec(m[1])}`)
  ],
  tasks: [
    { title: 'Save money with a lifecycle rule', sub: 'With S3 lifecycle · 3 mins', href: '#/s3', check: async () => {
      const b = (await aws('s3', 'ListBuckets')).Buckets || []
      for (const x of b) if (await aws('s3', 'GetBucketLifecycleConfiguration', { Bucket: x.Name }).then(() => true).catch(() => false)) return true
      return false
    } }
  ]
}
