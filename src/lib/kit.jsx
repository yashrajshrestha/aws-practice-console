// Shared building blocks so each service page is mostly configuration:
// ResourceTable (list), DetailPage (summary + tabs), CreateForm (fields -> API), ConfirmDelete.
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Table from '@cloudscape-design/components/table'
import Header from '@cloudscape-design/components/header'
import Button from '@cloudscape-design/components/button'
import ButtonDropdown from '@cloudscape-design/components/button-dropdown'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Box from '@cloudscape-design/components/box'
import TextFilter from '@cloudscape-design/components/text-filter'
import Modal from '@cloudscape-design/components/modal'
import FormField from '@cloudscape-design/components/form-field'
import Input from '@cloudscape-design/components/input'
import Alert from '@cloudscape-design/components/alert'
import ContentLayout from '@cloudscape-design/components/content-layout'
import Container from '@cloudscape-design/components/container'
import BreadcrumbGroup from '@cloudscape-design/components/breadcrumb-group'
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs'
import Tabs from '@cloudscape-design/components/tabs'
import Spinner from '@cloudscape-design/components/spinner'
import Form from '@cloudscape-design/components/form'
import Select from '@cloudscape-design/components/select'
import Multiselect from '@cloudscape-design/components/multiselect'
import Textarea from '@cloudscape-design/components/textarea'
import Toggle from '@cloudscape-design/components/toggle'
import RadioGroup from '@cloudscape-design/components/radio-group'
import Tiles from '@cloudscape-design/components/tiles'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import ExpandableSection from '@cloudscape-design/components/expandable-section'
import { aws } from '../api.js'
import { go, useHelp, useNotify } from '../shell.jsx'

export { aws }
export const tagName = (tags) => (tags || []).find((t) => t.Key === 'Name')?.Value || ''
export const fmtDate = (d) => (d ? new Date(d).toLocaleString() : '-')
export const fmtSize = (n) => (n == null ? '-' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`)
export const arnTail = (arn) => (arn || '').split(/[:/]/).pop()
export const isNotFound = (e) => /NotFound|NoSuch|does not exist|not exist|ResourceNotFound|Invalid.*\.NotFound/i.test(`${e?.name} ${e?.message}`)

const GOOD = /^(available|active|running|in-?service|enabled|issued|deployed|ok|healthy|completed|succeeded|success|compliant|attached|associated|ready|insync|in_sync|creation_complete|create_complete|update_complete)$/i
const BAD = /^(failed|error|deleted|unhealthy|alarm|impaired|inactive|stopped|terminated|disabled|deleting|revoked|blackhole|non_compliant|drifted|rollback_complete|update_rollback_complete|create_failed)$/i
const BUSY = /^(pending|creating|provisioning|modifying|updating|stopping|starting|deleting|in[_-]?progress|initial|draining|rebooting|backing-up|configuring)$/i
export function State({ value }) {
  if (!value) return '-'
  const v = String(value)
  const type = GOOD.test(v) ? 'success' : BUSY.test(v) ? 'in-progress' : BAD.test(v) ? (/alarm|failed|error|unhealthy|impaired|non_compliant|drifted|rollback/i.test(v) ? 'error' : 'stopped') : 'info'
  return <StatusIndicator type={type}>{v}</StatusIndicator>
}

export const Json = ({ value }) => (
  <pre style={{ margin: 0, fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'ui-monospace, Consolas, monospace' }}>
    {typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
  </pre>
)

export const Cli = ({ children }) => (
  <ExpandableSection headerText="CLI equivalent" variant="footer">
    <Json value={children} />
  </ExpandableSection>
)

// Shows a feature the emulator cannot do, with what it would teach.
export const NotInEmulator = ({ feature, lesson }) => (
  <Alert type="info" header={`${feature}: not available in the emulator`}>{lesson}</Alert>
)

export function useData(loader, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null })
  const reload = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }))
    try {
      setState({ data: await loader(), loading: false, error: null })
    } catch (e) {
      setState({ data: null, loading: false, error: e })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => {
    reload()
  }, [reload])
  return { ...state, reload }
}

export function ConfirmDelete({ visible, name, what = 'resource', warning, onCancel, onConfirm }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => setTyped(''), [visible])
  return (
    <Modal
      visible={visible}
      onDismiss={onCancel}
      header={`Delete ${what}?`}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onCancel}>Cancel</Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={typed !== name}
              onClick={async () => {
                setBusy(true)
                await onConfirm()
                setBusy(false)
              }}
            >
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box>This permanently deletes <b>{name}</b>.</Box>
        {warning && <Alert type="warning">{warning}</Alert>}
        <FormField label={`To confirm, type "${name}"`}>
          <Input value={typed} onChange={({ detail }) => setTyped(detail.value)} placeholder={name} />
        </FormField>
      </SpaceBetween>
    </Modal>
  )
}

/**
 * Full-page resource list.
 * props: title, description, load() -> items, columns, trackBy, createHref, createText,
 *        nameOf(item), remove(item) (enables Delete), deleteWarning, actions(selected, reload) -> [{id,text,disabled,run}],
 *        help {title, body}, emptyText, selection ('single' | 'multi' | null)
 */
export function ResourceTable({ title, description, load, columns, trackBy, createHref, createText = 'Create', nameOf = (i) => i[trackBy], remove, deleteText = 'Delete', deleteWarning, what, actions, help, emptyText, selection = 'single', headerExtra }) {
  const notify = useNotify()
  useHelp(help?.title, help?.body)
  const { data, loading, error, reload } = useData(load, [])
  const [selected, setSelected] = useState([])
  const [filter, setFilter] = useState('')
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    if (error) notify('error', error.message)
  }, [error, notify])
  const items = useMemo(() => {
    const all = data || []
    if (!filter) return all
    const f = filter.toLowerCase()
    return all.filter((i) => JSON.stringify(i).toLowerCase().includes(f))
  }, [data, filter])
  const extra = actions ? actions(selected, reload) : []
  const run = async (fn, okText) => {
    try {
      await fn()
      if (okText) notify('success', okText)
      setSelected([])
      reload()
    } catch (e) {
      notify('error', e.message)
    }
  }
  const one = selected[0]
  return (
    <>
      <Table
        variant="full-page"
        stickyHeader
        loading={loading && !data}
        loadingText={`Loading ${title.toLowerCase()}`}
        items={items}
        trackBy={trackBy}
        selectionType={selection || undefined}
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        filter={<TextFilter filteringText={filter} filteringPlaceholder={`Find ${title.toLowerCase()}`} onChange={({ detail }) => setFilter(detail.filteringText)} />}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.length})` : ''}
            description={description}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={reload} />
                {headerExtra}
                {extra.length > 0 && (
                  <ButtonDropdown
                    disabled={!selected.length}
                    items={extra.map((a) => ({ id: a.id, text: a.text, disabled: !!a.disabled }))}
                    onItemClick={({ detail }) => {
                      const a = extra.find((x) => x.id === detail.id)
                      run(() => a.run(selected), a.done)
                    }}
                  >
                    Actions
                  </ButtonDropdown>
                )}
                {remove && <Button disabled={selected.length !== 1} onClick={() => setConfirm(true)}>{deleteText}</Button>}
                {createHref && <Button variant="primary" href={createHref}>{createText}</Button>}
              </SpaceBetween>
            }
          >
            {title}
          </Header>
        }
        columnDefinitions={columns}
        empty={
          <Box textAlign="center" margin={{ vertical: 'l' }}>
            <SpaceBetween size="s">
              <b>No {title.toLowerCase()}</b>
              {emptyText && <Box color="text-body-secondary">{emptyText}</Box>}
              {createHref && <Button href={createHref}>{createText}</Button>}
            </SpaceBetween>
          </Box>
        }
      />
      {remove && (
        <ConfirmDelete
          visible={confirm}
          name={one ? nameOf(one) : ''}
          what={what || title.replace(/s$/, '').toLowerCase()}
          warning={typeof deleteWarning === 'function' ? deleteWarning(one) : deleteWarning}
          onCancel={() => setConfirm(false)}
          onConfirm={async () => {
            await run(() => remove(one), `Deleted ${nameOf(one)}.`)
            setConfirm(false)
          }}
        />
      )}
    </>
  )
}

/**
 * Detail page.
 * props: crumbs [{text, href}], title(item), description(item), load() -> item, summary(item) -> KeyValuePairs items,
 *        tabs(item, reload) -> [{id, label, content}], actions(item, reload) -> node, remove(item), nameOf(item), afterDelete href, help
 */
export function DetailPage({ crumbs, title, description, load, summary, tabs, actions, remove, nameOf, afterDelete, deleteWarning, what = 'resource', help, deps = [] }) {
  const notify = useNotify()
  useHelp(help?.title, help?.body)
  const { data: item, error, reload } = useData(load, deps)
  const [confirm, setConfirm] = useState(false)
  const bread = <BreadcrumbGroup items={crumbs} />
  if (error) return <SpaceBetween size="m">{bread}<Alert type={isNotFound(error) ? 'warning' : 'error'} header={isNotFound(error) ? 'Not found' : 'Could not load'}>{error.message}</Alert></SpaceBetween>
  if (!item) return <SpaceBetween size="m">{bread}<Spinner size="large" /></SpaceBetween>
  const t = tabs ? tabs(item, reload) : []
  return (
    <ContentLayout
      header={
        <SpaceBetween size="m">
          {bread}
          <Header
            variant="h1"
            description={description ? description(item) : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={reload} />
                {actions && actions(item, reload)}
                {remove && <Button onClick={() => setConfirm(true)}>Delete</Button>}
              </SpaceBetween>
            }
          >
            {title(item)}
          </Header>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        {summary && (
          <Container header={<Header variant="h2">Details</Header>}>
            <KeyValuePairs columns={3} items={summary(item)} />
          </Container>
        )}
        {t.length > 0 && <Tabs tabs={t} />}
      </SpaceBetween>
      {remove && (
        <ConfirmDelete
          visible={confirm}
          name={nameOf(item)}
          what={what}
          warning={typeof deleteWarning === 'function' ? deleteWarning(item) : deleteWarning}
          onCancel={() => setConfirm(false)}
          onConfirm={async () => {
            try {
              await remove(item)
              notify('success', `Deleted ${nameOf(item)}.`)
              go(afterDelete.replace(/^#/, ''))
            } catch (e) {
              notify('error', e.message)
            }
            setConfirm(false)
          }}
        />
      )}
    </ContentLayout>
  )
}

// A field-driven form. Field: { id, label, type, description, constraint, required, options | loadOptions(), default, showIf(v), validate(value, v), placeholder, rows }
function FieldInput({ f, value, set, options }) {
  switch (f.type) {
    case 'number':
      return <Input type="number" value={value ?? ''} onChange={({ detail }) => set(detail.value === '' ? '' : Number(detail.value))} placeholder={f.placeholder} />
    case 'textarea':
    case 'code':
      return (
        <div className={f.type === 'code' ? 'policy-json' : undefined}>
          <Textarea value={value ?? ''} rows={f.rows || (f.type === 'code' ? 10 : 3)} spellcheck={f.type !== 'code'} onChange={({ detail }) => set(detail.value)} placeholder={f.placeholder} />
        </div>
      )
    case 'select':
      return <Select selectedOption={options.find((o) => o.value === value) || null} onChange={({ detail }) => set(detail.selectedOption.value)} options={options} placeholder={f.placeholder || 'Choose'} filteringType={options.length > 8 ? 'auto' : 'none'} empty={f.empty || 'Nothing to choose'} expandToViewport />
    case 'multiselect':
      return <Multiselect selectedOptions={options.filter((o) => (value || []).includes(o.value))} onChange={({ detail }) => set(detail.selectedOptions.map((o) => o.value))} options={options} placeholder={f.placeholder || 'Choose'} filteringType="auto" empty={f.empty || 'Nothing to choose'} expandToViewport />
    case 'toggle':
      return <Toggle checked={!!value} onChange={({ detail }) => set(detail.checked)}>{f.toggleText ? f.toggleText(!!value) : value ? 'Enabled' : 'Disabled'}</Toggle>
    case 'radio':
      return <RadioGroup value={value} onChange={({ detail }) => set(detail.value)} items={options} />
    case 'tiles':
      return <Tiles value={value} onChange={({ detail }) => set(detail.value)} items={options} columns={f.columns} />
    default:
      return <Input value={value ?? ''} onChange={({ detail }) => set(detail.value)} placeholder={f.placeholder} type={f.secret ? 'password' : 'text'} />
  }
}

function useOptions(fields) {
  const [opts, setOpts] = useState({})
  useEffect(() => {
    for (const f of fields.flatMap((s) => s.fields)) {
      if (f.loadOptions) f.loadOptions().then((o) => setOpts((x) => ({ ...x, [f.id]: o }))).catch(() => setOpts((x) => ({ ...x, [f.id]: [] })))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return opts
}

/**
 * props: crumbs, title, description, sections [{ title, description, fields }], submitText,
 *        onSubmit(values) -> href to open after success, cli(values) -> string, help, info (node shown on top)
 */
export function CreateForm({ crumbs, title, description, sections, submitText = 'Create', onSubmit, cli, help, info, cancelHref, successText }) {
  const notify = useNotify()
  useHelp(help?.title, help?.body)
  const all = sections.flatMap((s) => s.fields)
  const [values, setValues] = useState(() => Object.fromEntries(all.map((f) => [f.id, typeof f.default === 'function' ? f.default() : f.default ?? (f.type === 'multiselect' ? [] : f.type === 'toggle' ? false : '')])))
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const loaded = useOptions(sections)
  const set = (id) => (v) => setValues((x) => ({ ...x, [id]: v }))
  const visible = (f) => !f.showIf || f.showIf(values)

  async function submit() {
    const e = {}
    for (const f of all.filter(visible)) {
      const v = values[f.id]
      if (f.required && (v === '' || v == null || (Array.isArray(v) && !v.length))) e[f.id] = 'Required.'
      else if (f.validate) {
        const msg = f.validate(v, values)
        if (msg) e[f.id] = msg
      }
    }
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    setFormError('')
    try {
      const href = await onSubmit(values)
      const what = title.replace(/^Create /, '')
      notify('success', successText || (title.startsWith('Create ') ? `${what[0].toUpperCase()}${what.slice(1)} created.` : `${title}: done.`))
      if (href) go(href.replace(/^#/, ''))
    } catch (err) {
      setFormError(`${err.name && err.name !== 'Error' ? `${err.name}: ` : ''}${err.message}`)
    }
    setBusy(false)
  }

  return (
    <ContentLayout header={<SpaceBetween size="m">{crumbs && <BreadcrumbGroup items={crumbs} />}<Header variant="h1" description={description}>{title}</Header></SpaceBetween>}>
      <form onSubmit={(ev) => { ev.preventDefault(); submit() }}>
        <Form
          errorText={formError}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button formAction="none" variant="link" href={cancelHref || (crumbs ? crumbs[crumbs.length - 2]?.href : '#/')}>Cancel</Button>
              <Button variant="primary" loading={busy}>{submitText}</Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            {info}
            {sections.map((s) => {
              const fields = s.fields.filter(visible)
              if (!fields.length) return null
              return (
                <Container key={s.title} header={<Header variant="h2" description={s.description}>{s.title}</Header>}>
                  <SpaceBetween size="l">
                    {fields.map((f) => (
                      <FormField key={f.id} label={f.label} description={f.description} constraintText={f.constraint} errorText={errors[f.id]} stretch={f.type === 'tiles' || f.type === 'code'}>
                        <FieldInput f={f} value={values[f.id]} set={set(f.id)} options={f.options ? (typeof f.options === 'function' ? f.options(values) : f.options) : f.filterOptions ? f.filterOptions(loaded[f.id] || [], values) : loaded[f.id] || []} />
                      </FormField>
                    ))}
                  </SpaceBetween>
                </Container>
              )
            })}
            {cli && <Container><Cli>{cli(values)}</Cli></Container>}
          </SpaceBetween>
        </Form>
      </form>
    </ContentLayout>
  )
}

// Small table for a detail-page tab.
export function SubTable({ title, description, items, columns, trackBy, actions, empty = 'None' }) {
  return (
    <Table
      header={<Header counter={items ? `(${items.length})` : ''} description={description} actions={actions}>{title}</Header>}
      items={items || []}
      trackBy={trackBy}
      columnDefinitions={columns}
      empty={<Box textAlign="center" color="text-body-secondary">{empty}</Box>}
      wrapLines
    />
  )
}

// Common option loaders.
export const loaders = {
  vpcs: async () => ((await aws('ec2', 'DescribeVpcs')).Vpcs || []).map((v) => ({ value: v.VpcId, label: `${v.VpcId}${tagName(v.Tags) ? ` (${tagName(v.Tags)})` : ''}`, description: `${v.CidrBlock}${v.IsDefault ? ' · default' : ''}` })),
  subnets: async () => ((await aws('ec2', 'DescribeSubnets')).Subnets || []).map((s) => ({ value: s.SubnetId, label: `${s.SubnetId}${tagName(s.Tags) ? ` (${tagName(s.Tags)})` : ''}`, description: `${s.AvailabilityZone} · ${s.CidrBlock} · ${s.VpcId}`, tags: [s.VpcId] })),
  securityGroups: async () => ((await aws('ec2', 'DescribeSecurityGroups')).SecurityGroups || []).map((g) => ({ value: g.GroupId, label: `${g.GroupId} (${g.GroupName})`, description: g.VpcId })),
  roles: async () => ((await aws('iam', 'ListRoles')).Roles || []).map((r) => ({ value: r.Arn, label: r.RoleName })),
  instances: async () => ((await aws('ec2', 'DescribeInstances')).Reservations || []).flatMap((r) => r.Instances).filter((i) => i.State?.Name !== 'terminated').map((i) => ({ value: i.InstanceId, label: `${i.InstanceId}${tagName(i.Tags) ? ` (${tagName(i.Tags)})` : ''}`, description: `${i.State?.Name} · ${i.Placement?.AvailabilityZone}` })),
  azs: async () => ((await aws('ec2', 'DescribeAvailabilityZones')).AvailabilityZones || []).map((z) => ({ value: z.ZoneName, label: z.ZoneName }))
}

// Turns '#/a/b' style hrefs into a crumb list quickly.
export const crumbs = (...pairs) => pairs.map(([text, href]) => ({ text, href }))
