// EC2 extras: key pairs, AMIs, volumes, snapshots, Elastic IPs, launch templates, placement groups, instance types.
import React, { useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Alert from '@cloudscape-design/components/alert'
import SegmentedControl from '@cloudscape-design/components/segmented-control'
import { go, useNotify } from '../shell.jsx'
import { aws, tagName, fmtDate, State, ResourceTable, DetailPage, CreateForm, SubTable, NotInEmulator, Json, loaders, crumbs } from '../lib/kit.jsx'

const tagSpec = (type, name) => (name ? { TagSpecifications: [{ ResourceType: type, Tags: [{ Key: 'Name', Value: name }] }] } : {})
const base = (text, href) => crumbs(['EC2', '#/ec2'], [text, href])
const idName = (id, tags) => `${id}${tagName(tags) ? ` (${tagName(tags)})` : ''}`

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/x-pem-file' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const notes = {
  keys: {
    title: 'Exam notes: key pairs',
    body: (
      <div>
        <p>A key pair is a public key stored by AWS and a private key that <b>only you</b> keep. AWS shows the private key once, at creation.</p>
        <ul>
          <li>Lost the private key? You cannot download it again. Use EC2 Instance Connect or Session Manager, or replace the key through user data / a new volume.</li>
          <li>ED25519 is the modern choice; RSA works everywhere (and is needed for Windows password decryption).</li>
          <li>Session Manager avoids SSH keys and open port 22 entirely.</li>
        </ul>
      </div>
    )
  },
  ami: {
    title: 'Exam notes: AMIs',
    body: (
      <div>
        <ul>
          <li>An AMI is a template: root volume snapshot + launch permissions + block device mapping.</li>
          <li>AMIs are <b>Regional</b>. To launch in another Region, <b>copy</b> the AMI there (it copies the snapshots).</li>
          <li>Share with other accounts through launch permissions; encrypted AMIs also need the KMS key shared.</li>
          <li>Golden AMI: bake software in for faster boot than user data scripts. EC2 Image Builder automates it.</li>
        </ul>
      </div>
    )
  },
  ebs: {
    title: 'Exam notes: EBS volumes',
    body: (
      <div>
        <ul>
          <li>Network disk in <b>one Availability Zone</b>. To move AZ or Region: snapshot, then create a volume from it.</li>
          <li><b>gp3</b>: default SSD, 3,000 IOPS baseline, IOPS and throughput set separately from size. <b>gp2</b>: IOPS grow with size.</li>
          <li><b>io2 Block Express</b>: highest IOPS and durability, Multi-Attach. <b>st1</b>: throughput HDD (big sequential). <b>sc1</b>: cold HDD, cheapest.</li>
          <li>Only SSD types can be boot volumes.</li>
          <li>Encryption: at rest, in transit to the instance, and in snapshots. Turn on <b>encryption by default</b> per Region.</li>
          <li>Elastic Volumes: grow size or change type while attached.</li>
        </ul>
      </div>
    )
  },
  snap: {
    title: 'Exam notes: snapshots',
    body: (
      <div>
        <ul>
          <li>Point-in-time, <b>incremental</b> backups stored in S3 (you don't see the bucket).</li>
          <li>Encrypt an unencrypted volume: snapshot → <b>copy snapshot with encryption</b> → create volume.</li>
          <li>Copy snapshots to other Regions for disaster recovery. Automate with Data Lifecycle Manager or AWS Backup.</li>
          <li>Recycle Bin protects against accidental deletes; Archive tier is 75% cheaper for rarely needed snapshots.</li>
        </ul>
      </div>
    )
  },
  eip: {
    title: 'Exam notes: Elastic IPs',
    body: (
      <div>
        <ul>
          <li>A static public IPv4 address you own until you release it. Move it between instances for quick failover.</li>
          <li>Every public IPv4 address is billed per hour since 2024, attached or not.</li>
          <li>Default limit: 5 per Region. Prefer DNS names (Route 53, load balancers) over fixed IPs.</li>
        </ul>
      </div>
    )
  },
  lt: {
    title: 'Exam notes: launch templates',
    body: (
      <div>
        <ul>
          <li>Saved launch settings (AMI, type, key, network, IAM role, user data) with <b>versions</b>.</li>
          <li>Required for new Auto Scaling groups (launch configurations are legacy).</li>
          <li>Support mixed instance types and Spot through Auto Scaling.</li>
        </ul>
      </div>
    )
  },
  pg: {
    title: 'Exam notes: placement groups',
    body: (
      <div>
        <ul>
          <li><b>Cluster</b>: same rack, lowest latency and highest throughput (HPC). One AZ, so less resilient.</li>
          <li><b>Spread</b>: each instance on separate hardware. Max 7 per AZ. For a few critical instances.</li>
          <li><b>Partition</b>: groups of racks (up to 7 partitions per AZ). For Hadoop, Cassandra, Kafka.</li>
        </ul>
      </div>
    )
  }
}

// ================================================================ KEY PAIRS
function KeyPairs() {
  return (
    <ResourceTable
      title="Key pairs"
      description="Public keys AWS puts on instances for SSH. You keep the private key."
      help={notes.keys}
      load={async () => (await aws('ec2', 'DescribeKeyPairs')).KeyPairs || []}
      trackBy="KeyName"
      nameOf={(k) => k.KeyName}
      createHref="#/ec2/keys/create"
      createText="Create key pair"
      headerExtra={<Button href="#/ec2/keys/import">Import key pair</Button>}
      remove={(k) => aws('ec2', 'DeleteKeyPair', { KeyName: k.KeyName })}
      deleteWarning="Running instances keep the key on disk, but you can no longer pick it for new launches."
      columns={[
        { id: 'name', header: 'Name', cell: (k) => k.KeyName },
        { id: 'type', header: 'Type', cell: (k) => k.KeyType || 'rsa' },
        { id: 'created', header: 'Created', cell: (k) => fmtDate(k.CreateTime) },
        { id: 'fp', header: 'Fingerprint', cell: (k) => k.KeyFingerprint },
        { id: 'id', header: 'ID', cell: (k) => k.KeyPairId }
      ]}
    />
  )
}

function CreateKeyPair() {
  return (
    <CreateForm
      crumbs={base('Key pairs', '#/ec2/keys').concat({ text: 'Create', href: '#/ec2/keys/create' })}
      title="Create key pair"
      description="The private key file downloads once. AWS does not keep a copy."
      help={notes.keys}
      sections={[{ title: 'Key pair', fields: [
        { id: 'name', label: 'Name', required: true, placeholder: 'my-laptop', constraint: 'Up to 255 ASCII characters.' },
        { id: 'type', label: 'Key pair type', type: 'radio', default: 'ed25519', options: [{ value: 'rsa', label: 'RSA', description: 'Works everywhere, needed for Windows passwords.' }, { value: 'ed25519', label: 'ED25519', description: 'Modern, short, Linux and macOS.' }] },
        { id: 'format', label: 'Private key file format', type: 'radio', default: 'pem', options: [{ value: 'pem', label: '.pem', description: 'For OpenSSH.' }, { value: 'ppk', label: '.ppk', description: 'For PuTTY.' }] }
      ] }]}
      submitText="Create key pair"
      onSubmit={async (v) => {
        const k = await aws('ec2', 'CreateKeyPair', { KeyName: v.name, KeyType: v.type, KeyFormat: v.format })
        if (k.KeyMaterial) download(`${v.name}.${v.format}`, k.KeyMaterial)
        return '#/ec2/keys'
      }}
      cli={(v) => `aws ec2 create-key-pair --key-name ${v.name || 'NAME'} --key-type ${v.type} --key-format ${v.format} --query KeyMaterial --output text > ${v.name || 'NAME'}.${v.format}\nchmod 400 ${v.name || 'NAME'}.${v.format}`}
    />
  )
}

function ImportKeyPair() {
  return (
    <CreateForm
      crumbs={base('Key pairs', '#/ec2/keys').concat({ text: 'Import', href: '#/ec2/keys/import' })}
      title="Import key pair"
      description="Upload only the PUBLIC key (for example ~/.ssh/id_ed25519.pub). Never share the private key."
      help={notes.keys}
      submitText="Import key pair"
      sections={[{ title: 'Key pair', fields: [
        { id: 'name', label: 'Name', required: true, placeholder: 'my-laptop' },
        { id: 'pub', label: 'Public key contents', type: 'code', required: true, rows: 4, placeholder: 'ssh-ed25519 AAAAC3... you@laptop', validate: (v) => (/PRIVATE KEY/.test(v) ? 'This looks like a PRIVATE key. Paste the .pub file instead.' : /^(ssh-(rsa|ed25519)|ecdsa-sha2-)/.test(v.trim()) ? '' : 'Paste an OpenSSH public key (starts with ssh-ed25519 or ssh-rsa).') }
      ] }]}
      onSubmit={async (v) => {
        await aws('ec2', 'ImportKeyPair', { KeyName: v.name, PublicKeyMaterial: { $base64: btoa(v.pub.trim()) } })
        return '#/ec2/keys'
      }}
      cli={(v) => `aws ec2 import-key-pair --key-name ${v.name || 'NAME'} --public-key-material fileb://~/.ssh/id_ed25519.pub`}
    />
  )
}

// ================================================================ AMIs
function Amis() {
  const [owner, setOwner] = useState('amazon')
  return (
    <SpaceBetween size="s">
      <SegmentedControl selectedId={owner} onChange={({ detail }) => setOwner(detail.selectedId)} options={[{ id: 'amazon', text: 'Public images (Amazon)' }, { id: 'self', text: 'Owned by me' }]} />
      <ResourceTable
        key={owner}
        title="AMIs"
        description="Amazon Machine Images: templates for the root disk of new instances."
        help={notes.ami}
        load={async () => (await aws('ec2', 'DescribeImages', { Owners: [owner] })).Images || []}
        trackBy="ImageId"
        nameOf={(i) => i.ImageId}
        remove={owner === 'self' ? (i) => aws('ec2', 'DeregisterImage', { ImageId: i.ImageId }) : undefined}
        what="AMI"
        deleteWarning="Deregistering keeps its snapshots (and their cost). Delete them under Snapshots."
        headerExtra={<Button onClick={() => go('/ec2/amis/create')}>Create image</Button>}
        actions={(sel) => [{ id: 'launch', text: 'Launch instance from AMI', disabled: sel.length !== 1, run: async ([i]) => go(`/ec2/launch?ami=${i.ImageId}`) }]}
        emptyText={owner === 'self' ? 'Images you create from instances appear here.' : undefined}
        columns={[
          { id: 'name', header: 'AMI name', cell: (i) => i.Name },
          { id: 'id', header: 'AMI ID', cell: (i) => i.ImageId },
          { id: 'owner', header: 'Owner', cell: (i) => i.ImageOwnerAlias || i.OwnerId },
          { id: 'platform', header: 'Platform', cell: (i) => i.PlatformDetails || 'Linux/UNIX' },
          { id: 'arch', header: 'Architecture', cell: (i) => i.Architecture },
          { id: 'root', header: 'Root device', cell: (i) => i.RootDeviceType },
          { id: 'state', header: 'Status', cell: (i) => <State value={i.State} /> },
          { id: 'date', header: 'Creation date', cell: (i) => fmtDate(i.CreationDate) }
        ]}
      />
    </SpaceBetween>
  )
}

function CreateImage() {
  return (
    <CreateForm
      crumbs={base('AMIs', '#/ec2/amis').concat({ text: 'Create image', href: '#/ec2/amis/create' })}
      title="Create image"
      description="Snapshot an instance's volumes into a reusable AMI (a golden image)."
      help={notes.ami}
      info={<NotInEmulator feature="Creating an AMI" lesson="CreateImage is not implemented in the emulator, so this form will show its real error. On AWS, 'No reboot' is faster but the file system may not be consistent; the default reboots the instance for a clean image." />}
      sections={[{ title: 'Image settings', fields: [
        { id: 'instance', label: 'Instance', type: 'select', required: true, loadOptions: loaders.instances },
        { id: 'name', label: 'Image name', required: true, placeholder: 'web-golden-2026-12' },
        { id: 'desc', label: 'Image description', placeholder: 'Web server with nginx' },
        { id: 'noreboot', label: 'Reboot instance', type: 'toggle', default: true, toggleText: (on) => (on ? 'Reboot (consistent image)' : 'No reboot') }
      ] }]}
      submitText="Create image"
      onSubmit={async (v) => {
        await aws('ec2', 'CreateImage', { InstanceId: v.instance, Name: v.name, Description: v.desc || undefined, NoReboot: !v.noreboot })
        return '#/ec2/amis'
      }}
      cli={(v) => `aws ec2 create-image --instance-id ${v.instance || 'INSTANCE_ID'} --name "${v.name || 'NAME'}"${v.noreboot ? '' : ' --no-reboot'}`}
    />
  )
}

// ================================================================ VOLUMES
const VOLUME_TYPES = [
  { value: 'gp3', label: 'General Purpose SSD (gp3)', description: 'Default. 3,000 IOPS / 125 MiB/s baseline, set separately.' },
  { value: 'gp2', label: 'General Purpose SSD (gp2)', description: 'Older. IOPS grow with size (3 per GiB).' },
  { value: 'io2', label: 'Provisioned IOPS SSD (io2)', description: 'Databases needing steady high IOPS, 99.999% durability, Multi-Attach.' },
  { value: 'io1', label: 'Provisioned IOPS SSD (io1)', description: 'Older provisioned IOPS.' },
  { value: 'st1', label: 'Throughput Optimized HDD (st1)', description: 'Big sequential reads: logs, data warehouse. Not bootable.' },
  { value: 'sc1', label: 'Cold HDD (sc1)', description: 'Cheapest. Rarely accessed data. Not bootable.' },
  { value: 'standard', label: 'Magnetic (standard)', description: 'Previous generation.' }
]

function Volumes() {
  return (
    <ResourceTable
      title="Volumes"
      description="EBS block storage. Each volume lives in one Availability Zone."
      help={notes.ebs}
      load={async () => (await aws('ec2', 'DescribeVolumes')).Volumes || []}
      trackBy="VolumeId"
      nameOf={(v) => v.VolumeId}
      createHref="#/ec2/volumes/create"
      createText="Create volume"
      remove={(v) => aws('ec2', 'DeleteVolume', { VolumeId: v.VolumeId })}
      deleteWarning={(v) => (v?.State === 'in-use' ? 'This volume is attached. Detach it first.' : 'Data on the volume is lost. Take a snapshot first if you need it.')}
      actions={(sel) => {
        const v = sel[0]
        return [
          { id: 'attach', text: 'Attach volume', disabled: v?.State !== 'available', run: async ([x]) => go(`/ec2/volumes/${x.VolumeId}/attach`) },
          { id: 'detach', text: 'Detach volume', disabled: v?.State !== 'in-use', done: 'Detaching.', run: async ([x]) => aws('ec2', 'DetachVolume', { VolumeId: x.VolumeId }) },
          { id: 'modify', text: 'Modify volume', disabled: !v, run: async ([x]) => go(`/ec2/volumes/${x.VolumeId}/modify`) },
          { id: 'snap', text: 'Create snapshot', disabled: !v, run: async ([x]) => go(`/ec2/snapshots/create?volume=${x.VolumeId}`) }
        ]
      }}
      columns={[
        { id: 'name', header: 'Name', cell: (v) => tagName(v.Tags) || '-' },
        { id: 'id', header: 'Volume ID', cell: (v) => v.VolumeId },
        { id: 'type', header: 'Type', cell: (v) => v.VolumeType },
        { id: 'size', header: 'Size', cell: (v) => `${v.Size} GiB` },
        { id: 'iops', header: 'IOPS', cell: (v) => v.Iops ?? '-' },
        { id: 'tp', header: 'Throughput', cell: (v) => (v.Throughput ? `${v.Throughput} MiB/s` : '-') },
        { id: 'snap', header: 'Snapshot', cell: (v) => v.SnapshotId || '-' },
        { id: 'az', header: 'Availability Zone', cell: (v) => v.AvailabilityZone },
        { id: 'state', header: 'Volume state', cell: (v) => <State value={v.State} /> },
        { id: 'att', header: 'Attached resources', cell: (v) => (v.Attachments || []).map((a) => `${a.InstanceId}:${a.Device}`).join(', ') || '-' },
        { id: 'enc', header: 'Encryption', cell: (v) => (v.Encrypted ? 'Encrypted' : 'Not encrypted') },
        { id: 'created', header: 'Created', cell: (v) => fmtDate(v.CreateTime) }
      ]}
    />
  )
}

function CreateVolume() {
  const params = new URLSearchParams(window.location.hash.split('?')[1] || '')
  return (
    <CreateForm
      crumbs={base('Volumes', '#/ec2/volumes').concat({ text: 'Create', href: '#/ec2/volumes/create' })}
      title="Create volume"
      description="Create the volume in the same Availability Zone as the instance that will use it."
      help={notes.ebs}
      sections={[
        { title: 'Volume settings', fields: [
          { id: 'name', label: 'Name tag', placeholder: 'data-disk' },
          { id: 'type', label: 'Volume type', type: 'select', default: 'gp3', options: VOLUME_TYPES },
          { id: 'size', label: 'Size (GiB)', type: 'number', default: 10, required: true, validate: (n, v) => (n < 1 || n > 65536 ? '1 to 65,536 GiB.' : ['st1', 'sc1'].includes(v.type) && n < 125 ? 'st1/sc1 need at least 125 GiB.' : '') },
          { id: 'iops', label: 'IOPS', type: 'number', default: 3000, showIf: (v) => ['gp3', 'io1', 'io2'].includes(v.type), description: 'gp3: 3,000 to 80,000. io2: up to 256,000 (Block Express).' },
          { id: 'tp', label: 'Throughput (MiB/s)', type: 'number', default: 125, showIf: (v) => v.type === 'gp3', description: '125 to 2,000 for gp3.' },
          { id: 'az', label: 'Availability Zone', type: 'select', required: true, default: 'us-east-1a', loadOptions: loaders.azs },
          { id: 'snapshot', label: 'Snapshot ID', type: 'select', default: params.get('snapshot') || '', description: 'Optional. Restore the volume from a snapshot.', loadOptions: async () => ((await aws('ec2', 'DescribeSnapshots', { OwnerIds: ['self'] })).Snapshots || []).map((s) => ({ value: s.SnapshotId, label: s.SnapshotId, description: `${s.VolumeSize} GiB · ${s.Description || ''}` })) },
          { id: 'enc', label: 'Encryption', type: 'toggle', default: true, toggleText: (on) => (on ? 'Encrypt this volume (aws/ebs key)' : 'Not encrypted') }
        ] }
      ]}
      submitText="Create volume"
      onSubmit={async (v) => {
        const input = { VolumeType: v.type, Size: v.size, AvailabilityZone: v.az, Encrypted: !!v.enc, ...tagSpec('volume', v.name) }
        if (['gp3', 'io1', 'io2'].includes(v.type) && v.iops) input.Iops = v.iops
        if (v.type === 'gp3' && v.tp) input.Throughput = v.tp
        if (v.snapshot) input.SnapshotId = v.snapshot
        await aws('ec2', 'CreateVolume', input)
        return '#/ec2/volumes'
      }}
      cli={(v) => `aws ec2 create-volume --volume-type ${v.type} --size ${v.size} --availability-zone ${v.az}${v.type === 'gp3' ? ` --iops ${v.iops} --throughput ${v.tp}` : ''}${v.enc ? ' --encrypted' : ''}${v.snapshot ? ` --snapshot-id ${v.snapshot}` : ''}`}
    />
  )
}

function AttachVolume({ id }) {
  return (
    <CreateForm
      crumbs={base('Volumes', '#/ec2/volumes').concat({ text: `Attach ${id}`, href: `#/ec2/volumes/${id}/attach` })}
      title="Attach volume"
      description="The instance must be in the same Availability Zone as the volume."
      help={notes.ebs}
      sections={[{ title: 'Basic details', fields: [
        { id: 'instance', label: 'Instance', type: 'select', required: true, loadOptions: async () => {
          const vol = (await aws('ec2', 'DescribeVolumes', { VolumeIds: [id] })).Volumes[0]
          return (await loaders.instances()).map((o) => ({ ...o, disabled: !o.description.includes(vol.AvailabilityZone), description: `${o.description}${o.description.includes(vol.AvailabilityZone) ? '' : ` · different AZ (volume is in ${vol.AvailabilityZone})`}` }))
        } },
        { id: 'device', label: 'Device name', default: '/dev/sdf', required: true, description: 'Linux shows it as /dev/nvme1n1 or /dev/xvdf.' }
      ] }]}
      submitText="Attach volume"
      onSubmit={async (v) => {
        await aws('ec2', 'AttachVolume', { VolumeId: id, InstanceId: v.instance, Device: v.device })
        return '#/ec2/volumes'
      }}
      cli={(v) => `aws ec2 attach-volume --volume-id ${id} --instance-id ${v.instance || 'INSTANCE_ID'} --device ${v.device}`}
    />
  )
}

function ModifyVolume({ id }) {
  return (
    <CreateForm
      crumbs={base('Volumes', '#/ec2/volumes').concat({ text: `Modify ${id}`, href: `#/ec2/volumes/${id}/modify` })}
      title="Modify volume"
      description="Elastic Volumes: grow the size or change the type while the volume stays attached. You cannot shrink a volume."
      help={notes.ebs}
      info={<Alert type="info">After growing, extend the file system inside the instance (for example growpart and xfs_growfs).</Alert>}
      sections={[{ title: 'Volume details', fields: [
        { id: 'type', label: 'Volume type', type: 'select', default: 'gp3', options: VOLUME_TYPES },
        { id: 'size', label: 'Size (GiB)', type: 'number', default: 20, required: true },
        { id: 'iops', label: 'IOPS', type: 'number', default: 3000, showIf: (v) => ['gp3', 'io1', 'io2'].includes(v.type) },
        { id: 'tp', label: 'Throughput (MiB/s)', type: 'number', default: 125, showIf: (v) => v.type === 'gp3' }
      ] }]}
      submitText="Modify"
      onSubmit={async (v) => {
        const cur = (await aws('ec2', 'DescribeVolumes', { VolumeIds: [id] })).Volumes[0]
        if (v.size < cur.Size) throw new Error(`The volume is ${cur.Size} GiB. EBS volumes can only grow; create a smaller volume and copy the data instead.`)
        await aws('ec2', 'ModifyVolume', { VolumeId: id, VolumeType: v.type, Size: v.size, ...(['gp3', 'io1', 'io2'].includes(v.type) ? { Iops: v.iops } : {}), ...(v.type === 'gp3' ? { Throughput: v.tp } : {}) })
        return '#/ec2/volumes'
      }}
      cli={(v) => `aws ec2 modify-volume --volume-id ${id} --volume-type ${v.type} --size ${v.size}`}
    />
  )
}

// ================================================================ SNAPSHOTS
function Snapshots() {
  return (
    <ResourceTable
      title="Snapshots"
      description="Incremental, point-in-time backups of EBS volumes."
      help={notes.snap}
      load={async () => (await aws('ec2', 'DescribeSnapshots', { OwnerIds: ['self'] })).Snapshots || []}
      trackBy="SnapshotId"
      nameOf={(s) => s.SnapshotId}
      createHref="#/ec2/snapshots/create"
      createText="Create snapshot"
      remove={(s) => aws('ec2', 'DeleteSnapshot', { SnapshotId: s.SnapshotId })}
      deleteWarning="AMIs that use this snapshot will stop working."
      actions={(sel) => [
        { id: 'copy', text: 'Copy snapshot (encrypt)', disabled: sel.length !== 1, done: 'Copy started. The copy is encrypted with the aws/ebs key.', run: async ([s]) => aws('ec2', 'CopySnapshot', { SourceSnapshotId: s.SnapshotId, SourceRegion: 'us-east-1', Encrypted: true, Description: `Encrypted copy of ${s.SnapshotId}` }) },
        { id: 'vol', text: 'Create volume from snapshot', disabled: sel.length !== 1, run: async ([s]) => go(`/ec2/volumes/create?snapshot=${s.SnapshotId}`) }
      ]}
      columns={[
        { id: 'name', header: 'Name', cell: (s) => tagName(s.Tags) || '-' },
        { id: 'id', header: 'Snapshot ID', cell: (s) => s.SnapshotId },
        { id: 'size', header: 'Volume size', cell: (s) => `${s.VolumeSize} GiB` },
        { id: 'desc', header: 'Description', cell: (s) => s.Description || '-' },
        { id: 'status', header: 'Snapshot status', cell: (s) => <State value={s.State} /> },
        { id: 'progress', header: 'Progress', cell: (s) => s.Progress || '-' },
        { id: 'enc', header: 'Encryption', cell: (s) => (s.Encrypted ? 'Encrypted' : 'Not encrypted') },
        { id: 'vol', header: 'Source volume', cell: (s) => s.VolumeId || '-' },
        { id: 'started', header: 'Started', cell: (s) => fmtDate(s.StartTime) }
      ]}
    />
  )
}

function CreateSnapshot() {
  const params = new URLSearchParams(window.location.hash.split('?')[1] || '')
  return (
    <CreateForm
      crumbs={base('Snapshots', '#/ec2/snapshots').concat({ text: 'Create', href: '#/ec2/snapshots/create' })}
      title="Create snapshot"
      description="Snapshots are incremental: only blocks changed since the last snapshot are stored."
      help={notes.snap}
      sections={[{ title: 'Details', fields: [
        { id: 'volume', label: 'Volume ID', type: 'select', required: true, default: params.get('volume') || '', loadOptions: async () => ((await aws('ec2', 'DescribeVolumes')).Volumes || []).map((v) => ({ value: v.VolumeId, label: idName(v.VolumeId, v.Tags), description: `${v.Size} GiB ${v.VolumeType} · ${v.State}${v.Encrypted ? ' · encrypted' : ''}` })) },
        { id: 'desc', label: 'Description', placeholder: 'Before upgrade' },
        { id: 'name', label: 'Name tag', placeholder: 'db-before-upgrade' }
      ] }]}
      submitText="Create snapshot"
      onSubmit={async (v) => {
        await aws('ec2', 'CreateSnapshot', { VolumeId: v.volume, Description: v.desc || undefined, ...tagSpec('snapshot', v.name) })
        return '#/ec2/snapshots'
      }}
      cli={(v) => `aws ec2 create-snapshot --volume-id ${v.volume || 'VOLUME_ID'}${v.desc ? ` --description "${v.desc}"` : ''}`}
    />
  )
}

// ================================================================ ELASTIC IPs
function ElasticIps() {
  return (
    <ResourceTable
      title="Elastic IP addresses"
      description="Static public IPv4 addresses you keep until you release them."
      help={notes.eip}
      load={async () => (await aws('ec2', 'DescribeAddresses')).Addresses || []}
      trackBy="AllocationId"
      nameOf={(a) => a.PublicIp}
      what="Elastic IP address"
      createText="Allocate Elastic IP address"
      headerExtra={<AllocateButton />}
      remove={(a) => aws('ec2', 'ReleaseAddress', { AllocationId: a.AllocationId })}
      deleteText="Release"
      deleteWarning={(a) => (a?.AssociationId ? 'It is associated. Disassociate it first.' : 'You may never get this exact IP back.')}
      actions={(sel) => {
        const a = sel[0]
        return [
          { id: 'assoc', text: 'Associate Elastic IP address', disabled: !a || !!a.AssociationId, run: async ([x]) => go(`/ec2/eips/${x.AllocationId}/associate`) },
          { id: 'disassoc', text: 'Disassociate Elastic IP address', disabled: !a?.AssociationId, done: 'Disassociated.', run: async ([x]) => aws('ec2', 'DisassociateAddress', { AssociationId: x.AssociationId }) }
        ]
      }}
      columns={[
        { id: 'name', header: 'Name', cell: (a) => tagName(a.Tags) || '-' },
        { id: 'ip', header: 'Allocated IPv4 address', cell: (a) => a.PublicIp },
        { id: 'type', header: 'Type', cell: () => 'Public IP' },
        { id: 'id', header: 'Allocation ID', cell: (a) => a.AllocationId },
        { id: 'inst', header: 'Associated instance ID', cell: (a) => a.InstanceId || '-' },
        { id: 'pip', header: 'Private IP address', cell: (a) => a.PrivateIpAddress || '-' },
        { id: 'assoc', header: 'Association ID', cell: (a) => a.AssociationId || '-' },
        { id: 'pool', header: 'Network border group', cell: (a) => a.NetworkBorderGroup || 'us-east-1' }
      ]}
    />
  )
}

function AllocateButton() {
  const notify = useNotify()
  return (
    <Button variant="primary" onClick={async () => {
      try {
        const a = await aws('ec2', 'AllocateAddress', { Domain: 'vpc' })
        notify('success', `Allocated ${a.PublicIp}. It is billed per hour until you release it.`)
        go('/ec2/eips?r=' + Date.now())
      } catch (e) { notify('error', e.message) }
    }}>Allocate Elastic IP address</Button>
  )
}

function AssociateEip({ id }) {
  return (
    <CreateForm
      crumbs={base('Elastic IP addresses', '#/ec2/eips').concat({ text: 'Associate', href: `#/ec2/eips/${id}/associate` })}
      title="Associate Elastic IP address"
      description="If the instance already has a public IP, it is replaced by the Elastic IP."
      help={notes.eip}
      sections={[{ title: 'Resource', fields: [
        { id: 'instance', label: 'Instance', type: 'select', required: true, loadOptions: loaders.instances },
        { id: 'reassoc', label: 'Allow reassociation', type: 'toggle', default: false, toggleText: (on) => (on ? 'Move it even if it is attached elsewhere' : 'Fail if already associated') }
      ] }]}
      submitText="Associate"
      onSubmit={async (v) => {
        await aws('ec2', 'AssociateAddress', { AllocationId: id, InstanceId: v.instance, AllowReassociation: !!v.reassoc })
        return '#/ec2/eips'
      }}
      cli={(v) => `aws ec2 associate-address --allocation-id ${id} --instance-id ${v.instance || 'INSTANCE_ID'}`}
    />
  )
}

// ================================================================ LAUNCH TEMPLATES
const TYPES = ['t3.micro', 't3.small', 't3.medium', 'm7i.large', 'c7i.large', 'r7i.large', 'm5.large', 'c5.large', 'r5.large', 't4g.micro', 'm7g.large'].map((t) => ({ value: t, label: t }))

function LaunchTemplates() {
  return (
    <ResourceTable
      title="Launch templates"
      description="Saved, versioned launch settings. Auto Scaling groups use them."
      help={notes.lt}
      load={async () => (await aws('ec2', 'DescribeLaunchTemplates')).LaunchTemplates || []}
      trackBy="LaunchTemplateId"
      nameOf={(t) => t.LaunchTemplateName}
      createHref="#/ec2/templates/create"
      createText="Create launch template"
      remove={(t) => aws('ec2', 'DeleteLaunchTemplate', { LaunchTemplateId: t.LaunchTemplateId })}
      deleteWarning="Deletes every version. Auto Scaling groups using it can no longer launch."
      columns={[
        { id: 'id', header: 'Launch template ID', cell: (t) => <Link href={`#/ec2/templates/${t.LaunchTemplateId}`}>{t.LaunchTemplateId}</Link> },
        { id: 'name', header: 'Launch template name', cell: (t) => t.LaunchTemplateName },
        { id: 'def', header: 'Default version', cell: (t) => t.DefaultVersionNumber },
        { id: 'latest', header: 'Latest version', cell: (t) => t.LatestVersionNumber },
        { id: 'created', header: 'Create time', cell: (t) => fmtDate(t.CreateTime) }
      ]}
    />
  )
}

const ltFields = [
  { id: 'ami', label: 'AMI', type: 'select', required: true, loadOptions: async () => ((await aws('ec2', 'DescribeImages', { Owners: ['amazon'] })).Images || []).map((i) => ({ value: i.ImageId, label: i.Name, description: `${i.ImageId} · ${i.Architecture}` })) },
  { id: 'type', label: 'Instance type', type: 'select', default: 't3.micro', options: TYPES },
  { id: 'key', label: 'Key pair', type: 'select', loadOptions: async () => ((await aws('ec2', 'DescribeKeyPairs')).KeyPairs || []).map((k) => ({ value: k.KeyName, label: k.KeyName })), description: 'Optional. Leave empty to use Session Manager only.' },
  { id: 'sgs', label: 'Security groups', type: 'multiselect', loadOptions: () => loaders.securityGroups() },
  { id: 'profile', label: 'IAM instance profile', type: 'select', loadOptions: async () => ((await aws('iam', 'ListInstanceProfiles')).InstanceProfiles || []).map((p) => ({ value: p.Arn, label: p.InstanceProfileName })) },
  { id: 'imds', label: 'Metadata version', type: 'radio', default: 'required', options: [{ value: 'required', label: 'V2 only (token required)', description: 'Recommended. Blocks SSRF-style credential theft.' }, { value: 'optional', label: 'V1 and V2' }] },
  { id: 'userdata', label: 'User data', type: 'code', rows: 6, placeholder: '#!/bin/bash\ndnf install -y nginx\nsystemctl enable --now nginx', description: 'Runs once as root at first boot.' }
]
const ltData = (v) => {
  const d = { ImageId: v.ami, InstanceType: v.type, MetadataOptions: { HttpTokens: v.imds, HttpEndpoint: 'enabled' } }
  if (v.key) d.KeyName = v.key
  if (v.sgs?.length) d.SecurityGroupIds = v.sgs
  if (v.profile) d.IamInstanceProfile = { Arn: v.profile }
  if (v.userdata) d.UserData = btoa(unescape(encodeURIComponent(v.userdata)))
  return d
}

function CreateLaunchTemplate() {
  return (
    <CreateForm
      crumbs={base('Launch templates', '#/ec2/templates').concat({ text: 'Create', href: '#/ec2/templates/create' })}
      title="Create launch template"
      description="Everything an instance needs at launch, saved as version 1."
      help={notes.lt}
      sections={[
        { title: 'Launch template name and description', fields: [
          { id: 'name', label: 'Launch template name', required: true, placeholder: 'web-template', validate: (v) => (/^[\w().\/-]{3,128}$/.test(v) ? '' : '3-128 letters, numbers and ( ) . / - _') },
          { id: 'desc', label: 'Template version description', placeholder: 'First version' }
        ] },
        { title: 'Launch template contents', fields: ltFields }
      ]}
      submitText="Create launch template"
      onSubmit={async (v) => {
        const t = (await aws('ec2', 'CreateLaunchTemplate', { LaunchTemplateName: v.name, VersionDescription: v.desc || undefined, LaunchTemplateData: ltData(v) })).LaunchTemplate
        return `#/ec2/templates/${t.LaunchTemplateId}`
      }}
      cli={(v) => `aws ec2 create-launch-template --launch-template-name ${v.name || 'NAME'} --launch-template-data '${JSON.stringify(ltData(v))}'`}
    />
  )
}

function NewTemplateVersion({ id }) {
  return (
    <CreateForm
      crumbs={base('Launch templates', '#/ec2/templates').concat({ text: id, href: `#/ec2/templates/${id}` }, { text: 'New version', href: `#/ec2/templates/${id}/version` })}
      title="Modify template (Create new version)"
      description="Templates are immutable: each change becomes a new version. Choose whether it becomes the default."
      help={notes.lt}
      sections={[{ title: 'Version', fields: [{ id: 'desc', label: 'Template version description', placeholder: 'Bigger instance' }, { id: 'default', label: 'Set as default version', type: 'toggle', default: true }] }, { title: 'Launch template contents', fields: ltFields }]}
      submitText="Create template version"
      onSubmit={async (v) => {
        const ver = (await aws('ec2', 'CreateLaunchTemplateVersion', { LaunchTemplateId: id, VersionDescription: v.desc || undefined, LaunchTemplateData: ltData(v) })).LaunchTemplateVersion
        if (v.default) await aws('ec2', 'ModifyLaunchTemplate', { LaunchTemplateId: id, DefaultVersion: String(ver.VersionNumber) }).catch(() => {})
        return `#/ec2/templates/${id}`
      }}
    />
  )
}

function LaunchTemplateDetail({ id }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={base('Launch templates', '#/ec2/templates').concat({ text: id, href: `#/ec2/templates/${id}` })}
      help={notes.lt}
      load={async () => {
        const t = (await aws('ec2', 'DescribeLaunchTemplates', { LaunchTemplateIds: [id] })).LaunchTemplates[0]
        const versions = (await aws('ec2', 'DescribeLaunchTemplateVersions', { LaunchTemplateId: id })).LaunchTemplateVersions || []
        return { ...t, versions: versions.sort((a, b) => b.VersionNumber - a.VersionNumber) }
      }}
      title={(t) => `${t.LaunchTemplateId} (${t.LaunchTemplateName})`}
      summary={(t) => [
        { label: 'Launch template ID', value: t.LaunchTemplateId },
        { label: 'Launch template name', value: t.LaunchTemplateName },
        { label: 'Default version', value: t.DefaultVersionNumber },
        { label: 'Latest version', value: t.LatestVersionNumber },
        { label: 'Created', value: fmtDate(t.CreateTime) },
        { label: 'Owner', value: t.CreatedBy || '000000000000' }
      ]}
      actions={(t) => (
        <>
          <Button href={`#/ec2/templates/${id}/version`}>Modify template (Create new version)</Button>
          <Button variant="primary" onClick={async () => {
            try {
              const r = await aws('ec2', 'RunInstances', { LaunchTemplate: { LaunchTemplateId: id, Version: '$Default' }, MinCount: 1, MaxCount: 1 })
              notify('success', `Launched ${r.Instances[0].InstanceId} from version ${t.DefaultVersionNumber}.`)
              go(`/ec2/${r.Instances[0].InstanceId}`)
            } catch (e) { notify('error', e.message) }
          }}>Launch instance from template</Button>
        </>
      )}
      remove={(t) => aws('ec2', 'DeleteLaunchTemplate', { LaunchTemplateId: t.LaunchTemplateId })}
      nameOf={(t) => t.LaunchTemplateName}
      afterDelete="#/ec2/templates"
      what="launch template"
      tabs={(t) => [
        {
          id: 'versions',
          label: 'Versions',
          content: (
            <SubTable
              title="Versions"
              items={t.versions}
              trackBy="VersionNumber"
              columns={[
                { id: 'v', header: 'Version', cell: (v) => `${v.VersionNumber}${v.DefaultVersion ? ' (Default)' : ''}` },
                { id: 'd', header: 'Description', cell: (v) => v.VersionDescription || '-' },
                { id: 'ami', header: 'AMI', cell: (v) => v.LaunchTemplateData?.ImageId || '-' },
                { id: 'type', header: 'Instance type', cell: (v) => v.LaunchTemplateData?.InstanceType || '-' },
                { id: 'key', header: 'Key pair', cell: (v) => v.LaunchTemplateData?.KeyName || '-' },
                { id: 'imds', header: 'IMDS', cell: (v) => (v.LaunchTemplateData?.MetadataOptions?.HttpTokens === 'required' ? 'V2 only' : 'V1 and V2') },
                { id: 'c', header: 'Created', cell: (v) => fmtDate(v.CreateTime) }
              ]}
            />
          )
        },
        { id: 'json', label: 'Default version details', content: <SubTable title="Launch template data" items={[{ k: 1, d: t.versions.find((v) => v.DefaultVersion)?.LaunchTemplateData }]} trackBy="k" columns={[{ id: 'd', header: 'JSON', cell: (x) => <Json value={x.d} /> }]} /> }
      ]}
    />
  )
}

// ================================================================ PLACEMENT GROUPS
function PlacementGroups() {
  return (
    <ResourceTable
      title="Placement groups"
      description="Control how instances are placed on AWS hardware."
      help={notes.pg}
      load={async () => (await aws('ec2', 'DescribePlacementGroups')).PlacementGroups || []}
      trackBy="GroupName"
      nameOf={(g) => g.GroupName}
      createHref="#/ec2/placement/create"
      createText="Create placement group"
      remove={(g) => aws('ec2', 'DeletePlacementGroup', { GroupName: g.GroupName })}
      columns={[
        { id: 'name', header: 'Group name', cell: (g) => g.GroupName },
        { id: 'id', header: 'Group ID', cell: (g) => g.GroupId },
        { id: 'strategy', header: 'Strategy', cell: (g) => g.Strategy },
        { id: 'parts', header: 'Partitions', cell: (g) => g.PartitionCount || '-' },
        { id: 'spread', header: 'Spread level', cell: (g) => g.SpreadLevel || '-' },
        { id: 'state', header: 'State', cell: (g) => <State value={g.State} /> }
      ]}
    />
  )
}

function CreatePlacementGroup() {
  return (
    <CreateForm
      crumbs={base('Placement groups', '#/ec2/placement').concat({ text: 'Create', href: '#/ec2/placement/create' })}
      title="Create placement group"
      help={notes.pg}
      sections={[{ title: 'Placement group settings', fields: [
        { id: 'name', label: 'Name', required: true, placeholder: 'hpc-cluster' },
        { id: 'strategy', label: 'Placement strategy', type: 'tiles', default: 'cluster', options: [
          { value: 'cluster', label: 'Cluster', description: 'Low latency, one AZ. HPC.' },
          { value: 'spread', label: 'Spread', description: 'Separate hardware. Max 7 per AZ.' },
          { value: 'partition', label: 'Partition', description: 'Groups of racks. Hadoop, Kafka.' }
        ] },
        { id: 'parts', label: 'Number of partitions', type: 'number', default: 3, showIf: (v) => v.strategy === 'partition', validate: (n) => (n < 1 || n > 7 ? '1 to 7 per AZ.' : '') }
      ] }]}
      submitText="Create group"
      onSubmit={async (v) => {
        await aws('ec2', 'CreatePlacementGroup', { GroupName: v.name, Strategy: v.strategy, ...(v.strategy === 'partition' ? { PartitionCount: v.parts } : {}) })
        return '#/ec2/placement'
      }}
      cli={(v) => `aws ec2 create-placement-group --group-name ${v.name || 'NAME'} --strategy ${v.strategy}${v.strategy === 'partition' ? ` --partition-count ${v.parts}` : ''}`}
    />
  )
}

// ================================================================ INSTANCE TYPES
function InstanceTypes() {
  return (
    <ResourceTable
      title="Instance types"
      description="Families: t burstable, m general purpose, c compute, r/x memory, i/d storage, p/g accelerated. 'g' suffix = Graviton (ARM, cheaper)."
      help={{ title: 'Exam notes: instance types', body: <div><p>Name = family + generation + options + size, for example <b>m7g.large</b>: general purpose, 7th generation, Graviton, large.</p><p>Pricing models: On-Demand, Savings Plans / Reserved (1 or 3 years, up to ~72% off), Spot (up to 90% off, can be interrupted), Dedicated Hosts (licensing).</p></div> }}
      load={async () => {
        const all = []
        let token
        for (let page = 0; page < 20; page++) {
          const r = await aws('ec2', 'DescribeInstanceTypes', { MaxResults: 100, ...(token ? { NextToken: token } : {}) })
          all.push(...(r.InstanceTypes || []))
          token = r.NextToken
          if (!token) break
        }
        // Current generation first, then by name, like the console's default view.
        return all.sort((a, b) => Number(!!b.CurrentGeneration) - Number(!!a.CurrentGeneration) || a.InstanceType.localeCompare(b.InstanceType, undefined, { numeric: true }))
      }}
      trackBy="InstanceType"
      selection={null}
      columns={[
        { id: 't', header: 'Instance type', cell: (t) => t.InstanceType },
        { id: 'cpu', header: 'vCPUs', cell: (t) => t.VCpuInfo?.DefaultVCpus },
        { id: 'mem', header: 'Memory (GiB)', cell: (t) => (t.MemoryInfo?.SizeInMiB / 1024).toFixed(1) },
        { id: 'arch', header: 'Architectures', cell: (t) => (t.ProcessorInfo?.SupportedArchitectures || []).join(', ') },
        { id: 'net', header: 'Network performance', cell: (t) => t.NetworkInfo?.NetworkPerformance || '-' },
        { id: 'gen', header: 'Current generation', cell: (t) => (t.CurrentGeneration ? 'Yes' : 'No') },
        { id: 'burst', header: 'Burstable', cell: (t) => (t.BurstablePerformanceSupported ? 'Yes' : 'No') }
      ]}
    />
  )
}

// ================================================================ registry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
export default {
  id: 'ec2-extra',
  section: 'Compute',
  group: 'EC2 resources',
  nav: [
    { text: 'Instance types', href: '#/ec2/types' },
    { text: 'Launch templates', href: '#/ec2/templates' },
    { text: 'AMIs', href: '#/ec2/amis' },
    { text: 'Volumes', href: '#/ec2/volumes' },
    { text: 'Snapshots', href: '#/ec2/snapshots' },
    { text: 'Security groups', href: '#/vpc/sgs' },
    { text: 'Elastic IPs', href: '#/ec2/eips' },
    { text: 'Placement groups', href: '#/ec2/placement' },
    { text: 'Key pairs', href: '#/ec2/keys' }
  ],
  routes: [
    r(/^\/ec2\/keys$/, () => <KeyPairs />, '#/ec2/keys', 'table', 'Key pairs'),
    r(/^\/ec2\/keys\/create$/, () => <CreateKeyPair />, '#/ec2/keys', 'form', 'Create key pair'),
    r(/^\/ec2\/keys\/import$/, () => <ImportKeyPair />, '#/ec2/keys', 'form', 'Import key pair'),
    r(/^\/ec2\/amis$/, () => <Amis />, '#/ec2/amis', 'table', 'AMIs'),
    r(/^\/ec2\/amis\/create$/, () => <CreateImage />, '#/ec2/amis', 'form', 'Create image'),
    r(/^\/ec2\/volumes$/, () => <Volumes />, '#/ec2/volumes', 'table', 'EBS volumes'),
    r(/^\/ec2\/volumes\/create/, () => <CreateVolume />, '#/ec2/volumes', 'form', 'Create volume'),
    r(/^\/ec2\/volumes\/(vol-[\w-]+)\/attach$/, (m) => <AttachVolume id={m[1]} />, '#/ec2/volumes', 'form', 'Attach volume'),
    r(/^\/ec2\/volumes\/(vol-[\w-]+)\/modify$/, (m) => <ModifyVolume id={m[1]} />, '#/ec2/volumes', 'form', 'Modify volume'),
    r(/^\/ec2\/snapshots$/, () => <Snapshots />, '#/ec2/snapshots', 'table', 'EBS snapshots'),
    r(/^\/ec2\/snapshots\/create/, () => <CreateSnapshot />, '#/ec2/snapshots', 'form', 'Create snapshot'),
    r(/^\/ec2\/eips(\?.*)?$/, () => <ElasticIps />, '#/ec2/eips', 'table', 'Elastic IPs'),
    r(/^\/ec2\/eips\/(eipalloc-[\w-]+)\/associate$/, (m) => <AssociateEip id={m[1]} />, '#/ec2/eips', 'form', 'Associate Elastic IP'),
    r(/^\/ec2\/templates$/, () => <LaunchTemplates />, '#/ec2/templates', 'table', 'Launch templates'),
    r(/^\/ec2\/templates\/create$/, () => <CreateLaunchTemplate />, '#/ec2/templates', 'form', 'Create launch template'),
    r(/^\/ec2\/templates\/(lt-[\w-]+)\/version$/, (m) => <NewTemplateVersion id={m[1]} />, '#/ec2/templates', 'form', 'New template version'),
    r(/^\/ec2\/templates\/(lt-[\w-]+)$/, (m) => <LaunchTemplateDetail id={m[1]} />, '#/ec2/templates', 'default', (m) => `Launch template ${m[1]}`),
    r(/^\/ec2\/placement$/, () => <PlacementGroups />, '#/ec2/placement', 'table', 'Placement groups'),
    r(/^\/ec2\/placement\/create$/, () => <CreatePlacementGroup />, '#/ec2/placement', 'form', 'Create placement group'),
    r(/^\/ec2\/types$/, () => <InstanceTypes />, '#/ec2/types', 'table', 'Instance types')
  ],
  tasks: [
    { title: 'Encrypt a volume through a snapshot copy', sub: 'With EBS snapshots · 4 mins', href: '#/ec2/volumes/create', check: async () => ((await aws('ec2', 'DescribeSnapshots', { OwnerIds: ['self'] })).Snapshots || []).some((s) => s.Encrypted) },
    { title: 'Save a launch template', sub: 'With EC2 launch templates · 3 mins', href: '#/ec2/templates/create', check: async () => ((await aws('ec2', 'DescribeLaunchTemplates')).LaunchTemplates || []).length > 0 }
  ]
}
