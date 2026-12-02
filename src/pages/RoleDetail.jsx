import React, { useCallback, useEffect, useState } from 'react'
import ContentLayout from '@cloudscape-design/components/content-layout'
import Header from '@cloudscape-design/components/header'
import Container from '@cloudscape-design/components/container'
import SpaceBetween from '@cloudscape-design/components/space-between'
import BreadcrumbGroup from '@cloudscape-design/components/breadcrumb-group'
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs'
import Tabs from '@cloudscape-design/components/tabs'
import Table from '@cloudscape-design/components/table'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import Modal from '@cloudscape-design/components/modal'
import Select from '@cloudscape-design/components/select'
import Multiselect from '@cloudscape-design/components/multiselect'
import FormField from '@cloudscape-design/components/form-field'
import Input from '@cloudscape-design/components/input'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import Spinner from '@cloudscape-design/components/spinner'
import Link from '@cloudscape-design/components/link'
import { aws, tagName } from '../api.js'
import { go, useHelp, useNotify } from '../App.jsx'
import { deleteRoleFully, parseDoc, roleNotes, trustedEntities } from './iam.jsx'

const COMMON_ACTIONS = [
  's3:ListAllMyBuckets', 's3:GetObject', 's3:PutObject', 's3:DeleteObject', 's3:CreateBucket',
  'ec2:DescribeInstances', 'ec2:RunInstances', 'ec2:TerminateInstances',
  'dynamodb:GetItem', 'dynamodb:PutItem', 'sqs:SendMessage', 'logs:PutLogEvents',
  'iam:CreateUser', 'iam:PassRole'
].map((a) => ({ label: a, value: a }))

const pre = (obj) => <pre style={{ margin: 0, fontSize: 12, whiteSpace: 'pre-wrap' }}>{JSON.stringify(obj, null, 2)}</pre>

function Simulator({ arn }) {
  const [actions, setActions] = useState(COMMON_ACTIONS.slice(0, 6))
  const [extra, setExtra] = useState('')
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run() {
    const names = [...actions.map((a) => a.value), ...extra.split(/[\s,]+/).filter((a) => /^[a-z0-9-]+:[A-Za-z0-9*]+$/.test(a))]
    if (!names.length) return
    setBusy(true)
    setError('')
    try {
      const r = await aws('iam', 'SimulatePrincipalPolicy', { PolicySourceArn: arn, ActionNames: names })
      setResults(r.EvaluationResults || [])
    } catch (e) {
      setError(e.message)
    }
    setBusy(false)
  }

  const label = (d) =>
    d === 'allowed' ? <StatusIndicator type="success">Allowed</StatusIndicator>
      : d === 'explicitDeny' ? <StatusIndicator type="error">Denied (explicit Deny)</StatusIndicator>
        : <StatusIndicator type="stopped">Denied (no policy allows it)</StatusIndicator>

  return (
    <SpaceBetween size="m">
      <Box color="text-body-secondary">
        Check what this role may do, without running anything. The emulator also enforces these rules for real
        calls made with the role's credentials.
      </Box>
      <FormField label="Actions to test">
        <Multiselect selectedOptions={actions} onChange={({ detail }) => setActions(detail.selectedOptions)} options={COMMON_ACTIONS} placeholder="Choose actions" filteringType="auto" />
      </FormField>
      <FormField label="More actions" description="Optional. Separate with spaces, e.g. sns:Publish kms:Decrypt">
        <Input value={extra} onChange={({ detail }) => setExtra(detail.value)} />
      </FormField>
      <Button variant="primary" loading={busy} onClick={run}>Run simulation</Button>
      {error && <StatusIndicator type="error">{error}</StatusIndicator>}
      {results && (
        <Table
          items={results}
          trackBy="EvalActionName"
          variant="embedded"
          columnDefinitions={[
            { id: 'action', header: 'Action', cell: (r) => r.EvalActionName },
            { id: 'result', header: 'Result', cell: (r) => label(r.EvalDecision) },
            { id: 'by', header: 'Matched policy', cell: (r) => (r.MatchedStatements || []).map((m) => m.SourcePolicyId).filter(Boolean).join(', ') || '-' }
          ]}
        />
      )}
    </SpaceBetween>
  )
}

export default function RoleDetail({ name }) {
  const notify = useNotify()
  useHelp('Exam notes: IAM roles', roleNotes)
  const [role, setRole] = useState(null)
  const [attached, setAttached] = useState([])
  const [inline, setInline] = useState([])
  const [profiles, setProfiles] = useState([])
  const [usedBy, setUsedBy] = useState([])
  const [selected, setSelected] = useState([])
  const [all, setAll] = useState([])
  const [attachOpen, setAttachOpen] = useState(false)
  const [toAttach, setToAttach] = useState(null)
  const [inlineView, setInlineView] = useState(null)
  const [missing, setMissing] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = (await aws('iam', 'GetRole', { RoleName: name })).Role
      setRole(r)
      const [a, i, p] = await Promise.all([
        aws('iam', 'ListAttachedRolePolicies', { RoleName: name }),
        aws('iam', 'ListRolePolicies', { RoleName: name }),
        aws('iam', 'ListInstanceProfilesForRole', { RoleName: name })
      ])
      setAttached(a.AttachedPolicies || [])
      setInline(i.PolicyNames || [])
      const ips = p.InstanceProfiles || []
      setProfiles(ips)
      const arns = ips.map((x) => x.Arn)
      const res = await aws('ec2', 'DescribeInstances').catch(() => ({ Reservations: [] }))
      setUsedBy(res.Reservations.flatMap((x) => x.Instances).filter((inst) => inst.State?.Name !== 'terminated' && arns.includes(inst.IamInstanceProfile?.Arn)))
    } catch (e) {
      if (/NoSuchEntity|cannot be found|not found/i.test(`${e.name} ${e.message}`)) setMissing(true)
      else notify('error', e.message)
    }
  }, [name, notify])

  useEffect(() => {
    load()
  }, [load])

  async function openAttach() {
    setAttachOpen(true)
    if (!all.length) {
      const r = await aws('iam', 'ListPolicies', { Scope: 'AWS', MaxItems: 1000 }).catch(() => ({ Policies: [] }))
      setAll((r.Policies || []).sort((a, b) => a.PolicyName.localeCompare(b.PolicyName)))
    }
  }

  async function attach() {
    try {
      await aws('iam', 'AttachRolePolicy', { RoleName: name, PolicyArn: toAttach.value })
      notify('success', `Attached ${toAttach.label}.`)
      setAttachOpen(false)
      setToAttach(null)
      load()
    } catch (e) {
      notify('error', e.message)
    }
  }

  async function detach() {
    try {
      for (const p of selected) await aws('iam', 'DetachRolePolicy', { RoleName: name, PolicyArn: p.PolicyArn })
      notify('success', `Removed ${selected.length} policy(ies).`)
      setSelected([])
      load()
    } catch (e) {
      notify('error', e.message)
    }
  }

  async function showInline(policy) {
    const r = await aws('iam', 'GetRolePolicy', { RoleName: name, PolicyName: policy }).catch((e) => ({ error: e.message }))
    setInlineView({ name: policy, doc: r.error ? { error: r.error } : parseDoc(r.PolicyDocument) })
  }

  async function removeRole() {
    if (!window.confirm(`Delete role ${name}? Its policies are detached and its instance profile removed.`)) return
    try {
      await deleteRoleFully(name)
      notify('success', `Deleted role ${name}.`)
      go('/iam/roles')
    } catch (e) {
      notify('error', e.message)
    }
  }

  const crumbs = <BreadcrumbGroup items={[{ text: 'IAM', href: '#/iam/roles' }, { text: 'Roles', href: '#/iam/roles' }, { text: name, href: `#/iam/roles/${encodeURIComponent(name)}` }]} />
  if (missing) return <SpaceBetween size="m">{crumbs}<Box variant="h2">Role {name} does not exist.</Box></SpaceBetween>
  if (!role) return <Spinner size="large" />

  const options = all.filter((p) => !attached.some((a) => a.PolicyArn === p.Arn)).map((p) => ({ label: p.PolicyName, value: p.Arn, description: p.Description }))

  return (
    <ContentLayout
      header={
        <SpaceBetween size="m">
          {crumbs}
          <Header variant="h1" description={role.Description} actions={<Button onClick={removeRole}>Delete</Button>}>{name}</Header>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Summary</Header>}>
          <KeyValuePairs
            columns={3}
            items={[
              { label: 'ARN', value: role.Arn },
              { label: 'Created', value: role.CreateDate ? new Date(role.CreateDate).toLocaleString() : '-' },
              { label: 'Maximum session duration', value: `${(role.MaxSessionDuration || 3600) / 3600} hour(s)` },
              { label: 'Trusted entities', value: trustedEntities(role.AssumeRolePolicyDocument).join(', ') || '-' },
              { label: 'Instance profile ARN', value: profiles[0]?.Arn || 'None' },
              {
                label: 'Used by EC2 instances',
                value: usedBy.length ? (
                  <SpaceBetween size="xxs">
                    {usedBy.map((i) => <Link key={i.InstanceId} href="#/ec2">{tagName(i.Tags) || i.InstanceId}</Link>)}
                  </SpaceBetween>
                ) : 'None'
              }
            ]}
          />
        </Container>

        <Tabs
          tabs={[
            {
              id: 'permissions',
              label: 'Permissions',
              content: (
                <SpaceBetween size="l">
                  <Table
                    items={attached}
                    trackBy="PolicyArn"
                    selectionType="multi"
                    selectedItems={selected}
                    onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
                    header={
                      <Header
                        counter={`(${attached.length + inline.length})`}
                        description="What this role may do. Anything not allowed here is denied."
                        actions={
                          <SpaceBetween direction="horizontal" size="xs">
                            <Button disabled={!selected.length} onClick={detach}>Remove</Button>
                            <Button variant="primary" onClick={openAttach}>Add permissions</Button>
                          </SpaceBetween>
                        }
                      >
                        Permissions policies
                      </Header>
                    }
                    columnDefinitions={[
                      { id: 'name', header: 'Policy name', cell: (p) => p.PolicyName },
                      { id: 'type', header: 'Type', cell: (p) => (p.PolicyArn.includes(':aws:policy/') ? 'AWS managed' : 'Customer managed') }
                    ]}
                    empty={<Box textAlign="center">No managed policies attached</Box>}
                  />
                  {inline.length > 0 && (
                    <Container header={<Header variant="h3" description="Written into this role only. Click to view.">Inline policies</Header>}>
                      <SpaceBetween size="xs">
                        {inline.map((p) => <Link key={p} onFollow={() => showInline(p)}>{p}</Link>)}
                      </SpaceBetween>
                    </Container>
                  )}
                </SpaceBetween>
              )
            },
            {
              id: 'trust',
              label: 'Trust relationships',
              content: (
                <Container header={<Header variant="h2" description="Who may assume this role.">Trusted entities</Header>}>
                  {pre(parseDoc(role.AssumeRolePolicyDocument))}
                </Container>
              )
            },
            {
              id: 'simulate',
              label: 'Policy simulator',
              content: (
                <Container header={<Header variant="h2">Test permissions</Header>}>
                  <Simulator arn={role.Arn} />
                </Container>
              )
            }
          ]}
        />
      </SpaceBetween>

      <Modal
        visible={attachOpen}
        onDismiss={() => setAttachOpen(false)}
        header="Add permissions"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setAttachOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={!toAttach} onClick={attach}>Add permissions</Button>
            </SpaceBetween>
          </Box>
        }
      >
        <FormField label="AWS managed policy">
          <Select selectedOption={toAttach} onChange={({ detail }) => setToAttach(detail.selectedOption)} options={options} filteringType="auto" placeholder="Search, e.g. S3ReadOnly" statusType={all.length ? 'finished' : 'loading'} />
        </FormField>
      </Modal>

      <Modal visible={!!inlineView} onDismiss={() => setInlineView(null)} header={inlineView?.name} size="medium">
        {inlineView && pre(inlineView.doc)}
      </Modal>
    </ContentLayout>
  )
}
