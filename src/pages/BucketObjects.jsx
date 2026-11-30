import React, { useCallback, useEffect, useRef, useState } from 'react'
import Table from '@cloudscape-design/components/table'
import Header from '@cloudscape-design/components/header'
import Button from '@cloudscape-design/components/button'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Box from '@cloudscape-design/components/box'
import BreadcrumbGroup from '@cloudscape-design/components/breadcrumb-group'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import { aws } from '../api.js'
import { useHelp, useNotify } from '../App.jsx'

const notes = (
  <div>
    <h3>Objects</h3>
    <p>An object is a file plus its key (name). There are no real folders: a "/" in the key only looks like one.</p>
    <h3>Storage classes</h3>
    <p><b>Standard</b> for frequent use, <b>Standard-IA</b> for rare use with fast access, <b>Glacier</b> classes for archives.</p>
    <h3>Durability</h3>
    <p>S3 Standard keeps copies in at least three Availability Zones. <b>One Zone-IA</b> keeps one zone only, so use it for data you can recreate.</p>
  </div>
)

const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`)

const toBase64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = reject
    reader.readAsDataURL(file)
  })

export default function BucketObjects({ bucket }) {
  const notify = useNotify()
  useHelp('Exam notes: S3 objects', notes)
  const picker = useRef(null)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState([])
  const [versioning, setVersioning] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [list, ver] = await Promise.all([
        aws('s3', 'ListObjectsV2', { Bucket: bucket }),
        aws('s3', 'GetBucketVersioning', { Bucket: bucket }).catch(() => ({}))
      ])
      setItems(list.Contents || [])
      setVersioning(ver.Status || 'Disabled')
    } catch (e) {
      notify('error', e.message)
    }
    setLoading(false)
  }, [bucket, notify])

  useEffect(() => {
    load()
  }, [load])

  async function upload(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 5 * 1024 * 1024) return notify('error', 'Keep practice files under 5 MB.')
    setBusy(true)
    try {
      await aws('s3', 'PutObject', { Bucket: bucket, Key: file.name, ContentType: file.type || 'application/octet-stream', BodyBase64: await toBase64(file) })
      notify('success', `Uploaded ${file.name}.`)
      load()
    } catch (e) {
      notify('error', e.message)
    }
    setBusy(false)
  }

  async function remove() {
    try {
      for (const o of selected) await aws('s3', 'DeleteObject', { Bucket: bucket, Key: o.Key })
      notify('success', `Deleted ${selected.length} object(s).`)
      setSelected([])
      load()
    } catch (e) {
      notify('error', e.message)
    }
  }

  return (
    <SpaceBetween size="m">
      <BreadcrumbGroup items={[{ text: 'S3 buckets', href: '#/s3' }, { text: bucket, href: `#/s3/${encodeURIComponent(bucket)}` }]} />
      <input ref={picker} type="file" hidden onChange={upload} />
      <Table
        loading={loading}
        loadingText="Loading objects"
        items={items}
        trackBy="Key"
        selectionType="multi"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            variant="h1"
            counter={`(${items.length})`}
            description={<>Versioning: <StatusIndicator type={versioning === 'Enabled' ? 'success' : 'stopped'}>{versioning || '…'}</StatusIndicator></>}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={load} />
                <Button disabled={selected.length === 0} onClick={remove}>Delete</Button>
                <Button variant="primary" iconName="upload" loading={busy} onClick={() => picker.current?.click()}>Upload</Button>
              </SpaceBetween>
            }
          >
            {bucket}
          </Header>
        }
        columnDefinitions={[
          { id: 'key', header: 'Name', cell: (o) => o.Key },
          { id: 'size', header: 'Size', cell: (o) => size(o.Size || 0) },
          { id: 'class', header: 'Storage class', cell: (o) => o.StorageClass || 'STANDARD' },
          { id: 'modified', header: 'Last modified', cell: (o) => (o.LastModified ? new Date(o.LastModified).toLocaleString() : '-') }
        ]}
        empty={
          <Box textAlign="center" margin={{ vertical: 'l' }}>
            <SpaceBetween size="s">
              <b>No objects</b>
              <Button onClick={() => picker.current?.click()}>Upload a file</Button>
            </SpaceBetween>
          </Box>
        }
      />
    </SpaceBetween>
  )
}
