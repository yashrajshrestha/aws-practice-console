// EC2 Auto Scaling: groups, capacity, scaling policies, activity, instance refresh, lifecycle hooks, warm pools.
import React, { useEffect, useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Input from '@cloudscape-design/components/input'
import Select from '@cloudscape-design/components/select'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import FormField from '@cloudscape-design/components/form-field'
import { useNotify } from '../shell.jsx'
import { aws, fmtDate, State, ResourceTable, DetailPage, CreateForm, SubTable, NotInEmulator, loaders, crumbs } from '../lib/kit.jsx'

const base = (text, href) => crumbs(['EC2', '#/ec2'], [text, href])
const enc = encodeURIComponent
const dec = decodeURIComponent

const notes = {
  title: 'Exam notes: Auto Scaling',
  body: (
    <div>
      <ul>
        <li>Keeps between <b>min</b> and <b>max</b> instances, aiming for <b>desired</b>. Spread it over several AZs; it rebalances across them.</li>
        <li>Needs a <b>launch template</b> (launch configurations are legacy).</li>
        <li><b>Target tracking</b>: "keep average CPU at 50%". Simplest and usually right. <b>Step</b> scaling: different sizes of change per alarm level. <b>Scheduled</b>: known patterns (9 am Monday). <b>Predictive</b>: machine learning on daily/weekly cycles.</li>
        <li>Health checks: EC2 status by default; turn on <b>ELB health checks</b> so instances failing the load balancer check get replaced.</li>
        <li><b>Cooldown / warm-up</b>: stop scaling again before new instances start helping.</li>
        <li><b>Lifecycle hooks</b>: pause an instance at launch or termination (install software, copy logs).</li>
        <li><b>Warm pools</b>: pre-initialised stopped instances for faster scale-out. <b>Instance refresh</b>: rolling replacement after a template change.</li>
        <li>Mixed instances + Spot with <b>price-capacity-optimized</b> allocation cut cost.</li>
        <li>Termination order (default): AZ with most instances → oldest launch template → closest to next billing hour.</li>
      </ul>
    </div>
  )
}

// ================================================================ LIST
function Groups() {
  return (
    <ResourceTable
      title="Auto Scaling groups"
      description="Keep the right number of healthy instances running, automatically."
      help={notes}
      load={async () => (await aws('autoscaling', 'DescribeAutoScalingGroups')).AutoScalingGroups || []}
      trackBy="AutoScalingGroupName"
      nameOf={(g) => g.AutoScalingGroupName}
      createHref="#/asg/create"
      createText="Create Auto Scaling group"
      what="Auto Scaling group"
      remove={(g) => aws('autoscaling', 'DeleteAutoScalingGroup', { AutoScalingGroupName: g.AutoScalingGroupName, ForceDelete: true })}
      deleteWarning={(g) => `This also terminates its ${g?.Instances?.length || 0} instance(s).`}
      columns={[
        { id: 'name', header: 'Name', cell: (g) => <Link href={`#/asg/${enc(g.AutoScalingGroupName)}`}>{g.AutoScalingGroupName}</Link> },
        { id: 'lt', header: 'Launch template/configuration', cell: (g) => (g.LaunchTemplate ? `${g.LaunchTemplate.LaunchTemplateName || g.LaunchTemplate.LaunchTemplateId} | Version ${g.LaunchTemplate.Version}` : g.MixedInstancesPolicy ? 'Mixed instances policy' : g.LaunchConfigurationName || '-') },
        { id: 'inst', header: 'Instances', cell: (g) => (g.Instances || []).length },
        { id: 'status', header: 'Status', cell: (g) => (g.Status ? <State value={g.Status} /> : '-') },
        { id: 'desired', header: 'Desired capacity', cell: (g) => g.DesiredCapacity },
        { id: 'min', header: 'Min', cell: (g) => g.MinSize },
        { id: 'max', header: 'Max', cell: (g) => g.MaxSize },
        { id: 'az', header: 'Availability Zones', cell: (g) => (g.AvailabilityZones || []).join(', ') },
        { id: 'created', header: 'Creation time', cell: (g) => fmtDate(g.CreatedTime) }
      ]}
    />
  )
}

// ================================================================ CREATE
function CreateGroup() {
  return (
    <CreateForm
      crumbs={base('Auto Scaling groups', '#/asg').concat({ text: 'Create', href: '#/asg/create' })}
      title="Create Auto Scaling group"
      description="Template → network → load balancing → group size and scaling."
      help={notes}
      sections={[
        { title: 'Step 1: Choose launch template', fields: [
          { id: 'name', label: 'Auto Scaling group name', required: true, placeholder: 'web-asg' },
          { id: 'lt', label: 'Launch template', type: 'select', required: true, loadOptions: async () => ((await aws('ec2', 'DescribeLaunchTemplates')).LaunchTemplates || []).map((t) => ({ value: t.LaunchTemplateId, label: t.LaunchTemplateName, description: `${t.LaunchTemplateId} · default v${t.DefaultVersionNumber} · latest v${t.LatestVersionNumber}` })), empty: 'Create a launch template under EC2 first' },
          { id: 'ver', label: 'Version', type: 'select', default: '$Default', options: [{ value: '$Default', label: 'Default', description: 'Follows the template\'s default version.' }, { value: '$Latest', label: 'Latest', description: 'Always the newest version.' }] }
        ] },
        { title: 'Step 2: Instance launch options', description: 'Use subnets in different Availability Zones.', fields: [
          { id: 'vpc', label: 'VPC', type: 'select', required: true, loadOptions: loaders.vpcs },
          { id: 'subnets', label: 'Availability Zones and subnets', type: 'multiselect', required: true, loadOptions: loaders.subnets, filterOptions: (o, v) => o.filter((x) => x.tags?.includes(v.vpc)) },
          { id: 'purchase', label: 'Instance type requirements', type: 'radio', default: 'template', options: [
            { value: 'template', label: 'Adhere to launch template', description: 'Use the template\'s instance type, On-Demand only.' },
            { value: 'mixed', label: 'Override launch template (mixed instances)', description: 'Several types, On-Demand base plus Spot.' }
          ] },
          { id: 'types', label: 'Instance types', type: 'multiselect', showIf: (v) => v.purchase === 'mixed', default: ['t3.micro', 't3.small'], options: ['t3.micro', 't3.small', 't3.medium', 'm7i.large', 'c7i.large', 'm5.large'].map((t) => ({ value: t, label: t })) },
          { id: 'odbase', label: 'On-Demand base capacity', type: 'number', default: 1, showIf: (v) => v.purchase === 'mixed' },
          { id: 'odpct', label: 'On-Demand percentage above base', type: 'number', default: 50, showIf: (v) => v.purchase === 'mixed', description: 'The rest is Spot (up to 90% cheaper, can be interrupted).' }
        ] },
        { title: 'Step 3: Integrate with other services', fields: [
          { id: 'tgs', label: 'Attach to load balancer target groups', type: 'multiselect', loadOptions: async () => ((await aws('elbv2', 'DescribeTargetGroups')).TargetGroups || []).filter((t) => t.TargetType === 'instance').map((t) => ({ value: t.TargetGroupArn, label: t.TargetGroupName, description: `${t.Protocol}:${t.Port} · ${t.VpcId}`, tags: [t.VpcId] })), filterOptions: (o, v) => o.filter((x) => x.tags?.includes(v.vpc)) },
          { id: 'elbhc', label: 'Turn on Elastic Load Balancing health checks', type: 'toggle', default: true, toggleText: (on) => (on ? 'ELB health checks (replace instances the load balancer marks unhealthy)' : 'EC2 status checks only') },
          { id: 'grace', label: 'Health check grace period (seconds)', type: 'number', default: 300, description: 'Time for a new instance to boot before health checks count.' }
        ] },
        { title: 'Step 4: Group size and scaling', fields: [
          { id: 'desired', label: 'Desired capacity', type: 'number', default: 2, required: true },
          { id: 'min', label: 'Min desired capacity', type: 'number', default: 1, required: true },
          { id: 'max', label: 'Max desired capacity', type: 'number', default: 4, required: true, validate: (n, v) => (!(v.min <= v.desired && v.desired <= n) ? 'Must satisfy min ≤ desired ≤ max.' : '') },
          { id: 'tt', label: 'Automatic scaling', type: 'radio', default: 'tt', options: [{ value: 'none', label: 'No scaling policies', description: 'Stay at desired capacity.' }, { value: 'tt', label: 'Target tracking scaling policy', description: 'Add or remove instances to hold a metric at a target.' }] },
          { id: 'metric', label: 'Metric type', type: 'select', default: 'ASGAverageCPUUtilization', showIf: (v) => v.tt === 'tt', options: [{ value: 'ASGAverageCPUUtilization', label: 'Average CPU utilization' }, { value: 'ASGAverageNetworkIn', label: 'Average network in (bytes)' }, { value: 'ASGAverageNetworkOut', label: 'Average network out (bytes)' }, { value: 'ALBRequestCountPerTarget', label: 'Application Load Balancer request count per target' }] },
          { id: 'target', label: 'Target value', type: 'number', default: 50, showIf: (v) => v.tt === 'tt' },
          { id: 'warmup', label: 'Instance warmup (seconds)', type: 'number', default: 300, showIf: (v) => v.tt === 'tt' }
        ] }
      ]}
      submitText="Create Auto Scaling group"
      onSubmit={async (v) => {
        const input = { AutoScalingGroupName: v.name, MinSize: v.min, MaxSize: v.max, DesiredCapacity: v.desired, VPCZoneIdentifier: v.subnets.join(','), HealthCheckType: v.elbhc ? 'ELB' : 'EC2', HealthCheckGracePeriod: v.grace, ...(v.tgs?.length ? { TargetGroupARNs: v.tgs } : {}) }
        const spec = { LaunchTemplateId: v.lt, Version: v.ver }
        if (v.purchase === 'mixed') input.MixedInstancesPolicy = { LaunchTemplate: { LaunchTemplateSpecification: spec, Overrides: v.types.map((t) => ({ InstanceType: t })) }, InstancesDistribution: { OnDemandBaseCapacity: v.odbase, OnDemandPercentageAboveBaseCapacity: v.odpct, SpotAllocationStrategy: 'price-capacity-optimized' } }
        else input.LaunchTemplate = spec
        await aws('autoscaling', 'CreateAutoScalingGroup', input)
        if (v.tt === 'tt') {
          let label
          if (v.metric === 'ALBRequestCountPerTarget') {
            const tg = v.tgs?.[0]
            if (!tg) throw new Error('Group created, but request-count scaling needs a target group. Add a policy from the group page.')
            const lbArn = ((await aws('elbv2', 'DescribeTargetGroups', { TargetGroupArns: [tg] })).TargetGroups[0].LoadBalancerArns || [])[0]
            if (lbArn) label = `${lbArn.split(':loadbalancer/')[1]}/${tg.split(':')[5]}`
          }
          await aws('autoscaling', 'PutScalingPolicy', { AutoScalingGroupName: v.name, PolicyName: `target-${v.metric}`, PolicyType: 'TargetTrackingScaling', EstimatedInstanceWarmup: v.warmup, TargetTrackingConfiguration: { PredefinedMetricSpecification: { PredefinedMetricType: v.metric, ...(label ? { ResourceLabel: label } : {}) }, TargetValue: v.target } })
        }
        return `#/asg/${enc(v.name)}`
      }}
      cli={(v) => `aws autoscaling create-auto-scaling-group --auto-scaling-group-name ${v.name || 'NAME'} --launch-template LaunchTemplateId=${v.lt || 'LT_ID'},Version='${v.ver}' --min-size ${v.min} --max-size ${v.max} --desired-capacity ${v.desired} --vpc-zone-identifier "${(v.subnets || []).join(',') || 'SUBNET_A,SUBNET_B'}"${v.tgs?.length ? ` --target-group-arns ${v.tgs.join(' ')}` : ''} --health-check-type ${v.elbhc ? 'ELB' : 'EC2'}${v.tt === 'tt' ? `\naws autoscaling put-scaling-policy --auto-scaling-group-name ${v.name || 'NAME'} --policy-name cpu-${v.target} --policy-type TargetTrackingScaling --target-tracking-configuration '{"PredefinedMetricSpecification":{"PredefinedMetricType":"${v.metric}"},"TargetValue":${v.target}}'` : ''}`}
    />
  )
}

// ================================================================ DETAIL
function Capacity({ g, onDone }) {
  const notify = useNotify()
  const [d, setD] = useState(String(g.DesiredCapacity))
  const [min, setMin] = useState(String(g.MinSize))
  const [max, setMax] = useState(String(g.MaxSize))
  return (
    <Container header={<Header variant="h2" description="Changing desired capacity launches or terminates instances right away.">Group details</Header>}>
      <ColumnLayout columns={4}>
        <FormField label="Desired capacity"><Input value={d} onChange={({ detail }) => setD(detail.value)} /></FormField>
        <FormField label="Min desired capacity"><Input value={min} onChange={({ detail }) => setMin(detail.value)} /></FormField>
        <FormField label="Max desired capacity"><Input value={max} onChange={({ detail }) => setMax(detail.value)} /></FormField>
        <FormField label="&nbsp;"><Button variant="primary" onClick={async () => {
          if (!(Number(min) <= Number(d) && Number(d) <= Number(max))) return notify('error', 'Must satisfy min ≤ desired ≤ max.')
          try {
            await aws('autoscaling', 'UpdateAutoScalingGroup', { AutoScalingGroupName: g.AutoScalingGroupName, DesiredCapacity: Number(d), MinSize: Number(min), MaxSize: Number(max) })
            notify('success', `Capacity set to ${d} (min ${min}, max ${max}). Check the Activity tab.`)
            setTimeout(onDone, 1500)
          } catch (e) { notify('error', e.message) }
        }}>Update</Button></FormField>
      </ColumnLayout>
    </Container>
  )
}

function AddPolicy({ g, onDone }) {
  const notify = useNotify()
  const [type, setType] = useState({ value: 'tt', label: 'Target tracking' })
  const [metric, setMetric] = useState({ value: 'ASGAverageCPUUtilization', label: 'Average CPU utilization' })
  const [target, setTarget] = useState('50')
  const [name, setName] = useState('cpu-50')
  const [adjust, setAdjust] = useState('1')
  return (
    <Container header={<Header variant="h3">Create dynamic scaling policy</Header>}>
      <SpaceBetween size="s">
        <ColumnLayout columns={4}>
          <FormField label="Policy type"><Select selectedOption={type} onChange={({ detail }) => setType(detail.selectedOption)} options={[{ value: 'tt', label: 'Target tracking' }, { value: 'step', label: 'Step scaling' }, { value: 'simple', label: 'Simple scaling' }]} /></FormField>
          <FormField label="Policy name"><Input value={name} onChange={({ detail }) => setName(detail.value)} /></FormField>
          {type.value === 'tt' && <FormField label="Metric"><Select selectedOption={metric} onChange={({ detail }) => setMetric(detail.selectedOption)} options={[{ value: 'ASGAverageCPUUtilization', label: 'Average CPU utilization' }, { value: 'ASGAverageNetworkIn', label: 'Average network in' }, { value: 'ASGAverageNetworkOut', label: 'Average network out' }]} /></FormField>}
          {type.value === 'tt' ? <FormField label="Target value"><Input value={target} onChange={({ detail }) => setTarget(detail.value)} /></FormField> : <FormField label="Add capacity units" description="Triggered by a CloudWatch alarm you attach."><Input value={adjust} onChange={({ detail }) => setAdjust(detail.value)} /></FormField>}
        </ColumnLayout>
        <Button onClick={async () => {
          try {
            const input = { AutoScalingGroupName: g.AutoScalingGroupName, PolicyName: name }
            if (type.value === 'tt') Object.assign(input, { PolicyType: 'TargetTrackingScaling', TargetTrackingConfiguration: { PredefinedMetricSpecification: { PredefinedMetricType: metric.value }, TargetValue: Number(target) } })
            else if (type.value === 'step') Object.assign(input, { PolicyType: 'StepScaling', AdjustmentType: 'ChangeInCapacity', StepAdjustments: [{ MetricIntervalLowerBound: 0, ScalingAdjustment: Number(adjust) }] })
            else Object.assign(input, { PolicyType: 'SimpleScaling', AdjustmentType: 'ChangeInCapacity', ScalingAdjustment: Number(adjust), Cooldown: 300 })
            await aws('autoscaling', 'PutScalingPolicy', input)
            notify('success', `Policy ${name} created.${type.value === 'tt' ? ' AWS created its CloudWatch alarms for you.' : ' Attach a CloudWatch alarm to trigger it.'}`)
            onDone()
          } catch (e) { notify('error', e.message) }
        }}>Create policy</Button>
      </SpaceBetween>
    </Container>
  )
}

function AddHook({ g, onDone }) {
  const notify = useNotify()
  const [name, setName] = useState('drain-logs')
  const [tr, setTr] = useState({ value: 'autoscaling:EC2_INSTANCE_TERMINATING', label: 'Instance terminate' })
  const [timeout, setTimeoutS] = useState('300')
  return (
    <Container header={<Header variant="h3" description="Pause instances in Pending:Wait or Terminating:Wait to run your own steps.">Create lifecycle hook</Header>}>
      <ColumnLayout columns={4}>
        <Input value={name} onChange={({ detail }) => setName(detail.value)} ariaLabel="Hook name" />
        <Select selectedOption={tr} onChange={({ detail }) => setTr(detail.selectedOption)} options={[{ value: 'autoscaling:EC2_INSTANCE_LAUNCHING', label: 'Instance launch' }, { value: 'autoscaling:EC2_INSTANCE_TERMINATING', label: 'Instance terminate' }]} ariaLabel="Transition" />
        <Input value={timeout} onChange={({ detail }) => setTimeoutS(detail.value)} ariaLabel="Heartbeat timeout" />
        <Button onClick={async () => {
          try {
            await aws('autoscaling', 'PutLifecycleHook', { AutoScalingGroupName: g.AutoScalingGroupName, LifecycleHookName: name, LifecycleTransition: tr.value, HeartbeatTimeout: Number(timeout), DefaultResult: 'CONTINUE' })
            notify('success', `Lifecycle hook ${name} created.`)
            onDone()
          } catch (e) { notify('error', e.message) }
        }}>Create lifecycle hook</Button>
      </ColumnLayout>
    </Container>
  )
}

function GroupDetail({ name }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={base('Auto Scaling groups', '#/asg').concat({ text: name, href: `#/asg/${enc(name)}` })}
      help={notes}
      load={async () => {
        const g = (await aws('autoscaling', 'DescribeAutoScalingGroups', { AutoScalingGroupNames: [name] })).AutoScalingGroups?.[0]
        if (!g) throw Object.assign(new Error(`Auto Scaling group ${name} not found`), { name: 'NotFound' })
        const [policies, acts, hooks, refreshes, warm] = await Promise.all([
          aws('autoscaling', 'DescribePolicies', { AutoScalingGroupName: name }).then((r) => r.ScalingPolicies || []),
          aws('autoscaling', 'DescribeScalingActivities', { AutoScalingGroupName: name }).then((r) => r.Activities || []),
          aws('autoscaling', 'DescribeLifecycleHooks', { AutoScalingGroupName: name }).then((r) => r.LifecycleHooks || []).catch(() => []),
          aws('autoscaling', 'DescribeInstanceRefreshes', { AutoScalingGroupName: name }).then((r) => r.InstanceRefreshes || []).catch(() => []),
          aws('autoscaling', 'DescribeWarmPool', { AutoScalingGroupName: name }).then((r) => r.WarmPoolConfiguration || null).catch(() => null)
        ])
        return { ...g, policies, acts, hooks, refreshes, warm }
      }}
      title={(g) => g.AutoScalingGroupName}
      summary={(g) => [
        { label: 'Desired capacity', value: g.DesiredCapacity },
        { label: 'Desired capacity range', value: `${g.MinSize} - ${g.MaxSize}` },
        { label: 'Instances', value: (g.Instances || []).length },
        { label: 'Launch template', value: g.LaunchTemplate ? <Link href={`#/ec2/templates/${g.LaunchTemplate.LaunchTemplateId}`}>{g.LaunchTemplate.LaunchTemplateName || g.LaunchTemplate.LaunchTemplateId} (v {g.LaunchTemplate.Version})</Link> : g.MixedInstancesPolicy ? 'Mixed instances policy' : '-' },
        { label: 'Health check type', value: `${g.HealthCheckType} (grace ${g.HealthCheckGracePeriod} s)` },
        { label: 'Target groups', value: (g.TargetGroupARNs || []).map((a) => a.split('/')[1]).join(', ') || 'None' },
        { label: 'Availability Zones', value: (g.AvailabilityZones || []).join(', ') },
        { label: 'Termination policies', value: (g.TerminationPolicies || ['Default']).join(', ') },
        { label: 'Created', value: fmtDate(g.CreatedTime) }
      ]}
      remove={(g) => aws('autoscaling', 'DeleteAutoScalingGroup', { AutoScalingGroupName: g.AutoScalingGroupName, ForceDelete: true })}
      nameOf={(g) => g.AutoScalingGroupName}
      afterDelete="#/asg"
      what="Auto Scaling group"
      deleteWarning={(g) => `This terminates its ${(g.Instances || []).length} instance(s).`}
      tabs={(g, reload) => [
        { id: 'details', label: 'Details', content: <Capacity key={`${g.DesiredCapacity}-${g.MinSize}-${g.MaxSize}`} g={g} onDone={reload} /> },
        {
          id: 'activity',
          label: 'Activity',
          content: <SubTable title="Activity history" items={g.acts} trackBy="ActivityId" columns={[{ id: 's', header: 'Status', cell: (a) => <State value={a.StatusCode} /> }, { id: 'd', header: 'Description', cell: (a) => a.Description }, { id: 'c', header: 'Cause', cell: (a) => a.Cause || '-' }, { id: 't', header: 'Start time', cell: (a) => fmtDate(a.StartTime) }]} empty="No activity yet." />
        },
        {
          id: 'scaling',
          label: 'Automatic scaling',
          content: (
            <SpaceBetween size="l">
              <SubTable
                title="Dynamic scaling policies"
                items={g.policies}
                trackBy="PolicyARN"
                columns={[
                  { id: 'n', header: 'Name', cell: (p) => p.PolicyName },
                  { id: 't', header: 'Policy type', cell: (p) => p.PolicyType },
                  { id: 'd', header: 'Details', cell: (p) => (p.TargetTrackingConfiguration ? `Keep ${p.TargetTrackingConfiguration.PredefinedMetricSpecification?.PredefinedMetricType} at ${p.TargetTrackingConfiguration.TargetValue}` : p.StepAdjustments?.length ? p.StepAdjustments.map((s) => `${s.ScalingAdjustment > 0 ? '+' : ''}${s.ScalingAdjustment}`).join(', ') : `${p.ScalingAdjustment > 0 ? '+' : ''}${p.ScalingAdjustment ?? ''}`) },
                  { id: 'a', header: 'Alarms', cell: (p) => (p.Alarms || []).map((a) => a.AlarmName).join(', ') || 'None (attach one)' },
                  { id: 'x', header: '', cell: (p) => <Button variant="inline-link" onClick={async () => { try { await aws('autoscaling', 'DeletePolicy', { AutoScalingGroupName: g.AutoScalingGroupName, PolicyName: p.PolicyName }); reload() } catch (e) { notify('error', e.message) } }}>Delete</Button> }
                ]}
                empty="No policies: the group stays at desired capacity."
              />
              <AddPolicy g={g} onDone={reload} />
              <NotInEmulator feature="Scheduled actions and predictive scaling" lesson="Scheduled actions change capacity at set times (for example scale to 10 every weekday at 08:00). Predictive scaling forecasts daily and weekly cycles and launches ahead of demand." />
            </SpaceBetween>
          )
        },
        {
          id: 'instances',
          label: 'Instance management',
          content: (
            <SpaceBetween size="l">
              <SubTable title="Instances" items={g.Instances} trackBy="InstanceId" columns={[{ id: 'i', header: 'Instance ID', cell: (i) => <Link href={`#/ec2/${i.InstanceId}`}>{i.InstanceId}</Link> }, { id: 'l', header: 'Lifecycle', cell: (i) => <State value={i.LifecycleState} /> }, { id: 't', header: 'Instance type', cell: (i) => i.InstanceType || '-' }, { id: 'v', header: 'Launch template version', cell: (i) => i.LaunchTemplate?.Version || '-' }, { id: 'z', header: 'Availability Zone', cell: (i) => i.AvailabilityZone }, { id: 'h', header: 'Health status', cell: (i) => <State value={i.HealthStatus} /> }]} empty="No instances." />
              <SubTable title="Lifecycle hooks" items={g.hooks} trackBy="LifecycleHookName" columns={[{ id: 'n', header: 'Name', cell: (h) => h.LifecycleHookName }, { id: 't', header: 'Transition', cell: (h) => h.LifecycleTransition }, { id: 'to', header: 'Heartbeat timeout', cell: (h) => `${h.HeartbeatTimeout} s` }, { id: 'd', header: 'Default result', cell: (h) => h.DefaultResult }, { id: 'x', header: '', cell: (h) => <Button variant="inline-link" onClick={async () => { await aws('autoscaling', 'DeleteLifecycleHook', { AutoScalingGroupName: g.AutoScalingGroupName, LifecycleHookName: h.LifecycleHookName }).catch((e) => notify('error', e.message)); reload() }}>Delete</Button> }]} empty="No hooks." />
              <AddHook g={g} onDone={reload} />
              <Container header={<Header variant="h3" description="Stopped, pre-initialised instances ready to join quickly." actions={g.warm ? <Button onClick={async () => { await aws('autoscaling', 'DeleteWarmPool', { AutoScalingGroupName: g.AutoScalingGroupName, ForceDelete: true }).catch((e) => notify('error', e.message)); reload() }}>Delete warm pool</Button> : <Button onClick={async () => { try { await aws('autoscaling', 'PutWarmPool', { AutoScalingGroupName: g.AutoScalingGroupName, MinSize: 1, PoolState: 'Stopped' }); notify('success', 'Warm pool created (1 stopped instance).'); reload() } catch (e) { notify('error', e.message) } }}>Create warm pool</Button>}>Warm pool</Header>}>
                <Box>{g.warm ? `Min size ${g.warm.MinSize ?? 0}, pool state ${g.warm.PoolState || 'Stopped'}` : 'No warm pool.'}</Box>
              </Container>
            </SpaceBetween>
          )
        },
        {
          id: 'refresh',
          label: 'Instance refresh',
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h3" description="Rolling replacement, for example after a new launch template version." actions={<Button variant="primary" onClick={async () => { try { await aws('autoscaling', 'StartInstanceRefresh', { AutoScalingGroupName: g.AutoScalingGroupName, Preferences: { MinHealthyPercentage: 90, InstanceWarmup: 60 } }); notify('success', 'Instance refresh started (keeps at least 90% healthy).'); reload() } catch (e) { notify('error', e.message) } }}>Start instance refresh</Button>}>Instance refresh</Header>}>
                <Box color="text-body-secondary">Minimum healthy percentage 90%. Checkpoints and auto rollback are available on AWS.</Box>
              </Container>
              <SubTable title="Refresh history" items={g.refreshes} trackBy="InstanceRefreshId" columns={[{ id: 'i', header: 'ID', cell: (r) => r.InstanceRefreshId }, { id: 's', header: 'Status', cell: (r) => <State value={r.Status} /> }, { id: 'p', header: 'Progress', cell: (r) => `${r.PercentageComplete ?? 0}%` }, { id: 't', header: 'Start time', cell: (r) => fmtDate(r.StartTime) }]} empty="No refreshes yet." />
            </SpaceBetween>
          )
        }
      ]}
    />
  )
}

// ================================================================ registry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
export default {
  id: 'asg',
  section: 'Compute',
  group: 'Auto Scaling',
  nav: [{ text: 'Auto Scaling groups', href: '#/asg' }],
  home: { key: 'asg', name: 'ASG', color: '#ED7100', href: '#/asg' },
  routes: [
    r(/^\/asg$/, () => <Groups />, '#/asg', 'table', 'Auto Scaling groups'),
    r(/^\/asg\/create$/, () => <CreateGroup />, '#/asg', 'form', 'Create Auto Scaling group'),
    r(/^\/asg\/(?!create$)(.+)$/, (m) => <GroupDetail name={dec(m[1])} />, '#/asg', 'default', (m) => `Auto Scaling group ${dec(m[1])}`)
  ],
  tasks: [
    { title: 'Scale a web tier automatically', sub: 'With an Auto Scaling group · 6 mins', href: '#/asg/create', check: async () => ((await aws('autoscaling', 'DescribeAutoScalingGroups')).AutoScalingGroups || []).length > 0 }
  ]
}
