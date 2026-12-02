// Amazon CloudWatch: metrics browser with charts, custom metrics, alarms (create, history, test state),
// dashboards rendered from their JSON body, log groups (streams, events, retention, metric filters), Logs Insights.
import React, { useEffect, useMemo, useState } from 'react'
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
import Table from '@cloudscape-design/components/table'
import LineChart from '@cloudscape-design/components/line-chart'
import Grid from '@cloudscape-design/components/grid'
import TextFilter from '@cloudscape-design/components/text-filter'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import { go, useNotify } from '../shell.jsx'
import { aws, fmtDate, fmtSize, ResourceTable, DetailPage, CreateForm, SubTable, Json, crumbs } from '../lib/kit.jsx'

const enc = encodeURIComponent
const dec = decodeURIComponent
const errText = (e) => `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`
const base = (text, href) => crumbs(['CloudWatch', '#/cloudwatch/alarms'], [text, href])
const STATS = ['Average', 'Sum', 'Minimum', 'Maximum', 'SampleCount', 'p90', 'p99'].map((s) => ({ value: s, label: s }))
const dimText = (d) => (d || []).map((x) => `${x.Name}=${x.Value}`).join(', ') || '(no dimensions)'
const metricKey = (m) => `${m.Namespace}|${m.MetricName}|${dimText(m.Dimensions)}`

const notes = {
  metrics: {
    title: 'Exam notes: CloudWatch metrics',
    body: (
      <div>
        <ul>
          <li>Services publish metrics automatically. EC2 basic monitoring: every 5 minutes; detailed: 1 minute (extra cost).</li>
          <li><b>Memory and disk usage are NOT default EC2 metrics</b>: install the CloudWatch agent (now configurable visually in the EC2 console, 2026).</li>
          <li>Custom metrics with PutMetricData; high-resolution down to 1 second.</li>
          <li>Statistics: Average, Sum, Min, Max, SampleCount, percentiles (p99). Metrics are kept 15 months (rolled up over time).</li>
        </ul>
      </div>
    )
  },
  alarms: {
    title: 'Exam notes: CloudWatch alarms',
    body: (
      <div>
        <ul>
          <li>States: <b>OK</b>, <b>ALARM</b>, <b>INSUFFICIENT_DATA</b>. "M out of N" datapoints reduces flapping.</li>
          <li>Actions: SNS notification, Auto Scaling policy, EC2 action (stop, terminate, reboot, <b>recover</b> onto new hardware), Systems Manager.</li>
          <li><b>Composite alarms</b> combine alarms with AND/OR to cut noise.</li>
          <li>Test notifications with <b>set-alarm-state</b>.</li>
          <li>EventBridge reacts to alarm state changes for richer automation.</li>
        </ul>
      </div>
    )
  },
  logs: {
    title: 'Exam notes: CloudWatch Logs',
    body: (
      <div>
        <ul>
          <li>Log groups hold streams. Set <b>retention</b> (never expire by default!) to control cost.</li>
          <li><b>Metric filters</b> turn log patterns (for example ERROR) into metrics you can alarm on.</li>
          <li><b>Logs Insights</b>: query language over logs (fields, filter, stats, sort).</li>
          <li><b>Subscription filters</b> stream logs in real time to Lambda, Kinesis Data Streams or Firehose (then S3/OpenSearch).</li>
          <li>Export to S3 for cheap long-term storage (not real time). Encrypt log groups with KMS.</li>
        </ul>
      </div>
    )
  }
}

async function series(metric, stat, period, hours) {
  const end = new Date()
  const start = new Date(end.getTime() - hours * 3600e3)
  const r = await aws('cloudwatch', 'GetMetricData', { StartTime: start, EndTime: end, MetricDataQueries: [{ Id: 'm1', MetricStat: { Metric: { Namespace: metric.Namespace, MetricName: metric.MetricName, Dimensions: metric.Dimensions || [] }, Period: period, Stat: stat } }] })
  const res = r.MetricDataResults?.[0] || {}
  return (res.Timestamps || []).map((t, i) => ({ x: new Date(t), y: res.Values[i] })).sort((a, b) => a.x - b.x)
}

function MetricChart({ metric, stat = 'Average', period = 60, hours = 3, height = 220, title, threshold }) {
  const [data, setData] = useState(null)
  useEffect(() => {
    let live = true
    series(metric, stat, period, hours).then((d) => live && setData(d)).catch(() => live && setData([]))
    return () => { live = false }
  }, [metricKey(metric), stat, period, hours])
  const s = [{ title: title || `${metric.MetricName} (${stat})`, type: 'line', data: data || [] }]
  if (threshold !== undefined && data?.length) s.push({ title: `Threshold ${threshold}`, type: 'threshold', y: threshold })
  return (
    <LineChart
      series={s}
      statusType={data ? 'finished' : 'loading'}
      height={height}
      xScaleType="time"
      xTitle="Time"
      yTitle={stat}
      hideFilter
      empty={<Box textAlign="center" color="inherit">No data points in the last {hours} hours</Box>}
      ariaLabel={metric.MetricName}
      i18nStrings={{ xTickFormatter: (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }}
    />
  )
}

// ================================================================ METRICS
function Metrics() {
  const notify = useNotify()
  const [all, setAll] = useState(null)
  const [ns, setNs] = useState(null)
  const [filter, setFilter] = useState('')
  const [picked, setPicked] = useState(null)
  const [stat, setStat] = useState(STATS[0])
  const [hours, setHours] = useState({ value: 3, label: '3 hours' })
  const [pub, setPub] = useState({ ns: 'Practice/App', name: 'Latency', dim: 'Service=api', value: '42' })
  const load = () => aws('cloudwatch', 'ListMetrics').then((r) => setAll(r.Metrics || [])).catch((e) => notify('error', errText(e)))
  useEffect(() => { load() }, [])
  const namespaces = useMemo(() => [...new Set((all || []).map((m) => m.Namespace))].sort().map((n) => ({ value: n, label: `${n} (${all.filter((m) => m.Namespace === n).length})` })), [all])
  const rows = (all || []).filter((m) => (!ns || m.Namespace === ns.value) && metricKey(m).toLowerCase().includes(filter.toLowerCase()))
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Every service's metrics, plus your custom ones.">All metrics</Header>
      {picked && (
        <Container header={<Header variant="h2" description={`${picked.Namespace} · ${dimText(picked.Dimensions)}`} actions={<SpaceBetween direction="horizontal" size="xs"><Select selectedOption={stat} onChange={({ detail }) => setStat(detail.selectedOption)} options={STATS} /><Select selectedOption={hours} onChange={({ detail }) => setHours(detail.selectedOption)} options={[{ value: 1, label: '1 hour' }, { value: 3, label: '3 hours' }, { value: 24, label: '1 day' }]} /><Button onClick={() => go(`/cloudwatch/alarms/create?m=${enc(JSON.stringify(picked))}`)}>Create alarm</Button></SpaceBetween>}>{picked.MetricName}</Header>}>
          <MetricChart metric={picked} stat={stat.value} hours={hours.value} period={hours.value > 3 ? 300 : 60} height={260} />
        </Container>
      )}
      <Table
        items={rows}
        loading={!all}
        trackBy={metricKey}
        selectionType="single"
        selectedItems={picked ? [picked] : []}
        onSelectionChange={({ detail }) => setPicked(detail.selectedItems[0])}
        filter={<SpaceBetween direction="horizontal" size="xs"><Select selectedOption={ns} onChange={({ detail }) => setNs(detail.selectedOption.value ? detail.selectedOption : null)} options={[{ value: '', label: 'All namespaces' }, ...namespaces]} placeholder="All namespaces" /><TextFilter filteringText={filter} filteringPlaceholder="Search metrics" onChange={({ detail }) => setFilter(detail.filteringText)} /></SpaceBetween>}
        header={<Header counter={all ? `(${rows.length})` : ''} description="Select a metric to graph it." actions={<Button iconName="refresh" ariaLabel="Refresh" onClick={load} />}>Browse</Header>}
        columnDefinitions={[{ id: 'ns', header: 'Namespace', cell: (m) => m.Namespace }, { id: 'n', header: 'Metric name', cell: (m) => m.MetricName }, { id: 'd', header: 'Dimensions', cell: (m) => dimText(m.Dimensions) }]}
        empty={<Box textAlign="center">No metrics</Box>}
      />
      <Container header={<Header variant="h2" description="PutMetricData: how apps send their own numbers." actions={<Button onClick={async () => {
        try {
          const [k, v] = pub.dim.split('=')
          await aws('cloudwatch', 'PutMetricData', { Namespace: pub.ns, MetricData: [{ MetricName: pub.name, Value: Number(pub.value), Unit: 'None', ...(k && v ? { Dimensions: [{ Name: k.trim(), Value: v.trim() }] } : {}) }] })
          notify('success', `Published ${pub.name}=${pub.value} to ${pub.ns}.`)
          load()
        } catch (e) { notify('error', errText(e)) }
      }}>Publish data point</Button>}>Publish a custom metric</Header>}>
        <ColumnLayout columns={4}>
          <FormField label="Namespace"><Input value={pub.ns} onChange={({ detail }) => setPub((p) => ({ ...p, ns: detail.value }))} /></FormField>
          <FormField label="Metric name"><Input value={pub.name} onChange={({ detail }) => setPub((p) => ({ ...p, name: detail.value }))} /></FormField>
          <FormField label="Dimension (Name=Value)"><Input value={pub.dim} onChange={({ detail }) => setPub((p) => ({ ...p, dim: detail.value }))} /></FormField>
          <FormField label="Value"><Input value={pub.value} onChange={({ detail }) => setPub((p) => ({ ...p, value: detail.value }))} /></FormField>
        </ColumnLayout>
      </Container>
    </SpaceBetween>
  )
}

// ================================================================ ALARMS
const STATE_TYPE = { OK: 'success', ALARM: 'error', INSUFFICIENT_DATA: 'pending' }
const AlarmState = ({ v }) => <StatusIndicator type={STATE_TYPE[v] || 'info'}>{v === 'INSUFFICIENT_DATA' ? 'Insufficient data' : v === 'ALARM' ? 'In alarm' : v}</StatusIndicator>
const OPS = { GreaterThanThreshold: '>', GreaterThanOrEqualToThreshold: '>=', LessThanThreshold: '<', LessThanOrEqualToThreshold: '<=' }

function Alarms() {
  return (
    <ResourceTable
      title="Alarms"
      description="Watch a metric and act when it crosses a threshold."
      help={notes.alarms}
      load={async () => {
        const r = await aws('cloudwatch', 'DescribeAlarms', { AlarmTypes: ['MetricAlarm', 'CompositeAlarm'] })
        return [...(r.MetricAlarms || []), ...(r.CompositeAlarms || []).map((c) => ({ ...c, composite: true }))]
      }}
      trackBy="AlarmName"
      nameOf={(a) => a.AlarmName}
      createHref="#/cloudwatch/alarms/create"
      createText="Create alarm"
      what="alarm"
      remove={(a) => aws('cloudwatch', 'DeleteAlarms', { AlarmNames: [a.AlarmName] })}
      actions={(sel) => [
        { id: 'alarm', text: 'Set state to ALARM (test notifications)', disabled: sel.length !== 1, done: 'State set to ALARM. Actions fire; it re-evaluates on the next period.', run: async ([a]) => aws('cloudwatch', 'SetAlarmState', { AlarmName: a.AlarmName, StateValue: 'ALARM', StateReason: 'Manual test from the practice console' }) },
        { id: 'ok', text: 'Set state to OK', disabled: sel.length !== 1, done: 'State set to OK.', run: async ([a]) => aws('cloudwatch', 'SetAlarmState', { AlarmName: a.AlarmName, StateValue: 'OK', StateReason: 'Manual reset' }) }
      ]}
      columns={[
        { id: 'n', header: 'Name', cell: (a) => <Link href={`#/cloudwatch/alarms/${enc(a.AlarmName)}`}>{a.AlarmName}</Link> },
        { id: 's', header: 'State', cell: (a) => <AlarmState v={a.StateValue} /> },
        { id: 'c', header: 'Conditions', cell: (a) => (a.composite ? a.AlarmRule : `${a.MetricName} ${OPS[a.ComparisonOperator] || a.ComparisonOperator} ${a.Threshold} for ${a.DatapointsToAlarm || a.EvaluationPeriods} datapoints within ${Math.round((a.Period * a.EvaluationPeriods) / 60)} minutes`) },
        { id: 'a', header: 'Actions', cell: (a) => ((a.AlarmActions || []).length ? `${a.AlarmActions.length} action(s)` : 'No actions') },
        { id: 'u', header: 'Last state update', cell: (a) => fmtDate(a.StateUpdatedTimestamp) }
      ]}
    />
  )
}

function CreateAlarm() {
  const preset = (() => { try { return JSON.parse(dec(new URLSearchParams(window.location.hash.split('?')[1] || '').get('m') || '')) } catch { return null } })()
  return (
    <CreateForm
      crumbs={base('Alarms', '#/cloudwatch/alarms').concat({ text: 'Create alarm', href: '#/cloudwatch/alarms/create' })}
      title="Create alarm"
      description="Specify metric and conditions, then actions, then a name."
      help={notes.alarms}
      sections={[
        { title: 'Metric', fields: [
          { id: 'metric', label: 'Metric', type: 'select', required: true, default: preset ? metricKey(preset) : '', loadOptions: async () => ((await aws('cloudwatch', 'ListMetrics')).Metrics || []).map((m) => ({ value: metricKey(m), label: `${m.Namespace} · ${m.MetricName}`, description: dimText(m.Dimensions), m })) },
          { id: 'stat', label: 'Statistic', type: 'select', default: 'Average', options: STATS },
          { id: 'period', label: 'Period', type: 'select', default: '60', options: [{ value: '10', label: '10 seconds (high resolution)' }, { value: '60', label: '1 minute' }, { value: '300', label: '5 minutes' }, { value: '3600', label: '1 hour' }] }
        ] },
        { title: 'Conditions', fields: [
          { id: 'op', label: 'Whenever the metric is…', type: 'radio', default: 'GreaterThanThreshold', options: Object.entries(OPS).map(([k, v]) => ({ value: k, label: `${{ '>': 'Greater', '>=': 'Greater/Equal', '<': 'Lower', '<=': 'Lower/Equal' }[v]} (${v})` })) },
          { id: 'threshold', label: 'than…', type: 'number', default: 80, required: true },
          { id: 'dta', label: 'Datapoints to alarm', type: 'number', default: 1, description: 'M out of N: alarm when M of the last N periods breach.' },
          { id: 'evals', label: 'Evaluation periods (N)', type: 'number', default: 1 },
          { id: 'missing', label: 'Missing data treatment', type: 'select', default: 'missing', options: [{ value: 'missing', label: 'Treat missing data as missing' }, { value: 'notBreaching', label: 'Treat missing data as good (not breaching)' }, { value: 'breaching', label: 'Treat missing data as bad (breaching)' }, { value: 'ignore', label: 'Ignore (keep current state)' }] }
        ] },
        { title: 'Configure actions', fields: [
          { id: 'sns', label: 'Send a notification to the SNS topic (in ALARM)', type: 'select', loadOptions: async () => [{ value: '', label: 'No notification' }, ...((await aws('sns', 'ListTopics')).Topics || []).map((t) => ({ value: t.TopicArn, label: t.TopicArn.split(':').pop() }))] },
          { id: 'ok', label: 'Also notify when back to OK', type: 'toggle', default: false, showIf: (v) => !!v.sns }
        ] },
        { title: 'Name and description', fields: [
          { id: 'name', label: 'Alarm name', required: true, placeholder: 'high-cpu-web' },
          { id: 'desc', label: 'Alarm description', placeholder: 'CPU above 80% for 5 minutes' }
        ] }
      ]}
      submitText="Create alarm"
      onSubmit={async (v) => {
        const m = ((await aws('cloudwatch', 'ListMetrics')).Metrics || []).find((x) => metricKey(x) === v.metric) || preset
        if (!m) throw new Error('Pick a metric.')
        if (v.dta > v.evals) throw new Error('Datapoints to alarm cannot be more than evaluation periods.')
        await aws('cloudwatch', 'PutMetricAlarm', {
          AlarmName: v.name, AlarmDescription: v.desc || undefined, Namespace: m.Namespace, MetricName: m.MetricName, Dimensions: m.Dimensions || [],
          ...(v.stat.startsWith('p') ? { ExtendedStatistic: v.stat } : { Statistic: v.stat }), Period: Number(v.period), EvaluationPeriods: v.evals, DatapointsToAlarm: v.dta,
          Threshold: v.threshold, ComparisonOperator: v.op, TreatMissingData: v.missing, ...(v.sns ? { AlarmActions: [v.sns], ...(v.ok ? { OKActions: [v.sns] } : {}) } : {})
        })
        return `#/cloudwatch/alarms/${enc(v.name)}`
      }}
      cli={(v) => `aws cloudwatch put-metric-alarm --alarm-name ${v.name || 'NAME'} --statistic ${v.stat} --period ${v.period} --evaluation-periods ${v.evals} --datapoints-to-alarm ${v.dta} --threshold ${v.threshold} --comparison-operator ${v.op} --treat-missing-data ${v.missing}${v.sns ? ` --alarm-actions ${v.sns}` : ''} --namespace NS --metric-name METRIC`}
    />
  )
}

function AlarmPage({ name }) {
  return (
    <DetailPage
      crumbs={base('Alarms', '#/cloudwatch/alarms').concat({ text: name, href: `#/cloudwatch/alarms/${enc(name)}` })}
      help={notes.alarms}
      load={async () => {
        const r = await aws('cloudwatch', 'DescribeAlarms', { AlarmNames: [name], AlarmTypes: ['MetricAlarm', 'CompositeAlarm'] })
        const a = r.MetricAlarms?.[0] || { ...r.CompositeAlarms?.[0], composite: true }
        if (!a.AlarmName) throw Object.assign(new Error(`Alarm ${name} not found`), { name: 'NotFound' })
        const hist = (await aws('cloudwatch', 'DescribeAlarmHistory', { AlarmName: name, MaxRecords: 30 })).AlarmHistoryItems || []
        return { ...a, hist }
      }}
      title={(a) => a.AlarmName}
      description={(a) => a.AlarmDescription}
      summary={(a) => [
        { label: 'State', value: <AlarmState v={a.StateValue} /> },
        { label: 'Reason', value: a.StateReason },
        { label: 'Threshold', value: a.composite ? a.AlarmRule : `${a.MetricName} ${OPS[a.ComparisonOperator]} ${a.Threshold} (${a.Statistic || a.ExtendedStatistic}, ${a.Period}s, ${a.DatapointsToAlarm || a.EvaluationPeriods}/${a.EvaluationPeriods})` },
        { label: 'Missing data', value: a.TreatMissingData || 'missing' },
        { label: 'Actions', value: (a.AlarmActions || []).map((x) => x.split(':').pop()).join(', ') || 'None' },
        { label: 'Last change', value: fmtDate(a.StateUpdatedTimestamp) }
      ]}
      remove={(a) => aws('cloudwatch', 'DeleteAlarms', { AlarmNames: [a.AlarmName] })}
      nameOf={(a) => a.AlarmName}
      afterDelete="#/cloudwatch/alarms"
      what="alarm"
      tabs={(a) => [
        ...(a.composite ? [] : [{ id: 'graph', label: 'Graph', content: <Container><MetricChart metric={{ Namespace: a.Namespace, MetricName: a.MetricName, Dimensions: a.Dimensions }} stat={a.Statistic || a.ExtendedStatistic} period={a.Period} threshold={a.Threshold} /></Container> }]),
        { id: 'hist', label: 'History', content: <SubTable title="History" items={a.hist.map((h, i) => ({ ...h, k: i }))} trackBy="k" columns={[{ id: 't', header: 'Date', cell: (h) => fmtDate(h.Timestamp) }, { id: 'ty', header: 'Type', cell: (h) => h.HistoryItemType }, { id: 's', header: 'Description', cell: (h) => h.HistorySummary }]} empty="No history." /> }
      ]}
    />
  )
}

// ================================================================ DASHBOARDS
function Dashboards() {
  return (
    <ResourceTable
      title="Dashboards"
      description="Shared views of metrics and alarms."
      help={notes.metrics}
      load={async () => (await aws('cloudwatch', 'ListDashboards')).DashboardEntries || []}
      trackBy="DashboardName"
      nameOf={(d) => d.DashboardName}
      createHref="#/cloudwatch/dashboards/create"
      createText="Create dashboard"
      what="dashboard"
      remove={(d) => aws('cloudwatch', 'DeleteDashboards', { DashboardNames: [d.DashboardName] })}
      columns={[
        { id: 'n', header: 'Name', cell: (d) => <Link href={`#/cloudwatch/dashboards/${enc(d.DashboardName)}`}>{d.DashboardName}</Link> },
        { id: 'm', header: 'Last updated', cell: (d) => fmtDate(d.LastModified) },
        { id: 's', header: 'Size', cell: (d) => fmtSize(d.Size) }
      ]}
    />
  )
}

function CreateDashboard() {
  return (
    <CreateForm
      crumbs={base('Dashboards', '#/cloudwatch/dashboards').concat({ text: 'Create', href: '#/cloudwatch/dashboards/create' })}
      title="Create dashboard"
      description="Start with up to four metric widgets. The dashboard is stored as JSON."
      help={notes.metrics}
      sections={[{ title: 'Dashboard', fields: [
        { id: 'name', label: 'Dashboard name', required: true, placeholder: 'web-tier', validate: (v) => (/^[\w-]{1,255}$/.test(v) ? '' : 'Letters, numbers, - and _.') },
        { id: 'metrics', label: 'Metric widgets', type: 'multiselect', required: true, loadOptions: async () => ((await aws('cloudwatch', 'ListMetrics')).Metrics || []).map((m) => ({ value: JSON.stringify(m), label: `${m.Namespace} · ${m.MetricName}`, description: dimText(m.Dimensions) })), description: 'One line chart per metric.' }
      ] }]}
      submitText="Create dashboard"
      onSubmit={async (v) => {
        const widgets = v.metrics.slice(0, 8).map((s, i) => {
          const m = JSON.parse(s)
          return { type: 'metric', x: (i % 2) * 12, y: Math.floor(i / 2) * 6, width: 12, height: 6, properties: { metrics: [[m.Namespace, m.MetricName, ...(m.Dimensions || []).flatMap((d) => [d.Name, d.Value])]], region: 'us-east-1', stat: 'Average', period: 60, title: m.MetricName } }
        })
        await aws('cloudwatch', 'PutDashboard', { DashboardName: v.name, DashboardBody: JSON.stringify({ widgets }) })
        return `#/cloudwatch/dashboards/${enc(v.name)}`
      }}
    />
  )
}

function DashboardView({ name }) {
  return (
    <DetailPage
      crumbs={base('Dashboards', '#/cloudwatch/dashboards').concat({ text: name, href: `#/cloudwatch/dashboards/${enc(name)}` })}
      help={notes.metrics}
      load={async () => JSON.parse((await aws('cloudwatch', 'GetDashboard', { DashboardName: name })).DashboardBody || '{}')}
      title={() => name}
      remove={() => aws('cloudwatch', 'DeleteDashboards', { DashboardNames: [name] })}
      nameOf={() => name}
      afterDelete="#/cloudwatch/dashboards"
      what="dashboard"
      tabs={(body) => [
        {
          id: 'widgets',
          label: 'Widgets',
          content: (
            <Grid gridDefinition={(body.widgets || []).map((w) => ({ colspan: { default: 12, m: Math.min(12, w.width || 12) } }))}>
              {(body.widgets || []).map((w, i) => {
                if (w.type !== 'metric') return <Container key={i}><Box>{w.properties?.markdown || w.type}</Box></Container>
                const [nsx, mn, ...dims] = w.properties.metrics[0]
                const Dimensions = []
                for (let j = 0; j + 1 < dims.length; j += 2) if (typeof dims[j] === 'string') Dimensions.push({ Name: dims[j], Value: dims[j + 1] })
                return <Container key={i} header={<Header variant="h3">{w.properties.title || mn}</Header>}><MetricChart metric={{ Namespace: nsx, MetricName: mn, Dimensions }} stat={w.properties.stat || 'Average'} period={w.properties.period || 60} height={180} /></Container>
              })}
            </Grid>
          )
        },
        { id: 'json', label: 'Source (JSON)', content: <Container><Json value={body} /></Container> }
      ]}
    />
  )
}

// ================================================================ LOGS
function LogGroups() {
  return (
    <ResourceTable
      title="Log groups"
      description="Collections of log streams with shared retention and permissions."
      help={notes.logs}
      load={async () => (await aws('logs', 'DescribeLogGroups')).logGroups || []}
      trackBy="logGroupName"
      nameOf={(g) => g.logGroupName}
      createHref="#/cloudwatch/logs/create"
      createText="Create log group"
      what="log group"
      remove={(g) => aws('logs', 'DeleteLogGroup', { logGroupName: g.logGroupName })}
      columns={[
        { id: 'n', header: 'Log group', cell: (g) => <Link href={`#/cloudwatch/logs/g/${enc(g.logGroupName)}`}>{g.logGroupName}</Link> },
        { id: 'r', header: 'Retention', cell: (g) => (g.retentionInDays ? `${g.retentionInDays} days` : 'Never expire') },
        { id: 'c', header: 'Log class', cell: (g) => g.logGroupClass || 'STANDARD' },
        { id: 'm', header: 'Metric filters', cell: (g) => g.metricFilterCount ?? 0 },
        { id: 's', header: 'Stored bytes', cell: (g) => fmtSize(g.storedBytes) },
        { id: 't', header: 'Creation time', cell: (g) => fmtDate(g.creationTime) }
      ]}
    />
  )
}

function CreateLogGroup() {
  return (
    <CreateForm
      crumbs={base('Log groups', '#/cloudwatch/logs').concat({ text: 'Create', href: '#/cloudwatch/logs/create' })}
      title="Create log group"
      help={notes.logs}
      sections={[{ title: 'Log group details', fields: [
        { id: 'name', label: 'Log group name', required: true, placeholder: '/app/web' },
        { id: 'ret', label: 'Retention setting', type: 'select', default: '30', options: [{ value: '', label: 'Never expire' }, ...[1, 7, 14, 30, 90, 180, 365, 731, 3653].map((d) => ({ value: String(d), label: `${d} days` }))] },
        { id: 'cls', label: 'Log class', type: 'radio', default: 'STANDARD', options: [{ value: 'STANDARD', label: 'Standard', description: 'All features.' }, { value: 'INFREQUENT_ACCESS', label: 'Infrequent Access', description: '50% cheaper ingestion; fewer features.' }] }
      ] }]}
      submitText="Create"
      onSubmit={async (v) => {
        await aws('logs', 'CreateLogGroup', { logGroupName: v.name, logGroupClass: v.cls })
        if (v.ret) await aws('logs', 'PutRetentionPolicy', { logGroupName: v.name, retentionInDays: Number(v.ret) })
        return `#/cloudwatch/logs/g/${enc(v.name)}`
      }}
    />
  )
}

function LogGroupPage({ name }) {
  const notify = useNotify()
  const [stream, setStream] = useState(null)
  const [events, setEvents] = useState([])
  const [pattern, setPattern] = useState('ERROR')
  const [found, setFound] = useState(null)
  const [mf, setMf] = useState({ name: 'errors', pattern: 'ERROR', metric: 'AppErrors', ns: 'Practice/App' })
  const [msg, setMsg] = useState('ERROR payment timeout')
  const openStream = async (s) => { setStream(s); setEvents((await aws('logs', 'GetLogEvents', { logGroupName: name, logStreamName: s, limit: 100, startFromHead: true })).events || []) }
  return (
    <DetailPage
      crumbs={base('Log groups', '#/cloudwatch/logs').concat({ text: name, href: `#/cloudwatch/logs/g/${enc(name)}` })}
      help={notes.logs}
      load={async () => {
        const g = ((await aws('logs', 'DescribeLogGroups', { logGroupNamePrefix: name })).logGroups || []).find((x) => x.logGroupName === name)
        if (!g) throw Object.assign(new Error(`Log group ${name} not found`), { name: 'NotFound' })
        const streams = (await aws('logs', 'DescribeLogStreams', { logGroupName: name, orderBy: 'LastEventTime', descending: true })).logStreams || []
        const filters = (await aws('logs', 'DescribeMetricFilters', { logGroupName: name })).metricFilters || []
        return { ...g, streams, filters }
      }}
      title={() => name}
      summary={(g) => [
        { label: 'Retention', value: g.retentionInDays ? `${g.retentionInDays} days` : 'Never expire' },
        { label: 'Stored bytes', value: fmtSize(g.storedBytes) },
        { label: 'Log class', value: g.logGroupClass || 'STANDARD' },
        { label: 'ARN', value: g.arn }
      ]}
      remove={() => aws('logs', 'DeleteLogGroup', { logGroupName: name })}
      nameOf={() => name}
      afterDelete="#/cloudwatch/logs"
      what="log group"
      tabs={(g, reload) => [
        {
          id: 'streams',
          label: 'Log streams',
          content: (
            <SpaceBetween size="l">
              <SubTable title="Log streams" items={g.streams} trackBy="logStreamName" columns={[{ id: 'n', header: 'Log stream', cell: (s) => <Link onFollow={() => openStream(s.logStreamName)}>{s.logStreamName}</Link> }, { id: 't', header: 'Last event time', cell: (s) => fmtDate(s.lastEventTimestamp) }]} empty="No streams yet." />
              <Container header={<Header variant="h3" description="Writes a line to the practice-console stream (PutLogEvents)." actions={<Button onClick={async () => {
                try {
                  const sname = 'practice-console'
                  await aws('logs', 'CreateLogStream', { logGroupName: name, logStreamName: sname }).catch(() => {})
                  await aws('logs', 'PutLogEvents', { logGroupName: name, logStreamName: sname, logEvents: [{ timestamp: Date.now(), message: msg }] })
                  notify('success', 'Log event written.')
                  reload()
                } catch (e) { notify('error', errText(e)) }
              }}>Write log event</Button>}>Write a test event</Header>}>
                <Input value={msg} onChange={({ detail }) => setMsg(detail.value)} />
              </Container>
              {stream && <Container header={<Header variant="h2">{stream}</Header>}><Json value={events.map((e) => `${new Date(e.timestamp).toISOString()}  ${e.message.trimEnd()}`).join('\n') || '(empty)'} /></Container>}
            </SpaceBetween>
          )
        },
        {
          id: 'search',
          label: 'Search log group',
          content: (
            <Container header={<Header variant="h2" description="Filter pattern syntax: ERROR, &quot;timed out&quot;, ?ERROR ?WARN, { $.level = &quot;error&quot; }" actions={<Button variant="primary" onClick={async () => { try { setFound((await aws('logs', 'FilterLogEvents', { logGroupName: name, filterPattern: pattern, limit: 100 })).events || []) } catch (e) { notify('error', errText(e)) } }}>Search</Button>}>Filter events</Header>}>
              <SpaceBetween size="s">
                <Input value={pattern} onChange={({ detail }) => setFound(null) || setPattern(detail.value)} />
                {found && <Json value={found.map((e) => `${new Date(e.timestamp).toISOString()}  [${e.logStreamName}]  ${e.message.trimEnd()}`).join('\n') || 'No matches.'} />}
              </SpaceBetween>
            </Container>
          )
        },
        {
          id: 'mf',
          label: 'Metric filters',
          content: (
            <SpaceBetween size="l">
              <SubTable title="Metric filters" description="Each matching log line adds 1 (or a value) to a metric you can alarm on." items={g.filters} trackBy="filterName" columns={[{ id: 'n', header: 'Filter name', cell: (f) => f.filterName }, { id: 'p', header: 'Pattern', cell: (f) => f.filterPattern }, { id: 'm', header: 'Metric', cell: (f) => (f.metricTransformations || []).map((t) => `${t.metricNamespace}/${t.metricName}`).join(', ') }, { id: 'x', header: '', cell: (f) => <Button variant="inline-link" onClick={async () => { await aws('logs', 'DeleteMetricFilter', { logGroupName: name, filterName: f.filterName }).catch((e) => notify('error', errText(e))); reload() }}>Delete</Button> }]} empty="No metric filters." />
              <Container header={<Header variant="h3" actions={<Button onClick={async () => { try { await aws('logs', 'PutMetricFilter', { logGroupName: name, filterName: mf.name, filterPattern: mf.pattern, metricTransformations: [{ metricName: mf.metric, metricNamespace: mf.ns, metricValue: '1', defaultValue: 0 }] }); notify('success', `Metric filter ${mf.name} created: ${mf.ns}/${mf.metric}.`); reload() } catch (e) { notify('error', errText(e)) } }}>Create metric filter</Button>}>Create metric filter</Header>}>
                <ColumnLayout columns={4}>
                  <FormField label="Filter name"><Input value={mf.name} onChange={({ detail }) => setMf((x) => ({ ...x, name: detail.value }))} /></FormField>
                  <FormField label="Filter pattern"><Input value={mf.pattern} onChange={({ detail }) => setMf((x) => ({ ...x, pattern: detail.value }))} /></FormField>
                  <FormField label="Metric namespace"><Input value={mf.ns} onChange={({ detail }) => setMf((x) => ({ ...x, ns: detail.value }))} /></FormField>
                  <FormField label="Metric name"><Input value={mf.metric} onChange={({ detail }) => setMf((x) => ({ ...x, metric: detail.value }))} /></FormField>
                </ColumnLayout>
              </Container>
            </SpaceBetween>
          )
        },
        {
          id: 'ret',
          label: 'Retention',
          content: (
            <Container header={<Header variant="h2" description="Logs never expire by default, which keeps costing money.">Retention</Header>}>
              <SpaceBetween direction="horizontal" size="xs">
                {[7, 30, 90, 365].map((d) => <Button key={d} onClick={async () => { try { await aws('logs', 'PutRetentionPolicy', { logGroupName: name, retentionInDays: d }); notify('success', `Retention set to ${d} days.`); reload() } catch (e) { notify('error', errText(e)) } }}>{d} days</Button>)}
                <Button onClick={async () => { try { await aws('logs', 'DeleteRetentionPolicy', { logGroupName: name }); notify('success', 'Retention removed: never expire.'); reload() } catch (e) { notify('error', errText(e)) } }}>Never expire</Button>
              </SpaceBetween>
            </Container>
          )
        }
      ]}
    />
  )
}

const SAMPLES = [
  { label: '25 most recent events', q: 'fields @timestamp, @message\n| sort @timestamp desc\n| limit 25' },
  { label: 'Count errors', q: 'fields @timestamp, @message\n| filter @message like /ERROR/\n| stats count() as errors' },
  { label: 'Errors per 5 minutes', q: 'filter @message like /ERROR/\n| stats count() as errors by bin(5m)' },
  { label: 'Lambda: slowest invocations', q: 'filter @type = "REPORT"\n| fields @requestId, @duration\n| sort @duration desc\n| limit 10' }
]

function Insights() {
  const notify = useNotify()
  const [groups, setGroups] = useState([])
  const [group, setGroup] = useState(null)
  const [query, setQuery] = useState(SAMPLES[0].q)
  const [res, setRes] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { aws('logs', 'DescribeLogGroups').then((r) => setGroups((r.logGroups || []).map((g) => ({ value: g.logGroupName, label: g.logGroupName })))) }, [])
  async function run() {
    if (!group) return notify('error', 'Pick a log group.')
    setBusy(true)
    try {
      const now = Math.floor(Date.now() / 1000)
      const { queryId } = await aws('logs', 'StartQuery', { logGroupNames: [group.value], startTime: now - 86400, endTime: now + 60, queryString: query })
      let out
      for (let i = 0; i < 15; i++) {
        out = await aws('logs', 'GetQueryResults', { queryId })
        if (['Complete', 'Failed', 'Cancelled'].includes(out.status)) break
        await new Promise((r) => setTimeout(r, 700))
      }
      setRes(out)
    } catch (e) { notify('error', errText(e)) }
    setBusy(false)
  }
  const rows = (res?.results || []).map((r, i) => ({ k: i, ...Object.fromEntries(r.filter((f) => f.field !== '@ptr').map((f) => [f.field, f.value])) }))
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r).filter((k) => k !== 'k')))]
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Query your logs with a purpose-built language. Billed per GB scanned.">Logs Insights</Header>
      <Container header={<Header variant="h2" actions={<SpaceBetween direction="horizontal" size="xs"><Select selectedOption={null} placeholder="Sample queries" options={SAMPLES.map((s) => ({ value: s.q, label: s.label }))} onChange={({ detail }) => setQuery(detail.selectedOption.value)} /><Button variant="primary" loading={busy} onClick={run}>Run query</Button></SpaceBetween>}>Query (last 24 hours)</Header>}>
        <SpaceBetween size="s">
          <Select selectedOption={group} onChange={({ detail }) => setGroup(detail.selectedOption)} options={groups} placeholder="Select log group" empty="No log groups" />
          <div className="policy-json"><Textarea value={query} onChange={({ detail }) => setQuery(detail.value)} rows={5} spellcheck={false} /></div>
        </SpaceBetween>
      </Container>
      {res && <Table header={<Header counter={`(${rows.length})`} description={`Status ${res.status} · records scanned ${res.statistics?.recordsScanned ?? '-'}`}>Logs</Header>} items={rows} trackBy="k" wrapLines columnDefinitions={cols.map((c) => ({ id: c, header: c, cell: (r) => r[c] }))} empty={<Box textAlign="center">No results</Box>} />}
    </SpaceBetween>
  )
}

// ================================================================ registry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
export default {
  id: 'cloudwatch',
  section: 'Management and governance',
  group: 'CloudWatch',
  nav: [
    { text: 'Dashboards', href: '#/cloudwatch/dashboards' },
    { text: 'All alarms', href: '#/cloudwatch/alarms' },
    { text: 'All metrics', href: '#/cloudwatch/metrics' },
    { text: 'Log groups', href: '#/cloudwatch/logs' },
    { text: 'Logs Insights', href: '#/cloudwatch/insights' }
  ],
  home: { key: 'cloudwatch', name: 'CW', color: '#E7157B', href: '#/cloudwatch/alarms' },
  routes: [
    r(/^\/cloudwatch\/metrics$/, () => <Metrics />, '#/cloudwatch/metrics', 'default', 'CloudWatch metrics'),
    r(/^\/cloudwatch\/alarms$/, () => <Alarms />, '#/cloudwatch/alarms', 'table', 'CloudWatch alarms'),
    r(/^\/cloudwatch\/alarms\/create/, () => <CreateAlarm />, '#/cloudwatch/alarms', 'form', 'Create alarm'),
    r(/^\/cloudwatch\/alarms\/([^/?]+)$/, (m) => <AlarmPage name={dec(m[1])} />, '#/cloudwatch/alarms', 'default', (m) => `Alarm ${dec(m[1])}`),
    r(/^\/cloudwatch\/dashboards$/, () => <Dashboards />, '#/cloudwatch/dashboards', 'table', 'CloudWatch dashboards'),
    r(/^\/cloudwatch\/dashboards\/create$/, () => <CreateDashboard />, '#/cloudwatch/dashboards', 'form', 'Create dashboard'),
    r(/^\/cloudwatch\/dashboards\/([^/]+)$/, (m) => <DashboardView name={dec(m[1])} />, '#/cloudwatch/dashboards', 'default', (m) => `Dashboard ${dec(m[1])}`),
    r(/^\/cloudwatch\/logs$/, () => <LogGroups />, '#/cloudwatch/logs', 'table', 'Log groups'),
    r(/^\/cloudwatch\/logs\/create$/, () => <CreateLogGroup />, '#/cloudwatch/logs', 'form', 'Create log group'),
    r(/^\/cloudwatch\/logs\/g\/(.+)$/, (m) => <LogGroupPage name={dec(m[1])} />, '#/cloudwatch/logs', 'default', (m) => `Logs ${dec(m[1])}`),
    r(/^\/cloudwatch\/insights$/, () => <Insights />, '#/cloudwatch/insights', 'default', 'Logs Insights')
  ],
  tasks: [{ title: 'Get alerted before users notice', sub: 'With a CloudWatch alarm + SNS · 4 mins', href: '#/cloudwatch/alarms/create', check: async () => ((await aws('cloudwatch', 'DescribeAlarms')).MetricAlarms || []).some((a) => (a.AlarmActions || []).length) }]
}
