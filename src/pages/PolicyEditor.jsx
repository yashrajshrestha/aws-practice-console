// Write an IAM policy as JSON, test it with the IAM simulator, save it and attach it.
import React, { useEffect, useMemo, useState } from 'react'
import ContentLayout from '@cloudscape-design/components/content-layout'
import Header from '@cloudscape-design/components/header'
import Container from '@cloudscape-design/components/container'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Grid from '@cloudscape-design/components/grid'
import BreadcrumbGroup from '@cloudscape-design/components/breadcrumb-group'
import Select from '@cloudscape-design/components/select'
import Textarea from '@cloudscape-design/components/textarea'
import FormField from '@cloudscape-design/components/form-field'
import Input from '@cloudscape-design/components/input'
import Button from '@cloudscape-design/components/button'
import Table from '@cloudscape-design/components/table'
import Box from '@cloudscape-design/components/box'
import Alert from '@cloudscape-design/components/alert'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import ExpandableSection from '@cloudscape-design/components/expandable-section'
import Spinner from '@cloudscape-design/components/spinner'
import { aws } from '../api.js'
import { go, useHelp, useNotify } from '../App.jsx'
import { TEMPLATES, parseDoc, policyNotes } from './iam.jsx'

const pretty = (o) => JSON.stringify(o, null, 2)
const list = (v) => [].concat(v ?? [])
const CONTEXT_TYPES = ['string', 'boolean', 'ip', 'numeric'].map((t) => ({ label: t, value: t }))

// Checks the shape and points out common mistakes. Returns { doc, errors, warnings }.
function check(text) {
  let doc
  try {
    doc = JSON.parse(text)
  } catch (e) {
    return { errors: [`Not valid JSON: ${e.message}`], warnings: [] }
  }
  const errors = []
  const warnings = []
  if (doc.Version !== '2012-10-17') warnings.push('Use "Version": "2012-10-17". Older versions do not support policy variables.')
  const statements = list(doc.Statement)
  if (!statements.length) errors.push('A policy needs at least one Statement.')
  statements.forEach((s, i) => {
    const n = s.Sid ? `Statement "${s.Sid}"` : `Statement ${i + 1}`
    if (!['Allow', 'Deny'].includes(s.Effect)) errors.push(`${n}: Effect must be "Allow" or "Deny".`)
    if (!s.Action && !s.NotAction) errors.push(`${n}: needs Action (or NotAction).`)
    else if (s.Action !== undefined && !list(s.Action).length) errors.push(`${n}: Action is empty.`)
    if (!s.Resource && !s.NotResource) errors.push(`${n}: needs Resource (or NotResource).`)
    if (s.Principal) errors.push(`${n}: Principal belongs in resource-based policies (like bucket policies), not in an identity policy.`)
    const actions = list(s.Action)
    const resources = list(s.Resource)
    if (s.Effect === 'Allow' && actions.includes('*') && resources.includes('*')) warnings.push(`${n}: "*" on "*" is full admin. Least privilege says grant only what is needed.`)
    if (actions.includes('s3:ListBucket') && resources.some((r) => /^arn:aws:s3:::[^/]+\/.+/.test(r))) warnings.push(`${n}: s3:ListBucket works on the bucket ARN (arn:aws:s3:::name), not on objects (name/*).`)
    if (actions.some((a) => /^s3:(Get|Put|Delete)Object/.test(a)) && resources.some((r) => /^arn:aws:s3:::[^/*]+$/.test(r))) warnings.push(`${n}: object actions need the objects ARN (arn:aws:s3:::name/*), not just the bucket.`)
  })
  return { doc, errors, warnings }
}

function Summary({ doc }) {
  const rows = list(doc?.Statement).map((s, i) => ({ i, ...s }))
  return (
    <Table
      variant="embedded"
      items={rows}
      trackBy="i"
      columnDefinitions={[
        { id: 'effect', header: 'Effect', cell: (s) => <StatusIndicator type={s.Effect === 'Deny' ? 'error' : 'success'}>{s.Effect || '?'}</StatusIndicator> },
        { id: 'action', header: 'Actions', cell: (s) => (s.NotAction ? `All except ${list(s.NotAction).join(', ')}` : list(s.Action).join(', ') || '-') },
        { id: 'resource', header: 'Resources', cell: (s) => (s.NotResource ? `All except ${list(s.NotResource).join(', ')}` : list(s.Resource).join(', ') || '-') },
        { id: 'condition', header: 'Condition', cell: (s) => (s.Condition ? Object.entries(s.Condition).map(([op, kv]) => `${op} ${Object.entries(kv).map(([k, v]) => `${k} = ${list(v).join(' | ')}`).join(', ')}`).join('; ') : 'None') }
      ]}
      empty={<Box textAlign="center">No statements</Box>}
    />
  )
}

function why(r) {
  if (r.EvalDecision === 'allowed') return 'An Allow statement matched the action, resource and conditions.'
  if (r.EvalDecision === 'explicitDeny') return 'A Deny statement matched. Deny always wins.'
  return 'No Allow statement matched (wrong action, wrong resource or a condition failed). Default is deny.'
}

export default function PolicyEditor({ name, from }) {
  const notify = useNotify()
  useHelp('Exam notes: IAM policies', policyNotes)
  const editing = !!name
  const [text, setText] = useState(pretty(TEMPLATES[1].doc))
  const [template, setTemplate] = useState(editing || from ? null : { label: TEMPLATES[1].label, value: TEMPLATES[1].id })
  const [loading, setLoading] = useState(editing || !!from)
  const [policy, setPolicy] = useState(null)
  const [entities, setEntities] = useState({ roles: [], users: [], groups: [] })
  const [roles, setRoles] = useState([])
  const [role, setRole] = useState(null)

  const [actions, setActions] = useState(TEMPLATES[1].test.actions.join(', '))
  const [resource, setResource] = useState(TEMPLATES[1].test.resource)
  const [ctxKey, setCtxKey] = useState('')
  const [ctxValue, setCtxValue] = useState('')
  const [ctxType, setCtxType] = useState(CONTEXT_TYPES[0])
  const [results, setResults] = useState(null)
  const [testing, setTesting] = useState(false)
  const [testError, setTestError] = useState('')

  const [newName, setNewName] = useState('')
  const [desc, setDesc] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const { doc, errors, warnings } = useMemo(() => check(text), [text])
  const tpl = TEMPLATES.find((t) => t.id === template?.value)

  async function loadPolicy() {
    try {
      const arn = `arn:aws:iam::000000000000:policy/${name}`
      const p = (await aws('iam', 'GetPolicy', { PolicyArn: arn })).Policy
      const v = (await aws('iam', 'GetPolicyVersion', { PolicyArn: arn, VersionId: p.DefaultVersionId })).PolicyVersion
      setPolicy(p)
      setText(pretty(parseDoc(v.Document)))
      const e = await aws('iam', 'ListEntitiesForPolicy', { PolicyArn: arn })
      setEntities({ roles: e.PolicyRoles || [], users: e.PolicyUsers || [], groups: e.PolicyGroups || [] })
    } catch (e) {
      notify('error', e.message)
    }
    setLoading(false)
  }

  useEffect(() => {
    if (editing) loadPolicy()
    else if (from) {
      ;(async () => {
        try {
          const p = (await aws('iam', 'GetPolicy', { PolicyArn: from })).Policy
          const v = (await aws('iam', 'GetPolicyVersion', { PolicyArn: from, VersionId: p.DefaultVersionId })).PolicyVersion
          setText(pretty(parseDoc(v.Document)))
          setNewName(`my-${p.PolicyName}`.slice(0, 128))
          notify('info', `Loaded ${p.PolicyName}. Read it, change it and save it as your own policy.`)
        } catch (e) {
          notify('error', e.message)
        }
        setLoading(false)
      })()
    }
    aws('iam', 'ListRoles').then((r) => setRoles(r.Roles || [])).catch(() => {})
  }, [name, from])

  function applyTemplate(option) {
    const t = TEMPLATES.find((x) => x.id === option.value)
    setTemplate(option)
    setText(pretty(t.doc))
    setResults(null)
    if (t.test) {
      setActions(t.test.actions.join(', '))
      setResource(t.test.resource)
      setCtxKey(t.test.key || '')
      setCtxValue(t.test.value || '')
      setCtxType(CONTEXT_TYPES.find((c) => c.value === (t.test.type || 'string')))
    }
  }

  async function runTest() {
    const names = actions.split(/[\s,]+/).filter(Boolean)
    if (!names.length) return setTestError('Enter at least one action, like s3:GetObject.')
    if (errors.length) return setTestError('Fix the policy errors first.')
    setTesting(true)
    setTestError('')
    try {
      const input = { PolicyInputList: [JSON.stringify(doc)], ActionNames: names }
      if (resource.trim()) input.ResourceArns = [resource.trim()]
      if (ctxKey.trim() && ctxValue.trim()) input.ContextEntries = [{ ContextKeyName: ctxKey.trim(), ContextKeyValues: [ctxValue.trim()], ContextKeyType: ctxType.value }]
      setResults((await aws('iam', 'SimulateCustomPolicy', input)).EvaluationResults || [])
    } catch (e) {
      setTestError(e.message)
    }
    setTesting(false)
  }

  async function save() {
    if (errors.length) return setSaveError('Fix the policy errors first.')
    setSaving(true)
    setSaveError('')
    try {
      if (editing) {
        const arn = policy.Arn
        const versions = (await aws('iam', 'ListPolicyVersions', { PolicyArn: arn })).Versions || []
        if (versions.length >= 5) {
          const oldest = versions.filter((v) => !v.IsDefaultVersion).sort((a, b) => new Date(a.CreateDate) - new Date(b.CreateDate))[0]
          await aws('iam', 'DeletePolicyVersion', { PolicyArn: arn, VersionId: oldest.VersionId })
        }
        const v = (await aws('iam', 'CreatePolicyVersion', { PolicyArn: arn, PolicyDocument: JSON.stringify(doc), SetAsDefault: true })).PolicyVersion
        notify('success', `Saved ${name} as version ${v.VersionId}. Every role using it gets the change at once.`)
        loadPolicy()
      } else {
        if (!/^[\w+=,.@-]{1,128}$/.test(newName)) throw new Error('Name: use letters, numbers or + = , . @ - _')
        await aws('iam', 'CreatePolicy', { PolicyName: newName, PolicyDocument: JSON.stringify(doc), ...(desc ? { Description: desc } : {}) })
        notify('success', `Created policy ${newName}. Attach it to a role below.`)
        go(`/iam/policies/${encodeURIComponent(newName)}`)
      }
    } catch (e) {
      setSaveError(/EntityAlreadyExists|already exists/i.test(`${e.name} ${e.message}`) ? 'A policy with this name already exists.' : e.message)
    }
    setSaving(false)
  }

  async function attach() {
    try {
      await aws('iam', 'AttachRolePolicy', { RoleName: role.value, PolicyArn: policy.Arn })
      notify('success', `Attached ${name} to role ${role.value}.`)
      setRole(null)
      loadPolicy()
    } catch (e) {
      notify('error', e.message)
    }
  }

  const crumbs = (
    <BreadcrumbGroup
      items={[
        { text: 'IAM', href: '#/iam/policies' },
        { text: 'Policies', href: '#/iam/policies' },
        { text: editing ? name : 'Create policy', href: editing ? `#/iam/policies/${encodeURIComponent(name)}` : '#/iam/policies/create' }
      ]}
    />
  )
  if (loading) return <SpaceBetween size="m">{crumbs}<Spinner size="large" /></SpaceBetween>

  const attachedRoleNames = entities.roles.map((r) => r.RoleName)
  const roleOptions = roles.filter((r) => !attachedRoleNames.includes(r.RoleName)).map((r) => ({ label: r.RoleName, value: r.RoleName }))

  return (
    <ContentLayout
      header={
        <SpaceBetween size="m">
          {crumbs}
          <Header variant="h1" description={editing ? `${policy?.Arn} · default version ${policy?.DefaultVersionId}` : 'Write the JSON, test it, then save it as a customer managed policy.'}>
            {editing ? name : 'Create policy'}
          </Header>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <Grid gridDefinition={[{ colspan: { default: 12, l: 7 } }, { colspan: { default: 12, l: 5 } }]}>
          <Container
            fitHeight
            header={
              <Header
                variant="h2"
                actions={
                  !editing && (
                    <Select
                      selectedOption={template}
                      onChange={({ detail }) => applyTemplate(detail.selectedOption)}
                      options={TEMPLATES.map((t) => ({ label: t.label, value: t.id }))}
                      placeholder="Start from a template"
                      expandToViewport
                    />
                  )
                }
              >
                Policy editor
              </Header>
            }
          >
            <SpaceBetween size="m">
              {tpl?.hint && <Alert type="info">{tpl.hint}</Alert>}
              <Textarea
                value={text}
                onChange={({ detail }) => setText(detail.value)}
                rows={22}
                spellcheck={false}
                ariaLabel="Policy JSON"
                className="policy-json"
              />
              {errors.length ? (
                errors.map((e) => <StatusIndicator key={e} type="error">{e}</StatusIndicator>)
              ) : (
                <StatusIndicator type="success">Valid policy · {list(doc?.Statement).length} statement(s)</StatusIndicator>
              )}
              {warnings.map((w) => <StatusIndicator key={w} type="warning">{w}</StatusIndicator>)}
            </SpaceBetween>
          </Container>

          <Container fitHeight header={<Header variant="h2" description="Uses the IAM policy simulator. Nothing runs for real.">Test your policy</Header>}>
            <SpaceBetween size="m">
              <FormField label="Actions" description="Separate with commas.">
                <Input value={actions} onChange={({ detail }) => setActions(detail.value)} placeholder="s3:GetObject, s3:PutObject" />
              </FormField>
              <FormField label="Resource ARN" description="Leave * to test against any resource.">
                <Input value={resource} onChange={({ detail }) => setResource(detail.value)} placeholder="arn:aws:s3:::reports/a.txt" />
              </FormField>
              <ExpandableSection headerText="Request context (for conditions)" defaultExpanded={!!ctxKey}>
                <ColumnLayout columns={3}>
                  <FormField label="Key"><Input value={ctxKey} onChange={({ detail }) => setCtxKey(detail.value)} placeholder="aws:RequestedRegion" /></FormField>
                  <FormField label="Value"><Input value={ctxValue} onChange={({ detail }) => setCtxValue(detail.value)} placeholder="eu-west-1" /></FormField>
                  <FormField label="Type"><Select selectedOption={ctxType} onChange={({ detail }) => setCtxType(detail.selectedOption)} options={CONTEXT_TYPES} /></FormField>
                </ColumnLayout>
              </ExpandableSection>
              <Button variant="primary" loading={testing} onClick={runTest}>Run test</Button>
              {testError && <StatusIndicator type="error">{testError}</StatusIndicator>}
              {results && (
                <SpaceBetween size="s">
                  {results.map((r) => (
                    <Box key={`${r.EvalActionName}${r.EvalResourceName}`}>
                      <StatusIndicator type={r.EvalDecision === 'allowed' ? 'success' : r.EvalDecision === 'explicitDeny' ? 'error' : 'stopped'}>
                        <b>{r.EvalActionName}</b>: {r.EvalDecision === 'allowed' ? 'Allowed' : r.EvalDecision === 'explicitDeny' ? 'Denied (explicit)' : 'Denied (implicit)'}
                      </StatusIndicator>
                      <Box color="text-body-secondary" fontSize="body-s">{why(r)}</Box>
                    </Box>
                  ))}
                </SpaceBetween>
              )}
            </SpaceBetween>
          </Container>
        </Grid>

        <Container header={<Header variant="h2" description="How AWS reads your statements.">Summary</Header>}>
          <Summary doc={doc} />
        </Container>

        <Container
          header={
            <Header variant="h2" description={editing ? 'Saving creates a new version and makes it the default. AWS keeps up to 5 versions.' : 'Saved policies are reusable and versioned.'}>
              {editing ? 'Save changes' : 'Save as a customer managed policy'}
            </Header>
          }
        >
          <SpaceBetween size="m">
            {!editing && (
              <ColumnLayout columns={2}>
                <FormField label="Policy name"><Input value={newName} onChange={({ detail }) => setNewName(detail.value)} placeholder="reports-read-only" /></FormField>
                <FormField label="Description" description="Optional"><Input value={desc} onChange={({ detail }) => setDesc(detail.value)} /></FormField>
              </ColumnLayout>
            )}
            {saveError && <StatusIndicator type="error">{saveError}</StatusIndicator>}
            <Button variant="primary" loading={saving} disabled={!!errors.length} onClick={save}>{editing ? 'Save new version' : 'Create policy'}</Button>
          </SpaceBetween>
        </Container>

        {editing && (
          <Container header={<Header variant="h2" description="Who gets these permissions.">Attached entities</Header>}>
            <SpaceBetween size="m">
              <Box>
                {entities.roles.length + entities.users.length + entities.groups.length === 0
                  ? 'Not attached to anything yet.'
                  : [
                      ...entities.roles.map((r) => `Role: ${r.RoleName}`),
                      ...entities.users.map((u) => `User: ${u.UserName}`),
                      ...entities.groups.map((g) => `Group: ${g.GroupName}`)
                    ].join(' · ')}
              </Box>
              <SpaceBetween direction="horizontal" size="xs">
                <Select selectedOption={role} onChange={({ detail }) => setRole(detail.selectedOption)} options={roleOptions} placeholder={roleOptions.length ? 'Choose a role' : 'No roles to attach to'} empty="No roles" />
                <Button disabled={!role} onClick={attach}>Attach to role</Button>
                <Button variant="link" href="#/iam/roles/create">Create a role</Button>
              </SpaceBetween>
            </SpaceBetween>
          </Container>
        )}
      </SpaceBetween>
    </ContentLayout>
  )
}
