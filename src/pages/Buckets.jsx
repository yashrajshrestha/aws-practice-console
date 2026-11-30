import React, { useCallback, useEffect, useState } from 'react'
import Table from '@cloudscape-design/components/table'
import Header from '@cloudscape-design/components/header'
import Button from '@cloudscape-design/components/button'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Modal from '@cloudscape-design/components/modal'
import FormField from '@cloudscape-design/components/form-field'
import Input from '@cloudscape-design/components/input'
import Toggle from '@cloudscape-design/components/toggle'
import Alert from '@cloudscape-design/components/alert'
import { aws } from '../api.js'
import { useHelp, useNotify } from '../App.jsx'

const notes = (
  <div>
    <h3>Bucket names</h3>
    <p>Globally unique across all of AWS, lowercase, 3 to 63 characters.</p>
    <h3>Versioning</h3>
    <p>Keeps every version of an object. It protects against accidental delete and overwrite. Once on, it can only be suspended, not removed.</p>
    <h3>Block Public Access</h3>
    <p>On by default for new buckets. To share files publicly, the usual answer is <b>CloudFront</b> in front of a private bucket, not a public bucket.</p>
    <h3>Cost</h3>
    <p>Use <b>lifecycle rules</b> when you know the schedule, and <b>Intelligent-Tiering</b> when the access pattern is unknown.</p>
  </div>
)

const validName = (n) => /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(n)

export default function Buckets() {
  const notify = useNotify()
  useHelp('Exam notes: S3 buckets', notes)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState([])
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [versioning, setVersioning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setItems((await aws('s3', 'ListBuckets')).Buckets || [])
    } catch (e) {
      notify('error', e.message)
    }
    setLoading(false)
  }, [notify])

  useEffect(() => {
    load()
  }, [load])

  async function create() {
    if (!validName(name)) return setError('Use 3 to 63 lowercase letters, numbers, dots or hyphens.')
    setBusy(true)
    try {
      await aws('s3', 'CreateBucket', { Bucket: name })
      if (versioning) await aws('s3', 'PutBucketVersioning', { Bucket: name, VersioningConfiguration: { Status: 'Enabled' } })
      notify('success', `Created bucket ${name}${versioning ? ' with versioning on' : ''}.`)
      setOpen(false)
      setName('')
      setVersioning(false)
      setError('')
      load()
    } catch (e) {
      setError(e.message)
    }
    setBusy(false)
  }

  async function remove() {
    const bucket = selected[0].Name
    try {
      await aws('s3', 'DeleteBucket', { Bucket: bucket })
      notify('success', `Deleted bucket ${bucket}.`)
      setSelected([])
      load()
    } catch (e) {
      notify('error', /NotEmpty/i.test(`${e.name} ${e.message}`) ? `${bucket} is not empty. Delete its objects first, as in real S3.` : e.message)
    }
  }

  return (
    <>
      <Table
        variant="full-page"
        stickyHeader
        loading={loading}
        loadingText="Loading buckets"
        items={items}
        trackBy="Name"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={`(${items.length})`}
            description="Containers for files (objects)."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={load} />
                <Button disabled={selected.length === 0} onClick={remove}>Delete</Button>
                <Button variant="primary" onClick={() => setOpen(true)}>Create bucket</Button>
              </SpaceBetween>
            }
          >
            Buckets
          </Header>
        }
        columnDefinitions={[
          { id: 'name', header: 'Name', cell: (b) => <Link href={`#/s3/${encodeURIComponent(b.Name)}`}>{b.Name}</Link> },
          { id: 'region', header: 'Region', cell: () => 'us-east-1' },
          { id: 'created', header: 'Created', cell: (b) => (b.CreationDate ? new Date(b.CreationDate).toLocaleString() : '-') }
        ]}
        empty={
          <Box textAlign="center" margin={{ vertical: 'l' }}>
            <SpaceBetween size="s">
              <b>No buckets</b>
              <Button onClick={() => setOpen(true)}>Create bucket</Button>
            </SpaceBetween>
          </Box>
        }
      />
      <Modal
        visible={open}
        onDismiss={() => setOpen(false)}
        header="Create bucket"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setOpen(false)}>Cancel</Button>
              <Button variant="primary" loading={busy} onClick={create}>Create bucket</Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="l">
          <FormField label="Bucket name" constraintText="Lowercase, 3 to 63 characters. In real AWS it must be unique in the world." errorText={error}>
            <Input value={name} placeholder="my-app-files" onChange={({ detail }) => setName(detail.value)} />
          </FormField>
          <FormField label="Bucket versioning" description="Keep every version of each object.">
            <Toggle checked={versioning} onChange={({ detail }) => setVersioning(detail.checked)}>{versioning ? 'Enabled' : 'Disabled'}</Toggle>
          </FormField>
          <Alert type="info">Block Public Access stays on, as it does by default in real AWS.</Alert>
        </SpaceBetween>
      </Modal>
    </>
  )
}
