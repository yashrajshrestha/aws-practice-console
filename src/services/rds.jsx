// Amazon RDS and Aurora: databases, create wizard, replicas, snapshots, subnet and parameter groups.
import React from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import ButtonDropdown from '@cloudscape-design/components/button-dropdown'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import Alert from '@cloudscape-design/components/alert'
import Badge from '@cloudscape-design/components/badge'
import { go, useNotify } from '../shell.jsx'
import { aws, fmtDate, State, ResourceTable, DetailPage, CreateForm, SubTable, NotInEmulator, Json, loaders, crumbs } from '../lib/kit.jsx'

const base = (text, href) => crumbs(['RDS', '#/rds'], [text, href])
const enc = encodeURIComponent
const dec = decodeURIComponent

const notes = {
  db: {
    title: 'Exam notes: RDS',
    body: (
      <div>
        <ul>
          <li><b>Multi-AZ instance</b>: a synchronous standby in another AZ for <b>high availability</b>. Automatic failover (DNS flips, ~60 s). The standby serves no reads.</li>
          <li><b>Multi-AZ DB cluster</b>: one writer + two <b>readable</b> standbys, faster failover.</li>
          <li><b>Read replicas</b>: asynchronous copies for <b>read scaling</b> (up to 15), in-Region or cross-Region; can be promoted for DR.</li>
          <li><b>Aurora</b>: storage auto-grows to 128 TiB, 6 copies across 3 AZs, up to 15 replicas, a <b>reader endpoint</b> that load balances. <b>Global Database</b> for cross-Region DR (&lt; 1 s lag). <b>Serverless v2</b> for spiky load.</li>
          <li>Backups: automated (1-35 days, point-in-time restore) and manual snapshots (kept until deleted).</li>
          <li>Encryption at rest must be chosen at creation. To encrypt an existing DB: snapshot → copy encrypted → restore.</li>
          <li>Credentials: let RDS manage the master password in <b>Secrets Manager</b> (rotation included). IAM database authentication for MySQL/PostgreSQL.</li>
          <li><b>RDS Proxy</b>: pools connections (great for Lambda), faster failover. <b>Blue/Green deployments</b>: safe upgrades with a quick switchover.</li>
        </ul>
      </div>
    )
  },
  snap: {
    title: 'Exam notes: RDS snapshots',
    body: <div><p>Restoring always creates a <b>new</b> DB instance with a new endpoint. Copy snapshots to other Regions or share them with other accounts (encrypted ones need the KMS key shared).</p><p>Automated backups are deleted with the DB unless you keep them; manual snapshots stay.</p></div>
  },
  sng: {
    title: 'Exam notes: DB subnet groups',
    body: <div><p>A DB subnet group lists the private subnets RDS may use. Include subnets in at least <b>two AZs</b> (required for Multi-AZ). Keep databases in private subnets and allow access only from the app tier's security group.</p></div>
  }
}

const ENGINES = [
  { value: 'aurora-mysql', label: 'Aurora (MySQL Compatible)', description: 'Up to 5x MySQL throughput, 6-way replicated storage.' },
  { value: 'aurora-postgresql', label: 'Aurora (PostgreSQL Compatible)', description: 'Up to 3x PostgreSQL throughput.' },
  { value: 'mysql', label: 'MySQL', description: 'Most popular open-source database.' },
  { value: 'postgres', label: 'PostgreSQL', description: 'Advanced open-source database.' },
  { value: 'mariadb', label: 'MariaDB', description: 'Community fork of MySQL.' }
]
const CLASSES = ['db.t4g.micro', 'db.t3.micro', 'db.t4g.small', 'db.t3.medium', 'db.m7g.large', 'db.m6i.large', 'db.r7g.large', 'db.r6g.large', 'db.r6i.xlarge'].map((c) => ({ value: c, label: c, description: c.includes('.t') ? 'Burstable' : c.includes('.m') ? 'Standard' : 'Memory optimized' }))
const isAurora = (e) => String(e || '').startsWith('aurora')

// ================================================================ DATABASES
function Databases() {
  return (
    <ResourceTable
      title="Databases"
      description="RDS DB instances and Aurora DB clusters."
      help={notes.db}
      load={async () => {
        const [i, c] = await Promise.all([aws('rds', 'DescribeDBInstances'), aws('rds', 'DescribeDBClusters').catch(() => ({ DBClusters: [] }))])
        const clusters = (c.DBClusters || []).map((x) => ({ id: x.DBClusterIdentifier, kind: 'cluster', role: 'Regional cluster', status: x.Status, engine: x.Engine, version: x.EngineVersion, size: `${(x.DBClusterMembers || []).length} instances`, az: (x.AvailabilityZones || []).length ? `${x.AvailabilityZones.length} zones` : '-', multiaz: x.MultiAZ }))
        const inst = (i.DBInstances || []).map((x) => ({ id: x.DBInstanceIdentifier, kind: 'instance', role: x.DBClusterIdentifier ? `Instance of ${x.DBClusterIdentifier}` : x.ReadReplicaSourceDBInstanceIdentifier ? 'Replica' : (x.ReadReplicaDBInstanceIdentifiers || []).length ? 'Primary' : 'Instance', status: x.DBInstanceStatus, engine: x.Engine, version: x.EngineVersion, size: x.DBInstanceClass, az: x.AvailabilityZone, multiaz: x.MultiAZ }))
        return [...clusters, ...inst]
      }}
      trackBy="id"
      nameOf={(d) => d.id}
      createHref="#/rds/create"
      createText="Create database"
      what="database"
      remove={(d) => (d.kind === 'cluster' ? aws('rds', 'DeleteDBCluster', { DBClusterIdentifier: d.id, SkipFinalSnapshot: true }) : aws('rds', 'DeleteDBInstance', { DBInstanceIdentifier: d.id, SkipFinalSnapshot: true, DeleteAutomatedBackups: true }))}
      deleteWarning={(d) => (d?.kind === 'cluster' ? 'Delete the cluster\'s instances first.' : 'No final snapshot is taken from this list. Use the database page to keep one.')}
      columns={[
        { id: 'id', header: 'DB identifier', cell: (d) => <Link href={`#/rds/${d.kind === 'cluster' ? 'cluster' : 'db'}/${enc(d.id)}`}>{d.id}</Link> },
        { id: 'status', header: 'Status', cell: (d) => <State value={d.status} /> },
        { id: 'role', header: 'Role', cell: (d) => d.role },
        { id: 'engine', header: 'Engine', cell: (d) => `${d.engine} ${d.version || ''}` },
        { id: 'size', header: 'Size', cell: (d) => d.size },
        { id: 'az', header: 'Region & AZ', cell: (d) => d.az || '-' },
        { id: 'maz', header: 'Multi-AZ', cell: (d) => (d.multiaz ? 'Yes' : 'No') }
      ]}
    />
  )
}

// ================================================================ CREATE
function CreateDatabase() {
  return (
    <CreateForm
      crumbs={base('Databases', '#/rds').concat({ text: 'Create database', href: '#/rds/create' })}
      title="Create database"
      description="Standard create: you choose every option."
      help={notes.db}
      sections={[
        { title: 'Engine options', fields: [
          { id: 'engine', label: 'Engine type', type: 'tiles', default: 'mysql', columns: 3, options: ENGINES },
          { id: 'version', label: 'Engine version', type: 'select', required: true, loadOptions: async () => {
            const out = []
            for (const e of ENGINES.map((x) => x.value)) {
              const r = await aws('rds', 'DescribeDBEngineVersions', { Engine: e }).catch(() => ({ DBEngineVersions: [] }))
              out.push(...(r.DBEngineVersions || []).map((v) => {
                const d = v.DBEngineVersionDescription || v.Engine
                return { value: v.EngineVersion, label: d.includes(v.EngineVersion) ? d : `${d} ${v.EngineVersion}`, tags: [e] }
              }))
            }
            return out
          }, filterOptions: (o, v) => o.filter((x) => x.tags?.includes(v.engine)).reverse() }
        ] },
        { title: 'Templates', fields: [
          { id: 'template', label: 'Choose a template', type: 'tiles', default: 'dev', columns: 3, options: [
            { value: 'prod', label: 'Production', description: 'High availability and fast, consistent performance.' },
            { value: 'dev', label: 'Dev/Test', description: 'For development outside production.' },
            { value: 'free', label: 'Free tier', description: 'Single-AZ, db.t4g.micro, 20 GiB.' }
          ] }
        ] },
        { title: 'Availability and durability', fields: [
          { id: 'az', label: 'Deployment options', type: 'radio', default: 'single', showIf: (v) => !isAurora(v.engine) && v.template !== 'free', options: [
            { value: 'cluster', label: 'Multi-AZ DB cluster', description: 'One writer and two readable standbys in three AZs. Faster failover.' },
            { value: 'multi', label: 'Multi-AZ DB instance', description: 'A standby in another AZ for failover. The standby serves no traffic.' },
            { value: 'single', label: 'Single-AZ DB instance', description: 'No standby. Cheapest; fine for dev.' }
          ] }
        ] },
        { title: 'Settings', fields: [
          { id: 'id', label: 'DB instance identifier', required: true, placeholder: 'app-db', validate: (v) => (/^[a-zA-Z][a-zA-Z0-9-]{0,62}$/.test(v) && !/--|-$/.test(v) ? '' : 'Start with a letter; letters, numbers and single hyphens; no hyphen at the end.') },
          { id: 'user', label: 'Master username', default: 'admin', required: true },
          { id: 'creds', label: 'Credentials management', type: 'radio', default: 'secrets', options: [
            { value: 'secrets', label: 'Managed in AWS Secrets Manager', description: 'RDS creates and rotates the password. Recommended.' },
            { value: 'self', label: 'Self managed', description: 'You type the password and must rotate it yourself.' }
          ] },
          { id: 'pw', label: 'Master password', secret: true, showIf: (v) => v.creds === 'self', validate: (p, v) => (v.creds === 'self' && (p || '').length < 8 ? 'At least 8 characters.' : ''), description: 'Practice value only. Never reuse a real password here.' }
        ] },
        { title: 'Instance configuration', fields: [
          { id: 'class', label: 'DB instance class', type: 'select', default: 'db.t4g.micro', options: (v) => (v.template === 'free' ? CLASSES.slice(0, 2) : CLASSES) }
        ] },
        { title: 'Storage', fields: [
          { id: 'storage', label: 'Storage type', type: 'select', default: 'gp3', showIf: (v) => !isAurora(v.engine), options: [{ value: 'gp3', label: 'General Purpose SSD (gp3)' }, { value: 'gp2', label: 'General Purpose SSD (gp2)' }, { value: 'io2', label: 'Provisioned IOPS SSD (io2)' }] },
          { id: 'size', label: 'Allocated storage (GiB)', type: 'number', default: 20, showIf: (v) => !isAurora(v.engine), validate: (n) => (n < 20 ? 'At least 20 GiB.' : '') },
          { id: 'maxsize', label: 'Storage autoscaling: maximum (GiB)', type: 'number', default: 1000, showIf: (v) => !isAurora(v.engine), description: 'RDS grows storage automatically up to this size.' }
        ] },
        { title: 'Connectivity', fields: [
          { id: 'sng', label: 'DB subnet group', type: 'select', required: true, loadOptions: async () => ((await aws('rds', 'DescribeDBSubnetGroups')).DBSubnetGroups || []).map((g) => ({ value: g.DBSubnetGroupName, label: g.DBSubnetGroupName, description: `${g.VpcId} · ${(g.Subnets || []).length} subnets` })), empty: 'Create a DB subnet group first' },
          { id: 'public', label: 'Public access', type: 'toggle', default: false, toggleText: (on) => (on ? 'Yes: reachable from outside the VPC (avoid)' : 'No: only from inside the VPC (recommended)') },
          { id: 'sgs', label: 'VPC security groups', type: 'multiselect', loadOptions: () => loaders.securityGroups(), description: 'Allow the database port only from your app servers\' security group.' }
        ] },
        { title: 'Additional configuration', fields: [
          { id: 'dbname', label: 'Initial database name', placeholder: 'appdb', showIf: (v) => !isAurora(v.engine) },
          { id: 'backup', label: 'Backup retention period (days)', type: 'number', default: 7, validate: (n) => (n < 0 || n > 35 ? '0 to 35 days. 0 turns automated backups off.' : '') },
          { id: 'encrypt', label: 'Encryption', type: 'toggle', default: true, toggleText: (on) => (on ? 'Enable encryption (aws/rds key)' : 'Not encrypted (cannot be turned on later)') },
          { id: 'protect', label: 'Deletion protection', type: 'toggle', default: false, toggleText: (on) => (on ? 'On' : 'Off') }
        ] }
      ]}
      submitText="Create database"
      onSubmit={async (v) => {
        const common = { Engine: v.engine, EngineVersion: v.version, MasterUsername: v.user, ...(v.creds === 'secrets' ? { ManageMasterUserPassword: true } : { MasterUserPassword: v.pw }), DBSubnetGroupName: v.sng, BackupRetentionPeriod: v.backup, StorageEncrypted: !!v.encrypt, DeletionProtection: !!v.protect, ...(v.sgs?.length ? { VpcSecurityGroupIds: v.sgs } : {}) }
        if (isAurora(v.engine)) {
          await aws('rds', 'CreateDBCluster', { DBClusterIdentifier: v.id, ...common })
          await aws('rds', 'CreateDBInstance', { DBInstanceIdentifier: `${v.id}-instance-1`, DBClusterIdentifier: v.id, Engine: v.engine, DBInstanceClass: v.class.replace('t4g.micro', 't4g.medium').replace('t3.micro', 't3.medium') })
          return `#/rds/cluster/${enc(v.id)}`
        }
        await aws('rds', 'CreateDBInstance', { DBInstanceIdentifier: v.id, DBInstanceClass: v.class, AllocatedStorage: v.size, MaxAllocatedStorage: v.maxsize > v.size ? v.maxsize : undefined, StorageType: v.storage, MultiAZ: v.template !== 'free' && v.az !== 'single', PubliclyAccessible: !!v.public, ...(v.dbname ? { DBName: v.dbname } : {}), ...common })
        return `#/rds/db/${enc(v.id)}`
      }}
      cli={(v) => (isAurora(v.engine) ? `aws rds create-db-cluster --db-cluster-identifier ${v.id || 'ID'} --engine ${v.engine} --master-username ${v.user} --manage-master-user-password --db-subnet-group-name ${v.sng || 'SUBNET_GROUP'}\naws rds create-db-instance --db-instance-identifier ${v.id || 'ID'}-instance-1 --db-cluster-identifier ${v.id || 'ID'} --engine ${v.engine} --db-instance-class ${v.class}` : `aws rds create-db-instance --db-instance-identifier ${v.id || 'ID'} --engine ${v.engine} --engine-version ${v.version || 'VERSION'} --db-instance-class ${v.class} --allocated-storage ${v.size} --storage-type ${v.storage} --master-username ${v.user} ${v.creds === 'secrets' ? '--manage-master-user-password' : '--master-user-password ****'} --db-subnet-group-name ${v.sng || 'SUBNET_GROUP'}${v.az !== 'single' && v.template !== 'free' ? ' --multi-az' : ''}${v.encrypt ? ' --storage-encrypted' : ''} --backup-retention-period ${v.backup}${v.public ? ' --publicly-accessible' : ' --no-publicly-accessible'}`)}
    />
  )
}

// ================================================================ INSTANCE DETAIL
function DbActions({ d, reload }) {
  const notify = useNotify()
  const id = d.DBInstanceIdentifier
  const run = async (fn, msg, after) => {
    try { await fn(); notify('success', msg); after ? go(after) : setTimeout(reload, 1200) } catch (e) { notify('error', e.message) }
  }
  return (
    <ButtonDropdown
      items={[
        { id: 'replica', text: 'Create read replica', disabled: !!d.ReadReplicaSourceDBInstanceIdentifier || !!d.DBClusterIdentifier },
        { id: 'promote', text: 'Promote', disabled: !d.ReadReplicaSourceDBInstanceIdentifier },
        { id: 'snap', text: 'Take snapshot' },
        { id: 'modify', text: 'Modify' },
        { id: 'stop', text: 'Stop temporarily', disabled: d.DBInstanceStatus !== 'available' },
        { id: 'start', text: 'Start', disabled: d.DBInstanceStatus !== 'stopped' },
        { id: 'reboot', text: 'Reboot' },
        { id: 'failover', text: 'Reboot with failover', disabled: !d.MultiAZ },
        { id: 'pitr', text: 'Restore to point in time' }
      ]}
      onItemClick={({ detail }) => {
        const a = detail.id
        if (a === 'replica') run(() => aws('rds', 'CreateDBInstanceReadReplica', { DBInstanceIdentifier: `${id}-replica-${Date.now() % 10000}`, SourceDBInstanceIdentifier: id }), 'Read replica is being created (asynchronous replication).', '/rds')
        if (a === 'promote') run(() => aws('rds', 'PromoteReadReplica', { DBInstanceIdentifier: id }), 'Promoting: the replica becomes a standalone, writable DB.')
        if (a === 'snap') run(() => aws('rds', 'CreateDBSnapshot', { DBInstanceIdentifier: id, DBSnapshotIdentifier: `${id}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}` }), 'Snapshot started. See Snapshots.')
        if (a === 'modify') go(`/rds/db/${enc(id)}/modify`)
        if (a === 'stop') run(() => aws('rds', 'StopDBInstance', { DBInstanceIdentifier: id }), 'Stopping. RDS starts it again automatically after 7 days.')
        if (a === 'start') run(() => aws('rds', 'StartDBInstance', { DBInstanceIdentifier: id }), 'Starting.')
        if (a === 'reboot') run(() => aws('rds', 'RebootDBInstance', { DBInstanceIdentifier: id }), 'Rebooting.')
        if (a === 'failover') run(() => aws('rds', 'RebootDBInstance', { DBInstanceIdentifier: id, ForceFailover: true }), 'Rebooting with failover: the standby becomes primary; the endpoint name stays the same.')
        if (a === 'pitr') run(() => aws('rds', 'RestoreDBInstanceToPointInTime', { SourceDBInstanceIdentifier: id, TargetDBInstanceIdentifier: `${id}-pitr`, UseLatestRestorableTime: true }), 'Restoring to a new instance.')
      }}
    >
      Actions
    </ButtonDropdown>
  )
}

function DbDetail({ id }) {
  return (
    <DetailPage
      crumbs={base('Databases', '#/rds').concat({ text: id, href: `#/rds/db/${enc(id)}` })}
      help={notes.db}
      load={async () => {
        const d = (await aws('rds', 'DescribeDBInstances', { DBInstanceIdentifier: id })).DBInstances[0]
        const snaps = (await aws('rds', 'DescribeDBSnapshots', { DBInstanceIdentifier: id }).catch(() => ({ DBSnapshots: [] }))).DBSnapshots || []
        return { ...d, snaps }
      }}
      title={(d) => d.DBInstanceIdentifier}
      actions={(d, reload) => <DbActions d={d} reload={reload} />}
      summary={(d) => [
        { label: 'DB identifier', value: d.DBInstanceIdentifier },
        { label: 'Status', value: <State value={d.DBInstanceStatus} /> },
        { label: 'Role', value: d.ReadReplicaSourceDBInstanceIdentifier ? `Replica of ${d.ReadReplicaSourceDBInstanceIdentifier}` : (d.ReadReplicaDBInstanceIdentifiers || []).length ? `Primary (${d.ReadReplicaDBInstanceIdentifiers.length} replica)` : 'Instance' },
        { label: 'Engine', value: `${d.Engine} ${d.EngineVersion}` },
        { label: 'Class', value: d.DBInstanceClass },
        { label: 'Region & AZ', value: `${d.AvailabilityZone || '-'}${d.SecondaryAvailabilityZone ? ` (standby ${d.SecondaryAvailabilityZone})` : ''}` },
        { label: 'Multi-AZ', value: d.MultiAZ ? <Badge color="green">Yes</Badge> : 'No' },
        { label: 'Storage', value: `${d.AllocatedStorage} GiB ${d.StorageType || ''}${d.MaxAllocatedStorage ? ` (autoscaling to ${d.MaxAllocatedStorage})` : ''}` },
        { label: 'Encryption', value: d.StorageEncrypted ? 'Enabled' : 'Not enabled' }
      ]}
      remove={(d) => aws('rds', 'DeleteDBInstance', { DBInstanceIdentifier: d.DBInstanceIdentifier, SkipFinalSnapshot: false, FinalDBSnapshotIdentifier: `${d.DBInstanceIdentifier}-final-${Date.now() % 100000}` })}
      nameOf={(d) => d.DBInstanceIdentifier}
      afterDelete="#/rds"
      what="database"
      deleteWarning={(d) => (d.DeletionProtection ? 'Deletion protection is on. Turn it off with Modify first.' : 'A final snapshot is taken before deleting. Automated backups are removed.')}
      tabs={(d) => [
        {
          id: 'conn',
          label: 'Connectivity & security',
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Endpoint & port</Header>}>
                <SubTable title="Connection details" items={[{ k: 1 }]} trackBy="k" columns={[{ id: 'e', header: 'Endpoint', cell: () => d.Endpoint?.Address || 'Creating…' }, { id: 'p', header: 'Port', cell: () => d.Endpoint?.Port || '-' }, { id: 'pub', header: 'Publicly accessible', cell: () => (d.PubliclyAccessible ? 'Yes' : 'No') }, { id: 'vpc', header: 'VPC', cell: () => d.DBSubnetGroup?.VpcId || '-' }, { id: 'sng', header: 'Subnet group', cell: () => d.DBSubnetGroup?.DBSubnetGroupName || '-' }]} />
              </Container>
              {d.Endpoint?.Address === '127.0.0.1' && (
                <Alert type="info" header="This practice database really listens on your laptop">
                  The emulator serves it at 127.0.0.1:{d.Endpoint.Port}. With a {d.Engine.includes('postgres') ? 'psql' : 'mysql'} client you can connect as {d.MasterUsername}. On AWS you would connect from an instance in the VPC, never from the internet.
                </Alert>
              )}
              <SubTable title="Security group rules" items={(d.VpcSecurityGroups || []).map((g) => ({ g: g.VpcSecurityGroupId, s: g.Status }))} trackBy="g" columns={[{ id: 'g', header: 'Security group', cell: (x) => <Link href={`#/vpc/sgs/${x.g}`}>{x.g}</Link> }, { id: 's', header: 'Status', cell: (x) => <State value={x.s} /> }]} empty="Default security group" />
              <Container header={<Header variant="h2">Master credentials</Header>}>
                <Box>{d.MasterUserSecret ? <>Managed in Secrets Manager: <Link href={`#/secrets/${enc(d.MasterUserSecret.SecretArn)}`}>{d.MasterUserSecret.SecretArn.split(':').pop()}</Link> ({d.MasterUserSecret.SecretStatus})</> : 'Self managed password.'}</Box>
              </Container>
            </SpaceBetween>
          )
        },
        {
          id: 'config',
          label: 'Configuration',
          content: <Container><SubTable title="Configuration" items={[['Instance class', d.DBInstanceClass], ['Engine version', d.EngineVersion], ['DB name', d.DBName || '-'], ['Master username', d.MasterUsername], ['Parameter group', (d.DBParameterGroups || []).map((p) => p.DBParameterGroupName).join(', ')], ['Option group', (d.OptionGroupMemberships || []).map((p) => p.OptionGroupName).join(', ') || '-'], ['Deletion protection', d.DeletionProtection ? 'Enabled' : 'Disabled'], ['IAM DB authentication', d.IAMDatabaseAuthenticationEnabled ? 'Enabled' : 'Disabled'], ['Created', fmtDate(d.InstanceCreateTime)]].map(([k, v]) => ({ k, v }))} trackBy="k" columns={[{ id: 'k', header: 'Setting', cell: (x) => x.k }, { id: 'v', header: 'Value', cell: (x) => x.v }]} /></Container>
        },
        {
          id: 'backup',
          label: 'Maintenance & backups',
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Backup</Header>}><Box>Automated backups: {d.BackupRetentionPeriod ? `enabled, ${d.BackupRetentionPeriod} days` : 'disabled'}. Latest restorable time: {fmtDate(d.LatestRestorableTime)}. Backup window: {d.PreferredBackupWindow || '-'}. Maintenance window: {d.PreferredMaintenanceWindow || '-'}.</Box></Container>
              <SubTable title="Snapshots" items={d.snaps} trackBy="DBSnapshotIdentifier" columns={[{ id: 'n', header: 'Snapshot name', cell: (s) => s.DBSnapshotIdentifier }, { id: 't', header: 'Type', cell: (s) => s.SnapshotType }, { id: 's', header: 'Status', cell: (s) => <State value={s.Status} /> }, { id: 'c', header: 'Snapshot creation time', cell: (s) => fmtDate(s.SnapshotCreateTime) }]} empty="No snapshots yet. Use Actions → Take snapshot." />
            </SpaceBetween>
          )
        }
      ]}
    />
  )
}

function ModifyDb({ id }) {
  return (
    <CreateForm
      crumbs={base('Databases', '#/rds').concat({ text: id, href: `#/rds/db/${enc(id)}` }, { text: 'Modify', href: `#/rds/db/${enc(id)}/modify` })}
      title={`Modify DB instance: ${id}`}
      description="Changes apply immediately here. On AWS you can also wait for the next maintenance window."
      help={notes.db}
      sections={[{ title: 'Changes', fields: [
        { id: 'class', label: 'DB instance class', type: 'select', default: 'db.t3.small', options: CLASSES, description: 'Scaling up the class causes a short outage (less with Multi-AZ).' },
        { id: 'multiaz', label: 'Multi-AZ deployment', type: 'toggle', default: true, toggleText: (on) => (on ? 'Create a standby instance' : 'Single-AZ') },
        { id: 'size', label: 'Allocated storage (GiB)', type: 'number', default: 50 },
        { id: 'backup', label: 'Backup retention period (days)', type: 'number', default: 7 },
        { id: 'protect', label: 'Deletion protection', type: 'toggle', default: false, toggleText: (on) => (on ? 'On' : 'Off') }
      ] }]}
      submitText="Modify DB instance"
      successText="Modification applied."
      onSubmit={async (v) => {
        await aws('rds', 'ModifyDBInstance', { DBInstanceIdentifier: id, DBInstanceClass: v.class, MultiAZ: !!v.multiaz, AllocatedStorage: v.size, BackupRetentionPeriod: v.backup, DeletionProtection: !!v.protect, ApplyImmediately: true })
        return `#/rds/db/${enc(id)}`
      }}
      cli={(v) => `aws rds modify-db-instance --db-instance-identifier ${id} --db-instance-class ${v.class} ${v.multiaz ? '--multi-az' : '--no-multi-az'} --allocated-storage ${v.size} --apply-immediately`}
    />
  )
}

// ================================================================ AURORA CLUSTER
function ClusterDetail({ id }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={base('Databases', '#/rds').concat({ text: id, href: `#/rds/cluster/${enc(id)}` })}
      help={notes.db}
      load={async () => (await aws('rds', 'DescribeDBClusters', { DBClusterIdentifier: id })).DBClusters[0]}
      title={(c) => c.DBClusterIdentifier}
      description={(c) => `${c.Engine} ${c.EngineVersion} · Regional cluster`}
      actions={(c, reload) => (
        <Button onClick={async () => {
          try {
            const n = (c.DBClusterMembers || []).length + 1
            await aws('rds', 'CreateDBInstance', { DBInstanceIdentifier: `${c.DBClusterIdentifier}-instance-${n}`, DBClusterIdentifier: c.DBClusterIdentifier, Engine: c.Engine, DBInstanceClass: 'db.r6g.large' })
            notify('success', 'Reader instance added. The reader endpoint load-balances across readers.')
            setTimeout(reload, 1200)
          } catch (e) { notify('error', e.message) }
        }}>Add reader</Button>
      )}
      summary={(c) => [
        { label: 'Status', value: <State value={c.Status} /> },
        { label: 'Writer endpoint', value: c.Endpoint },
        { label: 'Reader endpoint', value: c.ReaderEndpoint },
        { label: 'Port', value: c.Port || '-' },
        { label: 'Engine', value: `${c.Engine} ${c.EngineVersion}` },
        { label: 'Storage', value: 'Aurora storage: grows automatically, 6 copies in 3 AZs' },
        { label: 'Backup retention', value: `${c.BackupRetentionPeriod} days` },
        { label: 'Encryption', value: c.StorageEncrypted ? 'Enabled' : 'Not enabled' },
        { label: 'Credentials', value: c.MasterUserSecret ? 'Managed in Secrets Manager' : 'Self managed' }
      ]}
      remove={(c) => aws('rds', 'DeleteDBCluster', { DBClusterIdentifier: c.DBClusterIdentifier, SkipFinalSnapshot: true })}
      nameOf={(c) => c.DBClusterIdentifier}
      afterDelete="#/rds"
      what="DB cluster"
      deleteWarning="Delete the cluster's instances first (Databases list)."
      tabs={(c) => [
        { id: 'members', label: 'Instances', content: <SubTable title="DB instances in this cluster" items={c.DBClusterMembers} trackBy="DBInstanceIdentifier" columns={[{ id: 'i', header: 'DB identifier', cell: (m) => <Link href={`#/rds/db/${enc(m.DBInstanceIdentifier)}`}>{m.DBInstanceIdentifier}</Link> }, { id: 'r', header: 'Role', cell: (m) => (m.IsClusterWriter ? <Badge color="blue">Writer</Badge> : <Badge>Reader</Badge>) }, { id: 'p', header: 'Failover priority', cell: (m) => `tier-${m.PromotionTier ?? 1}` }]} empty="No instances. Add a writer first." /> },
        { id: 'global', label: 'Global database', content: <NotInEmulator feature="Aurora Global Database" lesson="Adds read-only secondary Regions with storage-based replication under 1 second. For disaster recovery, promote a secondary Region in about a minute (RTO) with seconds of data loss (RPO)." /> }
      ]}
    />
  )
}

// ================================================================ SNAPSHOTS
function Snapshots() {
  return (
    <ResourceTable
      title="Snapshots"
      description="Manual and automated DB snapshots."
      help={notes.snap}
      load={async () => (await aws('rds', 'DescribeDBSnapshots')).DBSnapshots || []}
      trackBy="DBSnapshotIdentifier"
      nameOf={(s) => s.DBSnapshotIdentifier}
      what="snapshot"
      remove={(s) => aws('rds', 'DeleteDBSnapshot', { DBSnapshotIdentifier: s.DBSnapshotIdentifier })}
      actions={(sel) => [
        { id: 'restore', text: 'Restore snapshot', disabled: sel.length !== 1, run: async ([s]) => go(`/rds/snapshots/${enc(s.DBSnapshotIdentifier)}/restore`) },
        { id: 'copy', text: 'Copy snapshot (encrypted)', disabled: sel.length !== 1, done: 'Encrypted copy started.', run: async ([s]) => aws('rds', 'CopyDBSnapshot', { SourceDBSnapshotIdentifier: s.DBSnapshotIdentifier, TargetDBSnapshotIdentifier: `${s.DBSnapshotIdentifier}-encrypted`, KmsKeyId: 'alias/aws/rds' }) }
      ]}
      columns={[
        { id: 'n', header: 'Snapshot name', cell: (s) => s.DBSnapshotIdentifier },
        { id: 'db', header: 'DB instance', cell: (s) => s.DBInstanceIdentifier },
        { id: 'engine', header: 'Engine', cell: (s) => `${s.Engine} ${s.EngineVersion || ''}` },
        { id: 't', header: 'Type', cell: (s) => s.SnapshotType },
        { id: 's', header: 'Status', cell: (s) => <State value={s.Status} /> },
        { id: 'enc', header: 'Encrypted', cell: (s) => (s.Encrypted ? 'Yes' : 'No') },
        { id: 'size', header: 'Storage', cell: (s) => `${s.AllocatedStorage} GiB` },
        { id: 'c', header: 'Snapshot creation time', cell: (s) => fmtDate(s.SnapshotCreateTime) }
      ]}
    />
  )
}

function RestoreSnapshot({ snap }) {
  return (
    <CreateForm
      crumbs={base('Snapshots', '#/rds/snapshots').concat({ text: 'Restore', href: `#/rds/snapshots/${enc(snap)}/restore` })}
      title="Restore snapshot"
      description={`Creates a NEW DB instance from ${snap}. Applications must switch to the new endpoint.`}
      help={notes.snap}
      sections={[{ title: 'Settings', fields: [
        { id: 'id', label: 'DB instance identifier', required: true, placeholder: `${snap}-restored`.slice(0, 60) },
        { id: 'class', label: 'DB instance class', type: 'select', default: 'db.t3.micro', options: CLASSES },
        { id: 'sng', label: 'DB subnet group', type: 'select', loadOptions: async () => ((await aws('rds', 'DescribeDBSubnetGroups')).DBSubnetGroups || []).map((g) => ({ value: g.DBSubnetGroupName, label: g.DBSubnetGroupName })) },
        { id: 'multiaz', label: 'Multi-AZ', type: 'toggle', default: false }
      ] }]}
      submitText="Restore DB instance"
      successText="Restore started."
      onSubmit={async (v) => {
        await aws('rds', 'RestoreDBInstanceFromDBSnapshot', { DBInstanceIdentifier: v.id, DBSnapshotIdentifier: snap, DBInstanceClass: v.class, MultiAZ: !!v.multiaz, ...(v.sng ? { DBSubnetGroupName: v.sng } : {}) })
        return `#/rds/db/${enc(v.id)}`
      }}
      cli={(v) => `aws rds restore-db-instance-from-db-snapshot --db-instance-identifier ${v.id || 'NEW_ID'} --db-snapshot-identifier ${snap}`}
    />
  )
}

// ================================================================ SUBNET + PARAMETER GROUPS
function SubnetGroups() {
  return (
    <ResourceTable
      title="Subnet groups"
      description="Which subnets RDS may place databases in."
      help={notes.sng}
      load={async () => (await aws('rds', 'DescribeDBSubnetGroups')).DBSubnetGroups || []}
      trackBy="DBSubnetGroupName"
      nameOf={(g) => g.DBSubnetGroupName}
      createHref="#/rds/subnet-groups/create"
      createText="Create DB subnet group"
      what="DB subnet group"
      remove={(g) => aws('rds', 'DeleteDBSubnetGroup', { DBSubnetGroupName: g.DBSubnetGroupName })}
      deleteWarning="It must not be used by any database."
      columns={[
        { id: 'n', header: 'Name', cell: (g) => g.DBSubnetGroupName },
        { id: 'd', header: 'Description', cell: (g) => g.DBSubnetGroupDescription },
        { id: 's', header: 'Status', cell: (g) => <State value={g.SubnetGroupStatus} /> },
        { id: 'v', header: 'VPC', cell: (g) => g.VpcId },
        { id: 'z', header: 'Subnets / AZs', cell: (g) => (g.Subnets || []).map((s) => `${s.SubnetIdentifier} (${s.SubnetAvailabilityZone?.Name})`).join(', ') }
      ]}
    />
  )
}

function CreateSubnetGroup() {
  return (
    <CreateForm
      crumbs={base('Subnet groups', '#/rds/subnet-groups').concat({ text: 'Create', href: '#/rds/subnet-groups/create' })}
      title="Create DB subnet group"
      description="Pick private subnets in at least two Availability Zones."
      help={notes.sng}
      sections={[{ title: 'Subnet group details', fields: [
        { id: 'name', label: 'Name', required: true, placeholder: 'app-db-subnets' },
        { id: 'desc', label: 'Description', required: true, default: 'Private subnets for databases' },
        { id: 'vpc', label: 'VPC', type: 'select', required: true, loadOptions: loaders.vpcs },
        { id: 'subnets', label: 'Subnets', type: 'multiselect', required: true, loadOptions: loaders.subnets, filterOptions: (o, v) => o.filter((x) => x.tags?.includes(v.vpc)) }
      ] }]}
      submitText="Create"
      onSubmit={async (v) => {
        await aws('rds', 'CreateDBSubnetGroup', { DBSubnetGroupName: v.name, DBSubnetGroupDescription: v.desc, SubnetIds: v.subnets })
        return '#/rds/subnet-groups'
      }}
      cli={(v) => `aws rds create-db-subnet-group --db-subnet-group-name ${v.name || 'NAME'} --db-subnet-group-description "${v.desc}" --subnet-ids ${(v.subnets || []).join(' ') || 'SUBNET_A SUBNET_B'}`}
    />
  )
}

function ParameterGroups() {
  return (
    <ResourceTable
      title="Parameter groups"
      description="Engine settings (for example max_connections) applied to DB instances."
      help={{ title: 'Exam notes: parameter groups', body: <div><p>Default parameter groups cannot be edited: create your own and attach it. Static parameters need a reboot; dynamic ones apply at once. Force SSL with <b>rds.force_ssl</b> (PostgreSQL) or <b>require_secure_transport</b> (MySQL).</p></div> }}
      load={async () => (await aws('rds', 'DescribeDBParameterGroups')).DBParameterGroups || []}
      trackBy="DBParameterGroupName"
      nameOf={(g) => g.DBParameterGroupName}
      createHref="#/rds/parameter-groups/create"
      createText="Create parameter group"
      what="parameter group"
      remove={(g) => aws('rds', 'DeleteDBParameterGroup', { DBParameterGroupName: g.DBParameterGroupName })}
      columns={[
        { id: 'n', header: 'Name', cell: (g) => g.DBParameterGroupName },
        { id: 'f', header: 'Family', cell: (g) => g.DBParameterGroupFamily },
        { id: 'd', header: 'Description', cell: (g) => g.Description }
      ]}
    />
  )
}

function CreateParameterGroup() {
  return (
    <CreateForm
      crumbs={base('Parameter groups', '#/rds/parameter-groups').concat({ text: 'Create', href: '#/rds/parameter-groups/create' })}
      title="Create parameter group"
      sections={[{ title: 'Parameter group details', fields: [
        { id: 'family', label: 'Parameter group family', type: 'select', default: 'mysql8.4', options: ['mysql8.0', 'mysql8.4', 'postgres16', 'postgres17', 'postgres18', 'mariadb11.4'].map((f) => ({ value: f, label: f })) },
        { id: 'name', label: 'Group name', required: true, placeholder: 'app-mysql84' },
        { id: 'desc', label: 'Description', required: true, default: 'Custom settings' }
      ] }]}
      submitText="Create"
      onSubmit={async (v) => {
        await aws('rds', 'CreateDBParameterGroup', { DBParameterGroupName: v.name, DBParameterGroupFamily: v.family, Description: v.desc })
        return '#/rds/parameter-groups'
      }}
      cli={(v) => `aws rds create-db-parameter-group --db-parameter-group-name ${v.name || 'NAME'} --db-parameter-group-family ${v.family} --description "${v.desc}"`}
    />
  )
}

// ================================================================ registry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
export default {
  id: 'rds',
  section: 'Database',
  group: 'RDS',
  nav: [
    { text: 'Databases', href: '#/rds' },
    { text: 'Snapshots', href: '#/rds/snapshots' },
    { text: 'Subnet groups', href: '#/rds/subnet-groups' },
    { text: 'Parameter groups', href: '#/rds/parameter-groups' }
  ],
  home: { key: 'rds', name: 'RDS', color: '#C925D1', href: '#/rds' },
  routes: [
    r(/^\/rds$/, () => <Databases />, '#/rds', 'table', 'RDS databases'),
    r(/^\/rds\/create$/, () => <CreateDatabase />, '#/rds', 'form', 'Create database'),
    r(/^\/rds\/db\/([^/]+)\/modify$/, (m) => <ModifyDb id={dec(m[1])} />, '#/rds', 'form', 'Modify database'),
    r(/^\/rds\/db\/([^/]+)$/, (m) => <DbDetail id={dec(m[1])} />, '#/rds', 'default', (m) => `RDS ${dec(m[1])}`),
    r(/^\/rds\/cluster\/([^/]+)$/, (m) => <ClusterDetail id={dec(m[1])} />, '#/rds', 'default', (m) => `Aurora ${dec(m[1])}`),
    r(/^\/rds\/snapshots$/, () => <Snapshots />, '#/rds/snapshots', 'table', 'RDS snapshots'),
    r(/^\/rds\/snapshots\/([^/]+)\/restore$/, (m) => <RestoreSnapshot snap={dec(m[1])} />, '#/rds/snapshots', 'form', 'Restore snapshot'),
    r(/^\/rds\/subnet-groups$/, () => <SubnetGroups />, '#/rds/subnet-groups', 'table', 'DB subnet groups'),
    r(/^\/rds\/subnet-groups\/create$/, () => <CreateSubnetGroup />, '#/rds/subnet-groups', 'form', 'Create DB subnet group'),
    r(/^\/rds\/parameter-groups$/, () => <ParameterGroups />, '#/rds/parameter-groups', 'table', 'Parameter groups'),
    r(/^\/rds\/parameter-groups\/create$/, () => <CreateParameterGroup />, '#/rds/parameter-groups', 'form', 'Create parameter group')
  ],
  tasks: [
    { title: 'Run a highly available database', sub: 'With RDS Multi-AZ · 6 mins', href: '#/rds/create', check: async () => ((await aws('rds', 'DescribeDBInstances')).DBInstances || []).some((d) => d.MultiAZ) }
  ]
}
