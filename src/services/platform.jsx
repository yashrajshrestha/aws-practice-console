// EFS, ECR + ECS (Fargate), Kinesis Data Streams, CloudTrail (event history, trails), Organizations (OUs, SCP editor
// tested with the IAM simulator), AWS Backup (vaults, plans with tag selections, on-demand jobs).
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
import Alert from '@cloudscape-design/components/alert'
import Badge from '@cloudscape-design/components/badge'
import Table from '@cloudscape-design/components/table'
import { useNotify } from '../shell.jsx'
import { aws, tagName, fmtDate, fmtSize, State, ResourceTable, DetailPage, CreateForm, SubTable, NotInEmulator, Json, loaders, crumbs } from '../lib/kit.jsx'

const enc = encodeURIComponent
const dec = decodeURIComponent
const errText = (e) => `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })

async function serviceRole(name, service, policyArn) {
  const trust = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: service }, Action: 'sts:AssumeRole' }] }
  let arn
  try { arn = (await aws('iam', 'CreateRole', { RoleName: name, AssumeRolePolicyDocument: JSON.stringify(trust) })).Role.Arn } catch (e) {
    if (!/EntityAlreadyExists|already exists/i.test(errText(e))) throw e
    arn = (await aws('iam', 'GetRole', { RoleName: name })).Role.Arn
  }
  if (policyArn) await aws('iam', 'AttachRolePolicy', { RoleName: name, PolicyArn: policyArn }).catch(() => {})
  return arn
}

// ================================================================ EFS
const efsNotes = { title: 'Exam notes: EFS', body: <div><ul><li>Managed <b>NFS</b> for Linux, shared by many instances, Lambda and containers across AZs. Pay per GB used; grows automatically.</li><li>One <b>mount target</b> per AZ (an ENI in a subnet, protected by a security group allowing NFS 2049).</li><li>Throughput: <b>Elastic</b> (default, scales with load), Bursting, Provisioned. Performance: General Purpose vs Max I/O (legacy).</li><li>Storage classes: Standard, <b>Infrequent Access</b>, <b>Archive</b>, with lifecycle policies; One Zone for cheaper non-critical data.</li><li><b>Access points</b> give apps a fixed user and root directory. Windows file shares: <b>FSx for Windows</b>; HPC: FSx for Lustre.</li></ul></div> }

function FileSystems() {
  return (
    <ResourceTable
      title="File systems" description="Elastic NFS file systems shared across AZs." help={efsNotes}
      load={async () => (await aws('efs', 'DescribeFileSystems')).FileSystems || []}
      trackBy="FileSystemId" nameOf={(f) => f.FileSystemId} createHref="#/efs/create" createText="Create file system" what="file system"
      remove={async (f) => { for (const m of (await aws('efs', 'DescribeMountTargets', { FileSystemId: f.FileSystemId })).MountTargets || []) await aws('efs', 'DeleteMountTarget', { MountTargetId: m.MountTargetId }); await new Promise((x) => setTimeout(x, 800)); await aws('efs', 'DeleteFileSystem', { FileSystemId: f.FileSystemId }) }}
      deleteWarning="Mount targets are deleted first. All files are lost."
      columns={[
        { id: 'n', header: 'Name', cell: (f) => <Link href={`#/efs/fs/${f.FileSystemId}`}>{f.Name || tagName(f.Tags) || '-'}</Link> },
        { id: 'i', header: 'File system ID', cell: (f) => f.FileSystemId },
        { id: 's', header: 'State', cell: (f) => <State value={f.LifeCycleState} /> },
        { id: 'z', header: 'Size', cell: (f) => fmtSize(f.SizeInBytes?.Value) },
        { id: 't', header: 'Throughput mode', cell: (f) => f.ThroughputMode },
        { id: 'e', header: 'Encrypted', cell: (f) => (f.Encrypted ? 'Yes' : 'No') },
        { id: 'm', header: 'Mount targets', cell: (f) => f.NumberOfMountTargets }
      ]}
    />
  )
}

function CreateFileSystem() {
  return (
    <CreateForm
      crumbs={crumbs(['EFS', '#/efs'], ['Create file system', '#/efs/create'])} title="Create file system" help={efsNotes}
      sections={[
        { title: 'File system settings', fields: [
          { id: 'name', label: 'Name', placeholder: 'shared-content' },
          { id: 'type', label: 'File system type', type: 'tiles', default: 'regional', options: [{ value: 'regional', label: 'Regional', description: 'Data in several AZs. Highest durability.' }, { value: 'onezone', label: 'One Zone', description: 'One AZ, about 47% cheaper.' }] },
          { id: 'tp', label: 'Throughput mode', type: 'radio', default: 'elastic', options: [{ value: 'elastic', label: 'Elastic (recommended)' }, { value: 'bursting', label: 'Bursting' }, { value: 'provisioned', label: 'Provisioned' }] },
          { id: 'enc', label: 'Encryption at rest', type: 'toggle', default: true },
          { id: 'ia', label: 'Transition into Infrequent Access', type: 'select', default: 'AFTER_30_DAYS', options: [{ value: '', label: 'None' }, ...['AFTER_7_DAYS', 'AFTER_14_DAYS', 'AFTER_30_DAYS', 'AFTER_60_DAYS', 'AFTER_90_DAYS'].map((v) => ({ value: v, label: v.replace('AFTER_', '').replace('_DAYS', ' days since last access') }))] },
          { id: 'archive', label: 'Transition into Archive', type: 'select', default: 'AFTER_90_DAYS', options: [{ value: '', label: 'None' }, ...['AFTER_90_DAYS', 'AFTER_180_DAYS', 'AFTER_365_DAYS'].map((v) => ({ value: v, label: v.replace('AFTER_', '').replace('_DAYS', ' days') }))] },
          { id: 'backup', label: 'Automatic backups (AWS Backup)', type: 'toggle', default: true }
        ] },
        { title: 'Network access', description: 'A mount target in each subnet (one per AZ).', fields: [
          { id: 'subnets', label: 'Subnets for mount targets', type: 'multiselect', loadOptions: loaders.subnets },
          { id: 'sg', label: 'Security group (must allow NFS 2049 from clients)', type: 'select', loadOptions: () => loaders.securityGroups() }
        ] }
      ]}
      submitText="Create"
      onSubmit={async (v) => {
        const azs = v.type === 'onezone' ? { AvailabilityZoneName: 'us-east-1a' } : {}
        const fs = await aws('efs', 'CreateFileSystem', { CreationToken: `pc-${Date.now()}`, PerformanceMode: 'generalPurpose', ThroughputMode: v.tp, ...(v.tp === 'provisioned' ? { ProvisionedThroughputInMibps: 64 } : {}), Encrypted: !!v.enc, Backup: !!v.backup, ...azs, ...(v.name ? { Tags: [{ Key: 'Name', Value: v.name }] } : {}) })
        for (let i = 0; i < 20; i++) { const s = (await aws('efs', 'DescribeFileSystems', { FileSystemId: fs.FileSystemId })).FileSystems[0]?.LifeCycleState; if (s === 'available') break; await new Promise((x) => setTimeout(x, 500)) }
        const pol = [...(v.ia ? [{ TransitionToIA: v.ia }] : []), ...(v.archive ? [{ TransitionToArchive: v.archive }] : [])]
        if (pol.length) await aws('efs', 'PutLifecycleConfiguration', { FileSystemId: fs.FileSystemId, LifecyclePolicies: pol }).catch(() => {})
        for (const s of v.subnets || []) await aws('efs', 'CreateMountTarget', { FileSystemId: fs.FileSystemId, SubnetId: s, ...(v.sg ? { SecurityGroups: [v.sg] } : {}) }).catch(() => {})
        return `#/efs/fs/${fs.FileSystemId}`
      }}
    />
  )
}

function FileSystemPage({ id }) {
  const notify = useNotify()
  const [path, setPath] = useState('/app')
  return (
    <DetailPage
      crumbs={crumbs(['EFS', '#/efs'], [id, `#/efs/fs/${id}`])} help={efsNotes}
      load={async () => {
        const f = (await aws('efs', 'DescribeFileSystems', { FileSystemId: id })).FileSystems[0]
        const [mts, aps, lc] = await Promise.all([aws('efs', 'DescribeMountTargets', { FileSystemId: id }).then((x) => x.MountTargets || []), aws('efs', 'DescribeAccessPoints', { FileSystemId: id }).then((x) => x.AccessPoints || []), aws('efs', 'DescribeLifecycleConfiguration', { FileSystemId: id }).then((x) => x.LifecyclePolicies || []).catch(() => [])])
        return { ...f, mts, aps, lc }
      }}
      title={(f) => f.Name || f.FileSystemId}
      summary={(f) => [{ label: 'State', value: <State value={f.LifeCycleState} /> }, { label: 'Throughput mode', value: f.ThroughputMode }, { label: 'Encrypted', value: f.Encrypted ? 'Yes' : 'No' }, { label: 'Availability', value: f.AvailabilityZoneName ? `One Zone (${f.AvailabilityZoneName})` : 'Regional' }, { label: 'Lifecycle', value: f.lc.map((p) => Object.entries(p).map(([k, v]) => `${k.replace('TransitionTo', '→ ')} ${v.replace('AFTER_', '').replace('_DAYS', 'd')}`)).join(', ') || 'None' }, { label: 'DNS name', value: `${f.FileSystemId}.efs.us-east-1.amazonaws.com` }]}
      tabs={(f, reload) => [
        { id: 'net', label: 'Network', content: <SubTable title="Mount targets" items={f.mts} trackBy="MountTargetId" columns={[{ id: 'a', header: 'Availability Zone', cell: (m) => m.AvailabilityZoneName }, { id: 's', header: 'Subnet', cell: (m) => m.SubnetId }, { id: 'ip', header: 'IP address', cell: (m) => m.IpAddress }, { id: 'st', header: 'State', cell: (m) => <State value={m.LifeCycleState} /> }]} empty="No mount targets: instances cannot mount it yet." /> },
        { id: 'ap', label: 'Access points', content: <SpaceBetween size="l"><SubTable title="Access points" items={f.aps} trackBy="AccessPointId" columns={[{ id: 'i', header: 'ID', cell: (a) => a.AccessPointId }, { id: 'p', header: 'Root directory', cell: (a) => a.RootDirectory?.Path || '/' }, { id: 'u', header: 'POSIX user', cell: (a) => (a.PosixUser ? `${a.PosixUser.Uid}:${a.PosixUser.Gid}` : '-') }, { id: 's', header: 'State', cell: (a) => <State value={a.LifeCycleState} /> }]} empty="None." /><SpaceBetween direction="horizontal" size="xs"><Input value={path} onChange={({ detail }) => setPath(detail.value)} ariaLabel="Root directory" /><Button onClick={async () => { try { await aws('efs', 'CreateAccessPoint', { FileSystemId: id, PosixUser: { Uid: 1000, Gid: 1000 }, RootDirectory: { Path: path, CreationInfo: { OwnerUid: 1000, OwnerGid: 1000, Permissions: '755' } } }); notify('success', 'Access point created.'); reload() } catch (e) { notify('error', errText(e)) } }}>Create access point</Button></SpaceBetween></SpaceBetween> },
        { id: 'attach', label: 'Attach', content: <Container header={<Header variant="h2" description="Run on an instance in the same VPC (amazon-efs-utils installed).">Mount commands</Header>}><Json value={`sudo mkdir -p /mnt/efs\nsudo mount -t efs -o tls ${id}:/ /mnt/efs\n# or plain NFS:\nsudo mount -t nfs4 -o nfsvers=4.1 ${id}.efs.us-east-1.amazonaws.com:/ /mnt/efs`} /></Container> }
      ]}
    />
  )
}

// ================================================================ ECR + ECS
const ecsNotes = { title: 'Exam notes: ECS and ECR', body: <div><ul><li><b>ECR</b>: private container registry; scan on push, immutable tags, lifecycle policies to expire old images, cross-Region replication.</li><li><b>ECS</b>: run containers. <b>Fargate</b> = serverless (no EC2 to manage); EC2 launch type = you manage the instances (cheaper at scale, GPUs). Fargate Spot up to 70% cheaper.</li><li><b>Task definition</b>: image, CPU/memory, ports, <b>task role</b> (what the app may call) vs <b>execution role</b> (pull image, write logs).</li><li><b>Service</b>: keeps N tasks running, integrates with ALB target groups (ip target type) and Service Auto Scaling.</li><li>EKS = managed Kubernetes when you need K8s APIs/portability. App Runner = simplest web apps from source or image.</li></ul></div> }

function Repositories() {
  return (
    <ResourceTable
      title="Private repositories" description="Amazon ECR container image repositories." help={ecsNotes}
      load={async () => (await aws('ecr', 'DescribeRepositories')).repositories || []}
      trackBy="repositoryName" nameOf={(x) => x.repositoryName} createHref="#/ecr/create" createText="Create repository" what="repository"
      remove={(x) => aws('ecr', 'DeleteRepository', { repositoryName: x.repositoryName, force: true })}
      columns={[
        { id: 'n', header: 'Repository name', cell: (x) => <Link href={`#/ecr/repo/${enc(x.repositoryName)}`}>{x.repositoryName}</Link> },
        { id: 'u', header: 'URI', cell: (x) => x.repositoryUri },
        { id: 't', header: 'Tag immutability', cell: (x) => x.imageTagMutability },
        { id: 's', header: 'Scan on push', cell: (x) => (x.imageScanningConfiguration?.scanOnPush ? 'Enabled' : 'Disabled') },
        { id: 'e', header: 'Encryption', cell: (x) => x.encryptionConfiguration?.encryptionType || 'AES256' }
      ]}
    />
  )
}

function CreateRepository() {
  return (
    <CreateForm
      crumbs={crumbs(['ECR', '#/ecr'], ['Create repository', '#/ecr/create'])} title="Create private repository" help={ecsNotes}
      sections={[{ title: 'General settings', fields: [
        { id: 'name', label: 'Repository name', required: true, placeholder: 'team/web' },
        { id: 'immutable', label: 'Tag immutability', type: 'toggle', default: true, toggleText: (on) => (on ? 'Immutable: tags cannot be overwritten' : 'Mutable') },
        { id: 'scan', label: 'Scan on push', type: 'toggle', default: true },
        { id: 'expire', label: 'Lifecycle: expire untagged images after (days)', type: 'number', default: 7 }
      ] }]}
      submitText="Create repository"
      onSubmit={async (v) => {
        await aws('ecr', 'CreateRepository', { repositoryName: v.name, imageTagMutability: v.immutable ? 'IMMUTABLE' : 'MUTABLE', imageScanningConfiguration: { scanOnPush: !!v.scan } })
        if (v.expire) await aws('ecr', 'PutLifecyclePolicy', { repositoryName: v.name, lifecyclePolicyText: JSON.stringify({ rules: [{ rulePriority: 1, description: 'Expire untagged', selection: { tagStatus: 'untagged', countType: 'sinceImagePushed', countUnit: 'days', countNumber: v.expire }, action: { type: 'expire' } }] }) })
        return `#/ecr/repo/${enc(v.name)}`
      }}
    />
  )
}

function RepositoryPage({ name }) {
  return (
    <DetailPage
      crumbs={crumbs(['ECR', '#/ecr'], [name, `#/ecr/repo/${enc(name)}`])} help={ecsNotes}
      load={async () => {
        const x = (await aws('ecr', 'DescribeRepositories', { repositoryNames: [name] })).repositories[0]
        const imgs = (await aws('ecr', 'DescribeImages', { repositoryName: name }).catch(() => ({}))).imageDetails || []
        const lc = await aws('ecr', 'GetLifecyclePolicy', { repositoryName: name }).then((p) => JSON.parse(p.lifecyclePolicyText)).catch(() => null)
        return { ...x, imgs, lc }
      }}
      title={(x) => x.repositoryName}
      summary={(x) => [{ label: 'URI', value: x.repositoryUri }, { label: 'Tag immutability', value: x.imageTagMutability }, { label: 'Scan on push', value: x.imageScanningConfiguration?.scanOnPush ? 'Enabled' : 'Disabled' }]}
      tabs={(x) => [
        { id: 'images', label: 'Images', content: <SubTable title="Images" items={x.imgs} trackBy="imageDigest" columns={[{ id: 't', header: 'Tags', cell: (i) => (i.imageTags || []).join(', ') || 'untagged' }, { id: 'p', header: 'Pushed', cell: (i) => fmtDate(i.imagePushedAt) }, { id: 's', header: 'Size', cell: (i) => fmtSize(i.imageSizeInBytes) }]} empty="No images. Use the push commands." /> },
        { id: 'push', label: 'View push commands', content: <Container><Json value={`aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin ${x.repositoryUri.split('/')[0]}\ndocker build -t ${name} .\ndocker tag ${name}:latest ${x.repositoryUri}:latest\ndocker push ${x.repositoryUri}:latest`} /></Container> },
        { id: 'lc', label: 'Lifecycle policy', content: <Container><Json value={x.lc || 'No lifecycle policy: images are kept forever.'} /></Container> }
      ]}
    />
  )
}

function Clusters() {
  return (
    <ResourceTable
      title="Clusters" description="ECS clusters." help={ecsNotes}
      load={async () => { const arns = (await aws('ecs', 'ListClusters')).clusterArns || []; return arns.length ? (await aws('ecs', 'DescribeClusters', { clusters: arns })).clusters || [] : [] }}
      trackBy="clusterArn" nameOf={(c) => c.clusterName} createHref="#/ecs/create" createText="Create cluster" what="cluster"
      remove={(c) => aws('ecs', 'DeleteCluster', { cluster: c.clusterArn })} deleteWarning="Delete its services first."
      columns={[
        { id: 'n', header: 'Cluster', cell: (c) => <Link href={`#/ecs/cluster/${enc(c.clusterName)}`}>{c.clusterName}</Link> },
        { id: 's', header: 'Status', cell: (c) => <State value={c.status} /> },
        { id: 'sv', header: 'Services', cell: (c) => c.activeServicesCount },
        { id: 'r', header: 'Running tasks', cell: (c) => c.runningTasksCount },
        { id: 'p', header: 'Pending tasks', cell: (c) => c.pendingTasksCount },
        { id: 'cp', header: 'Capacity providers', cell: (c) => (c.capacityProviders || []).join(', ') || '-' }
      ]}
    />
  )
}

function CreateCluster() {
  return (
    <CreateForm
      crumbs={crumbs(['ECS', '#/ecs'], ['Create cluster', '#/ecs/create'])} title="Create cluster" help={ecsNotes}
      sections={[{ title: 'Cluster configuration', fields: [{ id: 'name', label: 'Cluster name', required: true, placeholder: 'web-cluster' }, { id: 'infra', label: 'Infrastructure', type: 'multiselect', default: ['FARGATE', 'FARGATE_SPOT'], options: [{ value: 'FARGATE', label: 'AWS Fargate (serverless)' }, { value: 'FARGATE_SPOT', label: 'Fargate Spot (up to 70% cheaper, interruptible)' }] }] }]}
      submitText="Create"
      onSubmit={async (v) => { await aws('ecs', 'CreateCluster', { clusterName: v.name, capacityProviders: v.infra }); return `#/ecs/cluster/${enc(v.name)}` }}
    />
  )
}

function ClusterPage({ name }) {
  const notify = useNotify()
  const [svc, setSvc] = useState({ name: 'web', image: 'public.ecr.aws/nginx/nginx:latest', count: '2' })
  return (
    <DetailPage
      crumbs={crumbs(['ECS', '#/ecs'], [name, `#/ecs/cluster/${enc(name)}`])} help={ecsNotes}
      load={async () => {
        const c = (await aws('ecs', 'DescribeClusters', { clusters: [name] })).clusters[0]
        const sarns = (await aws('ecs', 'ListServices', { cluster: name })).serviceArns || []
        const services = sarns.length ? (await aws('ecs', 'DescribeServices', { cluster: name, services: sarns })).services || [] : []
        const tarns = (await aws('ecs', 'ListTasks', { cluster: name })).taskArns || []
        const tasks = tarns.length ? (await aws('ecs', 'DescribeTasks', { cluster: name, tasks: tarns })).tasks || [] : []
        return { ...c, services, tasks }
      }}
      title={(c) => c.clusterName}
      summary={(c) => [{ label: 'Status', value: <State value={c.status} /> }, { label: 'Services', value: c.services.length }, { label: 'Tasks', value: c.tasks.length }, { label: 'Capacity providers', value: (c.capacityProviders || []).join(', ') }]}
      remove={async (c) => { for (const s of c.services) { await aws('ecs', 'UpdateService', { cluster: name, service: s.serviceName, desiredCount: 0 }); await aws('ecs', 'DeleteService', { cluster: name, service: s.serviceName, force: true }) } await aws('ecs', 'DeleteCluster', { cluster: name }) }}
      nameOf={(c) => c.clusterName} afterDelete="#/ecs" what="cluster" deleteWarning="Its services are scaled to 0 and deleted first."
      tabs={(c, reload) => [
        {
          id: 'services', label: 'Services',
          content: (
            <SpaceBetween size="l">
              <SubTable title="Services" items={c.services} trackBy="serviceArn" columns={[{ id: 'n', header: 'Service', cell: (s) => s.serviceName }, { id: 's', header: 'Status', cell: (s) => <State value={s.status} /> }, { id: 'd', header: 'Desired / running', cell: (s) => `${s.desiredCount} / ${s.runningCount}` }, { id: 't', header: 'Task definition', cell: (s) => s.taskDefinition.split('/').pop() }, { id: 'l', header: 'Launch type', cell: (s) => s.launchType || 'capacity provider' }]} empty="No services." />
              <Container header={<Header variant="h3" description="Registers a Fargate task definition and creates a service in a public subnet.">Create service (Fargate)</Header>}>
                <SpaceBetween size="s">
                  <ColumnLayout columns={3}>
                    <FormField label="Name"><Input value={svc.name} onChange={({ detail }) => setSvc((x) => ({ ...x, name: detail.value }))} /></FormField>
                    <FormField label="Image"><Input value={svc.image} onChange={({ detail }) => setSvc((x) => ({ ...x, image: detail.value }))} /></FormField>
                    <FormField label="Desired tasks"><Input value={svc.count} onChange={({ detail }) => setSvc((x) => ({ ...x, count: detail.value }))} /></FormField>
                  </ColumnLayout>
                  <Button variant="primary" onClick={async () => {
                    try {
                      const td = (await aws('ecs', 'RegisterTaskDefinition', { family: svc.name, requiresCompatibilities: ['FARGATE'], networkMode: 'awsvpc', cpu: '256', memory: '512', containerDefinitions: [{ name: svc.name, image: svc.image, essential: true, portMappings: [{ containerPort: 80 }] }] })).taskDefinition
                      const subnets = ((await aws('ec2', 'DescribeSubnets')).Subnets || []).slice(0, 2).map((s) => s.SubnetId)
                      await aws('ecs', 'CreateService', { cluster: name, serviceName: svc.name, taskDefinition: td.taskDefinitionArn, desiredCount: Number(svc.count), launchType: 'FARGATE', networkConfiguration: { awsvpcConfiguration: { subnets, assignPublicIp: 'ENABLED' } } })
                      notify('success', `Service ${svc.name} created with task definition ${td.family}:${td.revision}.`)
                      setTimeout(reload, 1500)
                    } catch (e) { notify('error', errText(e)) }
                  }}>Create service</Button>
                </SpaceBetween>
              </Container>
            </SpaceBetween>
          )
        },
        { id: 'tasks', label: 'Tasks', content: <SubTable title="Tasks" items={c.tasks} trackBy="taskArn" columns={[{ id: 'i', header: 'Task', cell: (t) => t.taskArn.split('/').pop().slice(0, 12) }, { id: 'l', header: 'Last status', cell: (t) => <State value={t.lastStatus} /> }, { id: 'd', header: 'Desired status', cell: (t) => t.desiredStatus }, { id: 'td', header: 'Task definition', cell: (t) => t.taskDefinitionArn.split('/').pop() }, { id: 'lt', header: 'Launch type', cell: (t) => t.launchType }]} empty="No tasks." /> }
      ]}
    />
  )
}

// ================================================================ KINESIS
const kinNotes = { title: 'Exam notes: Kinesis', body: <div><ul><li><b>Data Streams</b>: real-time ingestion; you write consumers. Ordered per shard (partition key). Retention 24 h by default, up to 365 days. On-demand or provisioned shards (1 MB/s in, 2 MB/s out each).</li><li><b>Data Firehose</b>: fully managed delivery to S3, Redshift, OpenSearch, Splunk; near real time; can transform with Lambda; no replay.</li><li>Managed Service for Apache Flink: SQL/stream analytics. Kinesis vs SQS: Kinesis for many consumers reading the same ordered stream and replay; SQS for work queues.</li></ul></div> }

function Streams() {
  return (
    <ResourceTable
      title="Data streams" description="Real-time data streams." help={kinNotes}
      load={async () => (await aws('kinesis', 'ListStreams')).StreamSummaries || []}
      trackBy="StreamName" nameOf={(s) => s.StreamName} createHref="#/kinesis/create" createText="Create data stream" what="data stream"
      remove={(s) => aws('kinesis', 'DeleteStream', { StreamName: s.StreamName, EnforceConsumerDeletion: true })}
      columns={[{ id: 'n', header: 'Data stream name', cell: (s) => <Link href={`#/kinesis/s/${enc(s.StreamName)}`}>{s.StreamName}</Link> }, { id: 's', header: 'Status', cell: (s) => <State value={s.StreamStatus} /> }, { id: 'm', header: 'Capacity mode', cell: (s) => s.StreamModeDetails?.StreamMode }, { id: 'c', header: 'Created', cell: (s) => fmtDate(s.StreamCreationTimestamp) }]}
    />
  )
}

function CreateStream() {
  return (
    <CreateForm
      crumbs={crumbs(['Kinesis', '#/kinesis'], ['Create', '#/kinesis/create'])} title="Create data stream" help={kinNotes}
      sections={[{ title: 'Data stream configuration', fields: [{ id: 'name', label: 'Data stream name', required: true, placeholder: 'clickstream' }, { id: 'mode', label: 'Capacity mode', type: 'tiles', default: 'ON_DEMAND', options: [{ value: 'ON_DEMAND', label: 'On-demand', description: 'Scales automatically.' }, { value: 'PROVISIONED', label: 'Provisioned', description: 'You choose the shard count.' }] }, { id: 'shards', label: 'Provisioned shards', type: 'number', default: 2, showIf: (v) => v.mode === 'PROVISIONED' }] }]}
      submitText="Create data stream"
      onSubmit={async (v) => { await aws('kinesis', 'CreateStream', { StreamName: v.name, StreamModeDetails: { StreamMode: v.mode }, ...(v.mode === 'PROVISIONED' ? { ShardCount: v.shards } : {}) }); for (let i = 0; i < 20; i++) { if ((await aws('kinesis', 'DescribeStreamSummary', { StreamName: v.name })).StreamDescriptionSummary.StreamStatus === 'ACTIVE') break; await new Promise((x) => setTimeout(x, 500)) } return `#/kinesis/s/${enc(v.name)}` }}
    />
  )
}

function StreamPage({ name }) {
  const notify = useNotify()
  const [key, setKey] = useState('user-1')
  const [data, setData] = useState('{"page": "/home", "ms": 120}')
  const [recs, setRecs] = useState(null)
  return (
    <DetailPage
      crumbs={crumbs(['Kinesis', '#/kinesis'], [name, `#/kinesis/s/${enc(name)}`])} help={kinNotes}
      load={async () => ({ ...(await aws('kinesis', 'DescribeStreamSummary', { StreamName: name })).StreamDescriptionSummary, shards: (await aws('kinesis', 'ListShards', { StreamName: name }).catch(() => ({}))).Shards || [] })}
      title={(s) => s.StreamName}
      summary={(s) => [{ label: 'Status', value: <State value={s.StreamStatus} /> }, { label: 'Capacity mode', value: s.StreamModeDetails?.StreamMode }, { label: 'Open shards', value: s.OpenShardCount }, { label: 'Retention', value: `${s.RetentionPeriodHours} hours` }, { label: 'Encryption', value: s.EncryptionType || 'NONE' }, { label: 'ARN', value: s.StreamARN }]}
      remove={() => aws('kinesis', 'DeleteStream', { StreamName: name, EnforceConsumerDeletion: true })} nameOf={(s) => s.StreamName} afterDelete="#/kinesis" what="data stream"
      tabs={(s) => [
        {
          id: 'viewer', label: 'Data viewer',
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2" description="Records with the same partition key go to the same shard, in order." actions={<Button onClick={async () => { try { const x = await aws('kinesis', 'PutRecord', { StreamName: name, PartitionKey: key, Data: { $base64: btoa(data) } }); notify('success', `Stored in ${x.ShardId}.`) } catch (e) { notify('error', errText(e)) } }}>Put record</Button>}>Producer</Header>}>
                <ColumnLayout columns={2}><FormField label="Partition key"><Input value={key} onChange={({ detail }) => setKey(detail.value)} /></FormField><FormField label="Data"><Input value={data} onChange={({ detail }) => setData(detail.value)} /></FormField></ColumnLayout>
              </Container>
              <Container header={<Header variant="h2" description="Reads every shard from the oldest record (TRIM_HORIZON)." actions={<Button variant="primary" onClick={async () => { try { const out = []; for (const sh of s.shards) { const it = (await aws('kinesis', 'GetShardIterator', { StreamName: name, ShardId: sh.ShardId, ShardIteratorType: 'TRIM_HORIZON' })).ShardIterator; const rr = await aws('kinesis', 'GetRecords', { ShardIterator: it, Limit: 50 }); for (const x of rr.Records || []) out.push({ shard: sh.ShardId, key: x.PartitionKey, seq: x.SequenceNumber, data: x.Data?.$base64 ? atob(x.Data.$base64) : '', at: x.ApproximateArrivalTimestamp }) } setRecs(out) } catch (e) { notify('error', errText(e)) } }}>Get records</Button>}>Consumer</Header>}>
                {recs ? <Table variant="embedded" items={recs} trackBy="seq" columnDefinitions={[{ id: 's', header: 'Shard', cell: (x) => x.shard }, { id: 'k', header: 'Partition key', cell: (x) => x.key }, { id: 'd', header: 'Data', cell: (x) => <code>{x.data}</code> }, { id: 'a', header: 'Arrival', cell: (x) => fmtDate(x.at) }]} empty={<Box textAlign="center">No records</Box>} /> : <Box color="text-body-secondary">Click Get records.</Box>}
              </Container>
            </SpaceBetween>
          )
        },
        { id: 'shards', label: 'Shards', content: <SubTable title="Shards" items={s.shards} trackBy="ShardId" columns={[{ id: 'i', header: 'Shard ID', cell: (x) => x.ShardId }, { id: 'h', header: 'Hash key range', cell: (x) => `${x.HashKeyRange.StartingHashKey.slice(0, 6)}… - ${x.HashKeyRange.EndingHashKey.slice(0, 6)}…` }]} /> }
      ]}
    />
  )
}

// ================================================================ CLOUDTRAIL
const ctNotes = { title: 'Exam notes: CloudTrail', body: <div><ul><li>Records API calls (who, what, when, from where). <b>Event history</b>: last 90 days of management events, free, per Region.</li><li><b>Trails</b> deliver events to S3 (and CloudWatch Logs) for long-term storage; multi-Region and organization trails. The bucket needs a policy allowing cloudtrail.amazonaws.com.</li><li>Management events (control plane) are on by default; <b>data events</b> (S3 object reads, Lambda invokes) cost extra. Insights events detect unusual activity.</li><li>Log file validation (digest files) proves logs were not changed. CloudTrail Lake: SQL over events.</li><li>"Who deleted this?" → CloudTrail. "What did the resource look like?" → AWS Config.</li></ul></div> }

function EventHistory() {
  const notify = useNotify()
  const [events, setEvents] = useState(null)
  const [name, setName] = useState('')
  const load = async () => { try { setEvents((await aws('cloudtrail', 'LookupEvents', { MaxResults: 50, ...(name ? { LookupAttributes: [{ AttributeKey: 'EventName', AttributeValue: name }] } : {}) })).Events || []) } catch (e) { notify('error', errText(e)) } }
  useEffect(() => { load() }, [])
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Management events from the last 90 days: including everything this console just did.">Event history</Header>
      <Table
        items={events || []} loading={!events} trackBy="EventId" wrapLines
        filter={<SpaceBetween direction="horizontal" size="xs"><Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="Event name, e.g. DeleteBucket" /><Button onClick={load}>Look up</Button></SpaceBetween>}
        header={<Header counter={events ? `(${events.length})` : ''} actions={<Button iconName="refresh" ariaLabel="Refresh" onClick={load} />}>Events</Header>}
        columnDefinitions={[{ id: 'n', header: 'Event name', cell: (e) => e.EventName }, { id: 't', header: 'Event time', cell: (e) => fmtDate(e.EventTime) }, { id: 'u', header: 'User name', cell: (e) => e.Username || '-' }, { id: 's', header: 'Event source', cell: (e) => e.EventSource }, { id: 'r', header: 'Resource', cell: (e) => (e.Resources || []).map((x) => x.ResourceName).join(', ') || '-' }]}
        empty={<Box textAlign="center">No events</Box>}
      />
    </SpaceBetween>
  )
}

function Trails() {
  return (
    <ResourceTable
      title="Trails" description="Deliver events to S3 for long-term storage." help={ctNotes}
      load={async () => { const t = (await aws('cloudtrail', 'DescribeTrails')).trailList || []; return Promise.all(t.map(async (x) => ({ ...x, logging: await aws('cloudtrail', 'GetTrailStatus', { Name: x.TrailARN }).then((s) => s.IsLogging).catch(() => false) }))) }}
      trackBy="TrailARN" nameOf={(t) => t.Name} createHref="#/cloudtrail/create" createText="Create trail" what="trail"
      remove={(t) => aws('cloudtrail', 'DeleteTrail', { Name: t.TrailARN })}
      actions={(sel) => [{ id: 'start', text: 'Start logging', disabled: !sel[0] || sel[0].logging, done: 'Logging started.', run: ([t]) => aws('cloudtrail', 'StartLogging', { Name: t.TrailARN }) }, { id: 'stop', text: 'Stop logging', disabled: !sel[0]?.logging, done: 'Logging stopped.', run: ([t]) => aws('cloudtrail', 'StopLogging', { Name: t.TrailARN }) }]}
      columns={[{ id: 'n', header: 'Name', cell: (t) => t.Name }, { id: 'h', header: 'Home Region', cell: (t) => t.HomeRegion }, { id: 'm', header: 'Multi-Region', cell: (t) => (t.IsMultiRegionTrail ? 'Yes' : 'No') }, { id: 'b', header: 'S3 bucket', cell: (t) => t.S3BucketName }, { id: 'v', header: 'Log file validation', cell: (t) => (t.LogFileValidationEnabled ? 'Enabled' : 'Disabled') }, { id: 'l', header: 'Status', cell: (t) => (t.logging ? <State value="active" /> : <State value="stopped" />) }]}
    />
  )
}

function CreateTrail() {
  return (
    <CreateForm
      crumbs={crumbs(['CloudTrail', '#/cloudtrail'], ['Trails', '#/cloudtrail/trails'], ['Create', '#/cloudtrail/create'])} title="Create trail" help={ctNotes}
      sections={[{ title: 'Trail attributes', fields: [
        { id: 'name', label: 'Trail name', required: true, placeholder: 'org-audit' },
        { id: 'bucket', label: 'S3 bucket for log files', type: 'select', required: true, loadOptions: async () => ((await aws('s3', 'ListBuckets')).Buckets || []).map((b) => ({ value: b.Name, label: b.Name })) },
        { id: 'policy', label: 'Add the required bucket policy for CloudTrail', type: 'toggle', default: true, toggleText: (on) => (on ? 'Yes (replaces the bucket policy)' : 'No: CreateTrail fails unless the bucket already allows CloudTrail') },
        { id: 'multi', label: 'Multi-Region trail', type: 'toggle', default: true },
        { id: 'validate', label: 'Log file validation', type: 'toggle', default: true }
      ] }]}
      submitText="Create trail"
      onSubmit={async (v) => {
        if (v.policy) await aws('s3', 'PutBucketPolicy', { Bucket: v.bucket, Policy: JSON.stringify({ Version: '2012-10-17', Statement: [{ Sid: 'AWSCloudTrailAclCheck', Effect: 'Allow', Principal: { Service: 'cloudtrail.amazonaws.com' }, Action: 's3:GetBucketAcl', Resource: `arn:aws:s3:::${v.bucket}` }, { Sid: 'AWSCloudTrailWrite', Effect: 'Allow', Principal: { Service: 'cloudtrail.amazonaws.com' }, Action: 's3:PutObject', Resource: `arn:aws:s3:::${v.bucket}/AWSLogs/000000000000/*`, Condition: { StringEquals: { 's3:x-amz-acl': 'bucket-owner-full-control' } } }] }) })
        const t = await aws('cloudtrail', 'CreateTrail', { Name: v.name, S3BucketName: v.bucket, IsMultiRegionTrail: !!v.multi, EnableLogFileValidation: !!v.validate })
        await aws('cloudtrail', 'StartLogging', { Name: t.TrailARN })
        return '#/cloudtrail/trails'
      }}
    />
  )
}

// ================================================================ ORGANIZATIONS
const orgNotes = { title: 'Exam notes: AWS Organizations', body: <div><ul><li>Manage many accounts: <b>consolidated billing</b> (volume discounts, shared RIs/Savings Plans), OUs, and policies.</li><li><b>SCPs</b> set the maximum permissions for accounts/OUs; they never grant. They do not affect the management account. Deny lists (deny specific things) or allow lists.</li><li><b>RCPs</b> (2024): maximum permissions on resources (S3, KMS, SQS…), for example "no access from outside the org". <b>Declarative policies</b>: enforce settings like "no public AMIs".</li><li>Tag policies, backup policies, AI opt-out. <b>Control Tower</b> sets up a landing zone with guardrails on top of Organizations.</li><li>Centralized root access management: remove member-account root credentials.</li></ul></div> }

const SCP_TEMPLATES = [
  { label: 'Deny all Regions except us-east-1', doc: { Version: '2012-10-17', Statement: [{ Sid: 'DenyOtherRegions', Effect: 'Deny', NotAction: ['iam:*', 'organizations:*', 'sts:*', 'cloudfront:*', 'route53:*', 'support:*'], Resource: '*', Condition: { StringNotEquals: { 'aws:RequestedRegion': ['us-east-1'] } } }] }, test: [['ec2:RunInstances', 'eu-west-1'], ['ec2:RunInstances', 'us-east-1'], ['iam:CreateRole', 'eu-west-1']] },
  { label: 'Prevent leaving the organization and disabling CloudTrail', doc: { Version: '2012-10-17', Statement: [{ Effect: 'Deny', Action: ['organizations:LeaveOrganization', 'cloudtrail:StopLogging', 'cloudtrail:DeleteTrail'], Resource: '*' }, { Effect: 'Allow', Action: '*', Resource: '*' }] }, test: [['cloudtrail:StopLogging', 'us-east-1'], ['s3:GetObject', 'us-east-1']] },
  { label: 'Only allow t3 instance types', doc: { Version: '2012-10-17', Statement: [{ Effect: 'Deny', Action: 'ec2:RunInstances', Resource: 'arn:aws:ec2:*:*:instance/*', Condition: { StringNotLike: { 'ec2:InstanceType': ['t3.*'] } } }, { Effect: 'Allow', Action: '*', Resource: '*' }] }, test: [['ec2:RunInstances', 'us-east-1']] }
]

function Organization() {
  const notify = useNotify()
  const [org, setOrg] = useState(null)
  const [ous, setOus] = useState([])
  const [ou, setOu] = useState('Workloads')
  const [tpl, setTpl] = useState(0)
  const [text, setText] = useState(JSON.stringify(SCP_TEMPLATES[0].doc, null, 2))
  const [res, setRes] = useState(null)
  const load = async () => {
    try {
      const o = (await aws('organizations', 'DescribeOrganization')).Organization
      const root = (await aws('organizations', 'ListRoots')).Roots?.[0]
      const children = root ? (await aws('organizations', 'ListOrganizationalUnitsForParent', { ParentId: root.Id })).OrganizationalUnits || [] : []
      setOrg({ ...o, root })
      setOus(children)
    } catch (e) { notify('error', errText(e)) }
  }
  useEffect(() => { load() }, [])
  async function simulate() {
    try {
      const doc = JSON.parse(text)
      const t = SCP_TEMPLATES[tpl]?.test || [['ec2:RunInstances', 'us-east-1']]
      const out = []
      for (const [action, region] of t) {
        const r = await aws('iam', 'SimulateCustomPolicy', { PolicyInputList: [JSON.stringify(doc), JSON.stringify({ Version: '2012-10-17', Statement: [{ Sid: 'FullAWSAccess', Effect: 'Allow', Action: '*', Resource: '*' }] })], ActionNames: [action], ContextEntries: [{ ContextKeyName: 'aws:RequestedRegion', ContextKeyValues: [region], ContextKeyType: 'string' }, { ContextKeyName: 'ec2:InstanceType', ContextKeyValues: ['m5.large'], ContextKeyType: 'string' }] })
        out.push({ action, region, decision: r.EvaluationResults?.[0]?.EvalDecision })
      }
      setRes(out)
    } catch (e) { notify('error', errText(e)) }
  }
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Accounts, organizational units and organization policies.">AWS Organizations</Header>
      <Container header={<Header variant="h2">Organization</Header>}>
        {org ? <ColumnLayout columns={4} variant="text-grid"><div><Box variant="awsui-key-label">Organization ID</Box>{org.Id}</div><div><Box variant="awsui-key-label">Feature set</Box>{org.FeatureSet === 'ALL' ? 'All features' : 'Consolidated billing only'}</div><div><Box variant="awsui-key-label">Management account</Box>{org.MasterAccountId}</div><div><Box variant="awsui-key-label">Root</Box>{org.root?.Id} · policies: {(org.root?.PolicyTypes || []).filter((p) => p.Status === 'ENABLED').map((p) => p.Type).join(', ') || 'none'}</div></ColumnLayout> : 'Loading…'}
      </Container>
      <SubTable title="Organizational units (under Root)" items={ous} trackBy="Id" columns={[{ id: 'n', header: 'Name', cell: (o) => o.Name }, { id: 'i', header: 'ID', cell: (o) => o.Id }, { id: 'x', header: '', cell: (o) => <Button variant="inline-link" onClick={async () => { try { await aws('organizations', 'DeleteOrganizationalUnit', { OrganizationalUnitId: o.Id }); load() } catch (e) { notify('error', errText(e)) } }}>Delete</Button> }]} actions={<SpaceBetween direction="horizontal" size="xs"><Input value={ou} onChange={({ detail }) => setOu(detail.value)} /><Button onClick={async () => { try { await aws('organizations', 'CreateOrganizationalUnit', { ParentId: org.root.Id, Name: ou }); notify('success', `OU ${ou} created.`); load() } catch (e) { notify('error', errText(e)) } }}>Create OU</Button></SpaceBetween>} empty="No OUs yet." />
      <Container header={<Header variant="h2" description="Write a service control policy and see what it would deny. SCPs set limits; they never grant." actions={<SpaceBetween direction="horizontal" size="xs"><Select selectedOption={{ value: String(tpl), label: SCP_TEMPLATES[tpl].label }} options={SCP_TEMPLATES.map((t, i) => ({ value: String(i), label: t.label }))} onChange={({ detail }) => { const i = Number(detail.selectedOption.value); setTpl(i); setText(JSON.stringify(SCP_TEMPLATES[i].doc, null, 2)); setRes(null) }} /><Button variant="primary" onClick={simulate}>Test policy</Button></SpaceBetween>}>Service control policy editor</Header>}>
        <SpaceBetween size="s">
          <div className="policy-json"><Textarea value={text} onChange={({ detail }) => setText(detail.value)} rows={12} spellcheck={false} /></div>
          {res && <Box>{res.map((x) => `${x.action} in ${x.region}: ${x.decision === 'allowed' ? '✅ allowed' : x.decision === 'explicitDeny' ? '⛔ denied by the SCP' : '⛔ not allowed'}`).join(' · ')}<Box variant="small" color="text-body-secondary">Evaluated together with the default FullAWSAccess SCP that AWS attaches to every OU and account.</Box></Box>}
          <NotInEmulator feature="Creating and attaching SCPs, creating accounts" lesson="The emulator has the organization, root and OUs, but CreatePolicy, AttachPolicy, CreateAccount and EnablePolicyType are not implemented. On AWS you would create this SCP and attach it to an OU; accounts in the OU are then limited by it (the management account is never affected)." />
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  )
}

// ================================================================ AWS BACKUP
const bkNotes = { title: 'Exam notes: AWS Backup', body: <div><ul><li>One place to back up EBS, EC2, RDS/Aurora, DynamoDB, EFS, FSx, S3, Storage Gateway… with <b>backup plans</b> (schedule + retention + cold storage) and <b>resource assignments</b> by tag or ARN.</li><li><b>Cross-Region</b> and <b>cross-account</b> copies for disaster recovery.</li><li><b>Vault Lock</b> (WORM): retention cannot be shortened, even by root, in compliance mode. Logically air-gapped vaults for ransomware protection.</li><li>The service role must trust backup.amazonaws.com (AWSBackupDefaultServiceRole).</li></ul></div> }

const backupRole = () => serviceRole('practice-backup-role', 'backup.amazonaws.com', 'arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyForBackup')

function Vaults() {
  const notify = useNotify()
  const [name, setName] = useState('practice-vault')
  return (
    <SpaceBetween size="l">
      <ResourceTable
        title="Backup vaults" description="Where recovery points are stored, encrypted with KMS." help={bkNotes}
        load={async () => (await aws('backup', 'ListBackupVaults')).BackupVaultList || []}
        trackBy="BackupVaultName" nameOf={(v) => v.BackupVaultName} what="backup vault"
        remove={(v) => aws('backup', 'DeleteBackupVault', { BackupVaultName: v.BackupVaultName })} deleteWarning="The vault must be empty and not locked."
        actions={(sel) => [{ id: 'lock', text: 'Add vault lock (min 7 days)', disabled: !sel[0] || sel[0].Locked, done: 'Vault lock added: recovery points must be kept at least 7 days.', run: ([v]) => aws('backup', 'PutBackupVaultLockConfiguration', { BackupVaultName: v.BackupVaultName, MinRetentionDays: 7 }) }]}
        headerExtra={<SpaceBetween direction="horizontal" size="xs"><Input value={name} onChange={({ detail }) => setName(detail.value)} ariaLabel="Vault name" /><Button variant="primary" onClick={async () => { try { await aws('backup', 'CreateBackupVault', { BackupVaultName: name }); notify('success', `Vault ${name} created.`); window.location.hash = `/backup?r=${Date.now()}` } catch (e) { notify('error', errText(e)) } }}>Create backup vault</Button></SpaceBetween>}
        columns={[{ id: 'n', header: 'Vault name', cell: (v) => v.BackupVaultName }, { id: 'r', header: 'Recovery points', cell: (v) => v.NumberOfRecoveryPoints }, { id: 'l', header: 'Vault lock', cell: (v) => (v.Locked ? <Badge color="red">Locked</Badge> : 'None') }, { id: 'c', header: 'Created', cell: (v) => fmtDate(v.CreationDate) }]}
      />
      <Jobs />
    </SpaceBetween>
  )
}

function Jobs() {
  const notify = useNotify()
  const [jobs, setJobs] = useState([])
  const [res, setRes] = useState(null)
  const [vault, setVault] = useState(null)
  const [opts, setOpts] = useState({ res: [], vaults: [] })
  const load = () => aws('backup', 'ListBackupJobs').then((x) => setJobs(x.BackupJobs || [])).catch(() => {})
  useEffect(() => {
    load()
    ;(async () => {
      const tables = await Promise.all(((await aws('dynamodb', 'ListTables').catch(() => ({}))).TableNames || []).map(async (t) => ({ value: (await aws('dynamodb', 'DescribeTable', { TableName: t })).Table.TableArn, label: `DynamoDB: ${t}` })))
      const fss = ((await aws('efs', 'DescribeFileSystems').catch(() => ({}))).FileSystems || []).map((f) => ({ value: f.FileSystemArn, label: `EFS: ${f.Name || f.FileSystemId}` }))
      const vaults = ((await aws('backup', 'ListBackupVaults').catch(() => ({}))).BackupVaultList || []).map((v) => ({ value: v.BackupVaultName, label: v.BackupVaultName }))
      setOpts({ res: [...tables, ...fss], vaults })
    })()
  }, [])
  return (
    <Table
      items={jobs} trackBy="BackupJobId" wrapLines
      header={<Header counter={`(${jobs.length})`} description="On-demand backups use the practice-backup-role (trusts backup.amazonaws.com)." actions={<SpaceBetween direction="horizontal" size="xs"><Select selectedOption={res} onChange={({ detail }) => setRes(detail.selectedOption)} options={opts.res} placeholder="Resource" empty="No DynamoDB tables or EFS file systems" /><Select selectedOption={vault} onChange={({ detail }) => setVault(detail.selectedOption)} options={opts.vaults} placeholder="Vault" /><Button disabled={!res || !vault} onClick={async () => { try { const role = await backupRole(); await aws('backup', 'StartBackupJob', { BackupVaultName: vault.value, ResourceArn: res.value, IamRoleArn: role }); notify('success', 'Backup job started.'); setTimeout(load, 1500) } catch (e) { notify('error', errText(e)) } }}>Create on-demand backup</Button></SpaceBetween>}>Backup jobs</Header>}
      columnDefinitions={[{ id: 'r', header: 'Resource', cell: (j) => j.ResourceArn.split(/[:/]/).pop() }, { id: 't', header: 'Type', cell: (j) => j.ResourceType }, { id: 's', header: 'Status', cell: (j) => <State value={j.State} /> }, { id: 'm', header: 'Message', cell: (j) => j.StatusMessage || '-' }, { id: 'v', header: 'Vault', cell: (j) => j.BackupVaultName }, { id: 'c', header: 'Created', cell: (j) => fmtDate(j.CreationDate) }]}
      empty={<Box textAlign="center">No jobs yet.</Box>}
    />
  )
}

// ListBackupPlans is not implemented in the emulator: remember plan IDs created here and read each with GetBackupPlan.
const PLAN_KEY = 'pc-backup-plans'
const storedPlans = () => { try { return JSON.parse(localStorage.getItem(PLAN_KEY) || '[]') } catch { return [] } }
const savePlans = (ids) => { try { localStorage.setItem(PLAN_KEY, JSON.stringify([...new Set(ids)])) } catch {} }
async function listPlans() {
  try { return (await aws('backup', 'ListBackupPlans')).BackupPlansList || [] } catch (e) {
    if (!/not implemented/i.test(e.message)) throw e
    const out = []
    for (const id of storedPlans()) { try { const p = await aws('backup', 'GetBackupPlan', { BackupPlanId: id }); out.push({ BackupPlanId: id, BackupPlanName: p.BackupPlan.BackupPlanName, CreationDate: p.CreationDate, LastExecutionDate: p.LastExecutionDate, rules: p.BackupPlan.Rules }) } catch {} }
    savePlans(out.map((p) => p.BackupPlanId))
    return out
  }
}

function Plans() {
  return (
    <ResourceTable
      title="Backup plans" description="Schedules, retention and resource assignments." help={bkNotes}
      load={listPlans}
      trackBy="BackupPlanId" nameOf={(p) => p.BackupPlanName} createHref="#/backup/plans/create" createText="Create backup plan" what="backup plan"
      remove={async (p) => { for (const s of (await aws('backup', 'ListBackupSelections', { BackupPlanId: p.BackupPlanId }).catch(() => ({}))).BackupSelectionsList || []) await aws('backup', 'DeleteBackupSelection', { BackupPlanId: p.BackupPlanId, SelectionId: s.SelectionId }); await aws('backup', 'DeleteBackupPlan', { BackupPlanId: p.BackupPlanId }); savePlans(storedPlans().filter((x) => x !== p.BackupPlanId)) }}
      columns={[{ id: 'n', header: 'Backup plan name', cell: (p) => p.BackupPlanName }, { id: 'i', header: 'ID', cell: (p) => p.BackupPlanId }, { id: 'c', header: 'Created', cell: (p) => fmtDate(p.CreationDate) }, { id: 'r', header: 'Rules', cell: (p) => (p.rules || []).map((x) => `${x.ScheduleExpression}, keep ${x.Lifecycle?.DeleteAfterDays ?? '∞'} d`).join('; ') || '-' }, { id: 'l', header: 'Last execution', cell: (p) => fmtDate(p.LastExecutionDate) }]}
    />
  )
}

function CreatePlan() {
  return (
    <CreateForm
      crumbs={crumbs(['AWS Backup', '#/backup'], ['Backup plans', '#/backup/plans'], ['Create', '#/backup/plans/create'])} title="Create backup plan" help={bkNotes}
      sections={[
        { title: 'Backup rule', fields: [
          { id: 'name', label: 'Backup plan name', required: true, placeholder: 'daily-35d' },
          { id: 'vault', label: 'Backup vault', type: 'select', required: true, loadOptions: async () => ((await aws('backup', 'ListBackupVaults')).BackupVaultList || []).map((v) => ({ value: v.BackupVaultName, label: v.BackupVaultName })), empty: 'Create a vault first' },
          { id: 'freq', label: 'Backup frequency', type: 'select', default: 'cron(0 5 ? * * *)', options: [{ value: 'cron(0 * ? * * *)', label: 'Hourly' }, { value: 'cron(0 5 ? * * *)', label: 'Daily at 05:00 UTC' }, { value: 'cron(0 5 ? * 1 *)', label: 'Weekly (Sunday)' }, { value: 'cron(0 5 1 * ? *)', label: 'Monthly' }] },
          { id: 'cold', label: 'Move to cold storage after (days, 0 = never)', type: 'number', default: 0 },
          { id: 'retain', label: 'Retention (days)', type: 'number', default: 35, validate: (n, v) => (v.cold && n < v.cold + 90 ? 'Retention must be at least 90 days after the move to cold storage.' : '') }
        ] },
        { title: 'Resource assignment', fields: [
          { id: 'tagKey', label: 'Assign resources with tag key', default: 'backup' },
          { id: 'tagValue', label: 'and value', default: 'daily' }
        ] }
      ]}
      submitText="Create plan"
      onSubmit={async (v) => {
        const plan = await aws('backup', 'CreateBackupPlan', { BackupPlan: { BackupPlanName: v.name, Rules: [{ RuleName: 'rule-1', TargetBackupVaultName: v.vault, ScheduleExpression: v.freq, Lifecycle: { ...(v.cold ? { MoveToColdStorageAfterDays: v.cold } : {}), DeleteAfterDays: v.retain } }] } })
        savePlans([...storedPlans(), plan.BackupPlanId])
        const role = await backupRole()
        await aws('backup', 'CreateBackupSelection', { BackupPlanId: plan.BackupPlanId, BackupSelection: { SelectionName: `tag-${v.tagKey}`, IamRoleArn: role, ListOfTags: [{ ConditionType: 'STRINGEQUALS', ConditionKey: v.tagKey, ConditionValue: v.tagValue }] } })
        return '#/backup/plans'
      }}
    />
  )
}

// ================================================================ registry
export default [
  { id: 'efs', section: 'Storage', group: 'EFS', nav: [{ text: 'File systems', href: '#/efs' }], home: { key: 'efs', name: 'EFS', color: '#7AA116', href: '#/efs' },
    routes: [r(/^\/efs$/, () => <FileSystems />, '#/efs', 'table', 'EFS file systems'), r(/^\/efs\/create$/, () => <CreateFileSystem />, '#/efs', 'form', 'Create file system'), r(/^\/efs\/fs\/([\w-]+)$/, (m) => <FileSystemPage id={m[1]} />, '#/efs', 'default', (m) => `EFS ${m[1]}`)],
    tasks: [{ title: 'Share files between servers', sub: 'With Amazon EFS · 3 mins', href: '#/efs/create', check: async () => ((await aws('efs', 'DescribeFileSystems')).FileSystems || []).length > 0 }] },
  { id: 'containers', section: 'Containers', group: 'ECS and ECR', nav: [{ text: 'ECS clusters', href: '#/ecs' }, { text: 'ECR repositories', href: '#/ecr' }], home: { key: 'ecs', name: 'ECS', color: '#ED7100', href: '#/ecs' },
    routes: [r(/^\/ecs$/, () => <Clusters />, '#/ecs', 'table', 'ECS clusters'), r(/^\/ecs\/create$/, () => <CreateCluster />, '#/ecs', 'form', 'Create cluster'), r(/^\/ecs\/cluster\/([^/]+)$/, (m) => <ClusterPage name={dec(m[1])} />, '#/ecs', 'default', (m) => `ECS ${dec(m[1])}`), r(/^\/ecr$/, () => <Repositories />, '#/ecr', 'table', 'ECR repositories'), r(/^\/ecr\/create$/, () => <CreateRepository />, '#/ecr', 'form', 'Create repository'), r(/^\/ecr\/repo\/(.+)$/, (m) => <RepositoryPage name={dec(m[1])} />, '#/ecr', 'default', (m) => `ECR ${dec(m[1])}`)],
    tasks: [{ title: 'Run containers without servers', sub: 'With ECS on Fargate · 5 mins', href: '#/ecs/create', check: async () => ((await aws('ecs', 'ListClusters')).clusterArns || []).length > 0 }] },
  { id: 'kinesis', section: 'Application integration', group: 'Kinesis', nav: [{ text: 'Data streams', href: '#/kinesis' }], home: { key: 'kinesis', name: 'KDS', color: '#8C4FFF', href: '#/kinesis' },
    routes: [r(/^\/kinesis$/, () => <Streams />, '#/kinesis', 'table', 'Kinesis data streams'), r(/^\/kinesis\/create$/, () => <CreateStream />, '#/kinesis', 'form', 'Create data stream'), r(/^\/kinesis\/s\/([^/]+)$/, (m) => <StreamPage name={dec(m[1])} />, '#/kinesis', 'default', (m) => `Kinesis ${dec(m[1])}`)],
    tasks: [{ title: 'Stream clicks in real time', sub: 'With Kinesis Data Streams · 3 mins', href: '#/kinesis/create', check: async () => ((await aws('kinesis', 'ListStreams')).StreamNames || []).length > 0 }] },
  { id: 'cloudtrail', section: 'Management and governance', group: 'CloudTrail', nav: [{ text: 'Event history', href: '#/cloudtrail' }, { text: 'Trails', href: '#/cloudtrail/trails' }], home: { key: 'cloudtrail', name: 'CT', color: '#E7157B', href: '#/cloudtrail' },
    routes: [r(/^\/cloudtrail$/, () => <EventHistory />, '#/cloudtrail', 'default', 'CloudTrail event history'), r(/^\/cloudtrail\/trails$/, () => <Trails />, '#/cloudtrail/trails', 'table', 'CloudTrail trails'), r(/^\/cloudtrail\/create$/, () => <CreateTrail />, '#/cloudtrail/trails', 'form', 'Create trail')],
    tasks: [{ title: 'Find out who deleted something', sub: 'With CloudTrail event history · 2 mins', href: '#/cloudtrail', check: async () => ((await aws('cloudtrail', 'DescribeTrails')).trailList || []).length > 0 }] },
  { id: 'organizations', section: 'Management and governance', group: 'Organizations', nav: [{ text: 'AWS accounts and policies', href: '#/organizations' }], home: { key: 'organizations', name: 'ORG', color: '#E7157B', href: '#/organizations' },
    routes: [r(/^\/organizations$/, () => <Organization />, '#/organizations', 'default', 'AWS Organizations')] },
  { id: 'backup', section: 'Storage', group: 'AWS Backup', nav: [{ text: 'Vaults and jobs', href: '#/backup' }, { text: 'Backup plans', href: '#/backup/plans' }], home: { key: 'backup', name: 'BKP', color: '#7AA116', href: '#/backup' },
    routes: [r(/^\/backup(\?.*)?$/, () => <Vaults />, '#/backup', 'default', 'AWS Backup'), r(/^\/backup\/plans$/, () => <Plans />, '#/backup/plans', 'table', 'Backup plans'), r(/^\/backup\/plans\/create$/, () => <CreatePlan />, '#/backup/plans', 'form', 'Create backup plan')],
    tasks: [{ title: 'Back up everything tagged backup=daily', sub: 'With AWS Backup plans · 4 mins', href: '#/backup/plans/create', check: async () => (await listPlans()).length > 0 }] }
]
