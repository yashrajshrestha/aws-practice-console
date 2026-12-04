// EC2 runner: makes the emulator's EC2 instances real on this laptop.
//
// Every few seconds it reads DescribeInstances from the local emulator and keeps one
// LXD system container per instance in step with it (run, stop, terminate). Inside each
// container it applies the instance's security groups as nftables rules, points
// 169.254.169.254 at a metadata service run here, and cloud-init runs the user data and
// installs the key pair's public key. CPU and network use are sent back to CloudWatch.
//
// Start it with runner/start.sh. It only ever talks to the emulator (account 000000000000).
import { execFile } from 'node:child_process'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import {
  DescribeInstancesCommand, DescribeInstanceAttributeCommand, DescribeKeyPairsCommand,
  DescribeSecurityGroupsCommand, DescribeImagesCommand, DescribeInstanceTypesCommand
} from '@aws-sdk/client-ec2'
import { GetInstanceProfileCommand } from '@aws-sdk/client-iam'
import { AssumeRoleCommand } from '@aws-sdk/client-sts'
import { PutMetricDataCommand } from '@aws-sdk/client-cloudwatch'
import { emulator } from './emu.js'

const LXC = fs.existsSync('/snap/bin/lxc') ? '/snap/bin/lxc' : 'lxc'
const MAX_RUNNING = Number(process.env.RUNNER_MAX || 4) // protect the laptop's memory
const MEM_CAP_MIB = Number(process.env.RUNNER_MEM_MIB || 1024)
const IMAGE = process.env.RUNNER_IMAGE || 'ubuntu:24.04'
const METRIC_NS = 'Runner/EC2' // the emulator, like AWS, refuses custom metrics in AWS/ namespaces
const SCOPE = process.env.RUNNER_SCOPE || 'tagged' // 'tagged': only instances tagged ec2-runner=on; 'all': every instance
const optedIn = (inst) => SCOPE === 'all' || /^(on|true|yes)$/i.test(inst.Tags?.find((t) => t.Key === 'ec2-runner')?.Value || '')
const IMDS_PORT = 8169
const TICK_MS = 5000
const METRIC_MS = 60000
const TAG = 'user.ec2-runner.instance-id'
const STATE_DIR = path.join(os.homedir(), 'ec2-runner')
const STATE_FILE = path.join(STATE_DIR, 'state.json')

fs.mkdirSync(STATE_DIR, { recursive: true })
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)

// ---------- lxc helpers ----------
function lxc(args, input) {
  return new Promise((resolve, reject) => {
    const p = execFile(LXC, args, { maxBuffer: 64 << 20, timeout: 120000 }, (err, out, errOut) =>
      err ? reject(new Error(`lxc ${args[0]} ${args[1] || ''}: ${(errOut || err.message).trim()}`)) : resolve(out))
    if (input != null) p.stdin.end(input)
  })
}
const lxcJson = async (args) => JSON.parse(await lxc(args))

// ---------- shared state ----------
const state = { started: new Date().toISOString(), updated: null, bridge: null, maxRunning: MAX_RUNNING, error: null, instances: {} }
const byIp = new Map() // container IPv4 -> instance (for the metadata service)
const typeCache = new Map()
const amiCache = new Map()
const credCache = new Map()
const tokens = new Map()
const cpuPrev = new Map()

function saveState() {
  state.updated = new Date().toISOString()
  fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(state, null, 2))
  fs.renameSync(STATE_FILE + '.tmp', STATE_FILE)
}

async function bridgeIp() {
  if (!state.bridge) state.bridge = (await lxc(['network', 'get', 'lxdbr0', 'ipv4.address'])).trim().split('/')[0]
  return state.bridge
}

// ---------- emulator reads ----------
async function allInstances(c) {
  const out = []
  let NextToken
  do {
    const r = await c.ec2.send(new DescribeInstancesCommand({ NextToken }))
    for (const res of r.Reservations || []) out.push(...(res.Instances || []))
    NextToken = r.NextToken
  } while (NextToken)
  return out
}

async function instanceType(c, type) {
  if (!typeCache.has(type)) {
    const t = (await c.ec2.send(new DescribeInstanceTypesCommand({ InstanceTypes: [type] })).catch(() => ({}))).InstanceTypes?.[0]
    typeCache.set(type, { vcpus: t?.VCpuInfo?.DefaultVCpus || 1, mem: t?.MemoryInfo?.SizeInMiB || 1024 })
  }
  return typeCache.get(type)
}

async function amiInfo(c, id) {
  if (!amiCache.has(id)) {
    const im = (await c.ec2.send(new DescribeImagesCommand({ ImageIds: [id] })).catch(() => ({}))).Images?.[0]
    amiCache.set(id, im || {})
  }
  return amiCache.get(id)
}

const isAmazonLinux = (ami) => /amzn|amazon linux|al20/i.test(`${ami.Name || ''} ${ami.Description || ''}`)
const isWindows = (ami, inst) => /windows/i.test(`${ami.Platform || ''} ${ami.PlatformDetails || ''} ${inst.Platform || ''}`)
const tagOf = (inst, key) => inst.Tags?.find((t) => t.Key === key)?.Value

async function userData(c, id) {
  const r = await c.ec2.send(new DescribeInstanceAttributeCommand({ InstanceId: id, Attribute: 'userData' })).catch(() => ({}))
  const v = r.UserData?.Value
  return v ? Buffer.from(v, 'base64').toString('utf8') : ''
}

async function publicKey(c, name) {
  if (!name) return ''
  const r = await c.ec2.send(new DescribeKeyPairsCommand({ KeyNames: [name], IncludePublicKey: true })).catch(() => ({}))
  return (r.KeyPairs?.[0]?.PublicKey || '').trim()
}

// ---------- container lifecycle ----------
async function limitsFor(c, inst) {
  const t = await instanceType(c, inst.InstanceType)
  const cpus = Math.max(1, Math.min(t.vcpus, os.cpus().length))
  return { 'limits.cpu': String(cpus), 'limits.memory': `${Math.min(t.mem, MEM_CAP_MIB)}MiB` }
}

async function createContainer(c, inst) {
  const id = inst.InstanceId
  const ami = await amiInfo(c, inst.ImageId)
  const user = isAmazonLinux(ami) ? 'ec2-user' : 'ubuntu'
  const key = await publicKey(c, inst.KeyName)
  const ud = await userData(c, id)
  const host = `ip-${(inst.PrivateIpAddress || '10-0-0-1').replace(/\./g, '-')}`
  const vendor = ['#cloud-config', `hostname: ${host}`, 'ssh_pwauth: false', 'users:', '  - default']
  if (user === 'ec2-user') vendor.push('  - name: ec2-user', '    shell: /bin/bash', "    sudo: 'ALL=(ALL) NOPASSWD:ALL'", ...(key ? ['    ssh_authorized_keys:', `      - ${key}`] : []))
  if (key) vendor.push('ssh_authorized_keys:', `  - ${key}`)
  const config = {
    [TAG]: id,
    'user.ec2-runner.login': user,
    ...(await limitsFor(c, inst)),
    'cloud-init.vendor-data': vendor.join('\n') + '\n',
    ...(ud && /^(#!|#cloud-config)/.test(ud) ? { 'cloud-init.user-data': ud } : {})
  }
  log(`create ${id} (${inst.InstanceType}, ${user}, key=${inst.KeyName || 'none'}, user-data=${ud ? 'yes' : 'no'})`)
  await lxc(['init', IMAGE, id], JSON.stringify({ config }))
  return { user, key: Boolean(key), userData: Boolean(ud) }
}

// ---------- security groups -> nftables inside the container ----------
function protoMatch(p) {
  const proto = String(p.IpProtocol)
  if (proto === '-1' || proto === 'all') return ''
  const name = { 6: 'tcp', 17: 'udp', 1: 'icmp' }[proto] || proto
  if (name === 'tcp' || name === 'udp') {
    const from = p.FromPort ?? 0
    const to = p.ToPort ?? 65535
    if (from <= 0 && to >= 65535) return `meta l4proto ${name}`
    return `${name} dport ${from === to ? from : `${from}-${to}`}`
  }
  return `meta l4proto ${name === 'icmpv6' || name === '58' ? 'ipv6-icmp' : name}`
}

function ruleLines(perms, dir, memberIps) {
  const lines = []
  for (const p of perms || []) {
    const m = protoMatch(p)
    const cidrs = [...(p.IpRanges || []).map((r) => r.CidrIp), ...(p.UserIdGroupPairs || []).flatMap((g) => memberIps.get(g.GroupId) || [])]
    for (const cidr of cidrs) lines.push(`${cidr === '0.0.0.0/0' ? 'meta nfproto ipv4' : `ip ${dir} ${cidr}`} ${m} accept`)
    for (const r of p.Ipv6Ranges || []) lines.push(`${r.CidrIpv6 === '::/0' ? 'meta nfproto ipv6' : `ip6 ${dir} ${r.CidrIpv6}`} ${m} accept`)
  }
  return lines
}

function firewallScript(inst, groups, memberIps, br) {
  const ingress = groups.flatMap((g) => ruleLines(g.IpPermissions, 'saddr', memberIps))
  const egress = groups.flatMap((g) => ruleLines(g.IpPermissionsEgress, 'daddr', memberIps))
  const imdsOn = inst.MetadataOptions?.HttpEndpoint !== 'disabled'
  return [
    'table inet ec2sg', 'delete table inet ec2sg',
    'table inet ec2sg {',
    '  chain in {', '    type filter hook input priority 0; policy drop;',
    '    ct state established,related accept', '    iifname "lo" accept', '    meta l4proto ipv6-icmp accept', '    udp dport 68 accept',
    ...ingress.map((l) => '    ' + l), '  }',
    '  chain out {', '    type filter hook output priority 0; policy drop;',
    '    ct state established,related accept', '    oifname "lo" accept', '    meta l4proto ipv6-icmp accept', '    udp dport 67 accept',
    `    ip daddr ${br} udp dport 53 accept`, `    ip daddr ${br} tcp dport 53 accept`, `    ip daddr ${br} tcp dport ${IMDS_PORT} accept`,
    ...egress.map((l) => '    ' + l), '  }',
    '}',
    'table ip ec2imds', 'delete table ip ec2imds',
    'table ip ec2imds {', '  chain out {', '    type nat hook output priority dstnat;',
    ...(imdsOn ? [`    ip daddr 169.254.169.254 tcp dport 80 dnat to ${br}:${IMDS_PORT}`] : []),
    '  }', '}', ''
  ].join('\n')
}

// ---------- reconcile ----------
async function tick() {
  const c = await emulator()
  const br = await bridgeIp()
  const insts = await allInstances(c)
  const containers = (await lxcJson(['list', '--format', 'json'])).filter((x) => x.config?.[TAG])
  const byId = new Map(containers.map((x) => [x.config[TAG], x]))
  let running = containers.filter((x) => x.status === 'Running').length
  const live = new Set()
  const next = {}

  for (const inst of insts) {
    const id = inst.InstanceId
    const want = inst.State?.Name
    const ct = byId.get(id)
    const rec = { ...(state.instances[id] || {}), emulatorState: want, type: inst.InstanceType, asg: tagOf(inst, 'aws:autoscaling:groupName') || null, error: null }
    next[id] = rec
    try {
      if (want === 'terminated' || want === 'shutting-down') {
        if (ct) { log(`terminate ${id}`); await lxc(['delete', '--force', id]) }
        Object.assign(rec, { status: 'deleted', ip: null, ssh: null })
        continue
      }
      if (!optedIn(inst)) {
        // Removed below as an orphan if it had a container; tag ec2-runner=on to run it.
        Object.assign(rec, { status: 'off', ip: null, ssh: null, note: 'Not run for real. Add tag ec2-runner = on to run it.' })
        continue
      }
      live.add(id)
      const ami = await amiInfo(c, inst.ImageId)
      if (isWindows(ami, inst)) { Object.assign(rec, { status: 'not run', note: 'Windows AMIs are not run (Linux containers only)' }); continue }
      if (want === 'pending' || want === 'running') {
        if (!ct || ct.status !== 'Running') {
          if (running >= MAX_RUNNING) { Object.assign(rec, { status: 'waiting', note: `Runner limit: ${MAX_RUNNING} running at once (RUNNER_MAX)` }); continue }
          if (!ct) Object.assign(rec, await createContainer(c, inst))
          else for (const [k, v] of Object.entries(await limitsFor(c, inst))) await lxc(['config', 'set', id, `${k}=${v}`])
          log(`start ${id}`)
          await lxc(['start', id])
          running++
          Object.assign(rec, { status: 'starting', note: null, fwHash: null })
        } else rec.status = 'running'
      } else if (want === 'stopping' || want === 'stopped') {
        if (ct?.status === 'Running') {
          log(`stop ${id}`)
          await lxc(['stop', id, '--timeout', '20']).catch(() => lxc(['stop', id, '--force']))
          running--
        }
        Object.assign(rec, { status: ct ? 'stopped' : 'not created', ip: null, ssh: null, fwHash: null })
      }
    } catch (e) {
      rec.error = e.message
      log(`error ${id}: ${e.message}`)
    }
  }

  // Containers whose instance is gone from the emulator (e.g. after an emulator restart).
  for (const ct of containers) {
    if (!live.has(ct.config[TAG])) {
      if (ct.status === "Running") running--
      log(`remove ${ct.name} (instance gone or not opted in)`)
      await lxc(['delete', '--force', ct.name]).catch(() => {})
    }
  }

  // Fresh view for IPs and firewall.
  const now = (await lxcJson(['list', '--format', 'json'])).filter((x) => x.config?.[TAG] && x.status === 'Running')
  byIp.clear()
  const ipOf = new Map()
  for (const ct of now) {
    const ip = ct.state?.network?.eth0?.addresses?.find((a) => a.family === 'inet')?.address
    if (ip) { ipOf.set(ct.config[TAG], ip); byIp.set(ip, insts.find((i) => i.InstanceId === ct.config[TAG])) }
  }
  const groups = (await c.ec2.send(new DescribeSecurityGroupsCommand({}))).SecurityGroups || []
  const memberIps = new Map()
  for (const inst of insts) for (const g of inst.SecurityGroups || []) {
    const ip = ipOf.get(inst.InstanceId)
    if (ip) memberIps.set(g.GroupId, [...(memberIps.get(g.GroupId) || []), `${ip}/32`])
  }
  for (const ct of now) {
    const id = ct.config[TAG]
    const inst = insts.find((i) => i.InstanceId === id)
    const rec = next[id]
    if (!inst || !rec) continue
    const ip = ipOf.get(id)
    rec.ip = ip || null
    rec.login = ct.config['user.ec2-runner.login'] || 'ubuntu'
    rec.ssh = ip && rec.key !== false ? `ssh ${rec.login}@${ip}` : null
    if (!ip) continue
    rec.status = 'running'
    const mine = groups.filter((g) => (inst.SecurityGroups || []).some((s) => s.GroupId === g.GroupId))
    const script = firewallScript(inst, mine, memberIps, await bridgeIp())
    const hash = crypto.createHash('sha1').update(script + ct.state?.pid).digest('hex')
    if (rec.fwHash !== hash) {
      try {
        await lxc(['exec', id, '--', 'nft', '-f', '-'], script)
        rec.fwHash = hash
        rec.firewall = `applied: ${mine.map((g) => g.GroupName).join(', ') || 'no security groups'}`
        log(`firewall ${id}: ${rec.firewall}`)
      } catch (e) {
        rec.firewall = `failed: ${e.message.slice(0, 160)}`
      }
    }
  }
  state.instances = next
  state.error = null
}

// ---------- metrics ----------
async function metrics() {
  const c = await emulator()
  const cts = (await lxcJson(['list', '--format', 'json'])).filter((x) => x.config?.[TAG] && x.status === 'Running')
  for (const ct of cts) {
    const id = ct.config[TAG]
    const st = ct.state
    const cpus = Number(ct.config['limits.cpu'] || 1)
    const sample = { t: Date.now(), cpu: st?.cpu?.usage || 0, rx: st?.network?.eth0?.counters?.bytes_received || 0, tx: st?.network?.eth0?.counters?.bytes_sent || 0 }
    const prev = cpuPrev.get(id)
    cpuPrev.set(id, sample)
    if (!prev || sample.cpu < prev.cpu) continue
    const dt = (sample.t - prev.t) / 1000
    const cpuPct = Math.min(100, ((sample.cpu - prev.cpu) / 1e9 / dt / cpus) * 100)
    const rec = state.instances[id]
    const dims = [{ Name: 'InstanceId', Value: id }]
    const group = rec?.asg
    const data = [
      { MetricName: 'CPUUtilization', Unit: 'Percent', Value: Number(cpuPct.toFixed(2)) },
      { MetricName: 'NetworkIn', Unit: 'Bytes', Value: Math.max(0, sample.rx - prev.rx) },
      { MetricName: 'NetworkOut', Unit: 'Bytes', Value: Math.max(0, sample.tx - prev.tx) }
    ]
    const MetricData = data.flatMap((d) => [{ ...d, Dimensions: dims }, ...(group ? [{ ...d, Dimensions: [{ Name: 'AutoScalingGroupName', Value: group }] }] : [])])
    try {
      await c.cloudwatch.send(new PutMetricDataCommand({ Namespace: METRIC_NS, MetricData }))
      if (rec) rec.cpu = `${cpuPct.toFixed(1)}%`
    } catch (e) {
      if (rec) rec.metricsError = e.message
    }
  }
}

// ---------- instance metadata service (IMDSv1 + v2) ----------
async function roleCredentials(c, inst) {
  const arn = inst.IamInstanceProfile?.Arn
  if (!arn) return null
  const hit = credCache.get(arn)
  if (hit && hit.exp - Date.now() > 5 * 60000) return hit
  const profile = (await c.iam.send(new GetInstanceProfileCommand({ InstanceProfileName: arn.split('/').pop() }))).InstanceProfile
  const role = profile?.Roles?.[0]
  if (!role) return null
  const cr = (await c.sts.send(new AssumeRoleCommand({ RoleArn: role.Arn, RoleSessionName: inst.InstanceId }))).Credentials
  const v = {
    role: role.RoleName, profileArn: profile.Arn, profileId: profile.InstanceProfileId, exp: new Date(cr.Expiration).getTime(),
    json: JSON.stringify({ Code: 'Success', LastUpdated: new Date().toISOString(), Type: 'AWS-HMAC', AccessKeyId: cr.AccessKeyId, SecretAccessKey: cr.SecretAccessKey, Token: cr.SessionToken, Expiration: new Date(cr.Expiration).toISOString() }, null, 2)
  }
  credCache.set(arn, v)
  return v
}

async function metadataTree(inst, ip) {
  const c = await emulator()
  const id = inst.InstanceId
  const az = inst.Placement?.AvailabilityZone || 'us-east-1a'
  const host = `ip-${(inst.PrivateIpAddress || ip).replace(/\./g, '-')}.ec2.internal`
  const md = {
    'ami-id': inst.ImageId, 'ami-launch-index': String(inst.AmiLaunchIndex || 0), hostname: host,
    'instance-id': id, 'instance-type': inst.InstanceType, 'instance-life-cycle': inst.InstanceLifecycle === 'spot' ? 'spot' : 'on-demand',
    'local-hostname': host, 'local-ipv4': ip, mac: inst.NetworkInterfaces?.[0]?.MacAddress || '02:00:00:00:00:01',
    placement: { 'availability-zone': az, region: az.slice(0, -1) },
    'security-groups': (inst.SecurityGroups || []).map((g) => g.GroupName).join('\n'),
    'reservation-id': 'r-' + id.slice(2)
  }
  if (inst.PublicIpAddress) md['public-ipv4'] = inst.PublicIpAddress
  if (inst.KeyName) md['public-keys'] = { [`0=${inst.KeyName}`]: '' }
  if (inst.MetadataOptions?.InstanceMetadataTags === 'enabled') md.tags = { instance: Object.fromEntries((inst.Tags || []).map((t) => [t.Key, t.Value])) }
  const cred = await roleCredentials(c, inst).catch(() => null)
  if (cred) md.iam = { info: JSON.stringify({ Code: 'Success', LastUpdated: new Date().toISOString(), InstanceProfileArn: cred.profileArn, InstanceProfileId: cred.profileId }, null, 2), 'security-credentials': { [cred.role]: cred.json } }
  const tree = {
    'meta-data': md,
    dynamic: { 'instance-identity': { document: JSON.stringify({ accountId: '000000000000', architecture: 'x86_64', availabilityZone: az, imageId: inst.ImageId, instanceId: id, instanceType: inst.InstanceType, pendingTime: inst.LaunchTime, privateIp: ip, region: az.slice(0, -1), version: '2017-09-30' }, null, 2) } }
  }
  const ud = await userData(c, id)
  if (ud) tree['user-data'] = ud
  return tree
}

function imdsServer(host) {
  const srv = http.createServer(async (req, res) => {
    const send = (code, body, headers = {}) => { res.writeHead(code, { 'Content-Type': 'text/plain', ...headers }); res.end(body) }
    try {
      const ip = (req.socket.remoteAddress || '').replace('::ffff:', '')
      const inst = byIp.get(ip)
      if (!inst) return send(404, 'Not Found')
      const url = (req.url || '/').split('?')[0]
      if (req.method === 'PUT' && url === '/latest/api/token') {
        const ttl = Number(req.headers['x-aws-ec2-metadata-token-ttl-seconds'])
        if (!(ttl >= 1 && ttl <= 21600)) return send(400, 'Bad Request')
        const token = crypto.randomBytes(32).toString('base64')
        tokens.set(token, { ip, exp: Date.now() + ttl * 1000 })
        return send(200, token, { 'x-aws-ec2-metadata-token-ttl-seconds': String(ttl) })
      }
      if (req.method !== 'GET') return send(405, 'Method Not Allowed')
      const tok = req.headers['x-aws-ec2-metadata-token']
      const t = tok && tokens.get(tok)
      const valid = t && t.ip === ip && t.exp > Date.now()
      if ((tok && !valid) || (inst.MetadataOptions?.HttpTokens === 'required' && !valid)) return send(401, 'Unauthorized')
      if (url === '/' || url === '') return send(200, 'latest')
      const parts = url.replace(/^\/latest\/?/, '').split('/').filter(Boolean)
      if (!url.startsWith('/latest')) return send(404, 'Not Found')
      let node = await metadataTree(inst, ip)
      for (const p of parts) {
        if (node && typeof node === 'object' && p in node) node = node[p]
        else return send(404, 'Not Found')
      }
      if (typeof node === 'string') return send(200, node)
      return send(200, Object.entries(node).map(([k, v]) => (typeof v === 'object' ? `${k}/` : k)).join('\n'))
    } catch (e) {
      send(500, e.message)
    }
  })
  srv.listen(IMDS_PORT, host, () => log(`metadata service on ${host}:${IMDS_PORT} (instances reach it at 169.254.169.254)`))
}

// ---------- main ----------
async function loop() {
  try { await tick() } catch (e) { state.error = e.message; log('tick:', e.message) }
  saveState()
  setTimeout(loop, TICK_MS)
}

async function stopAll(signal) {
  log(`${signal}: stopping runner containers to free memory`)
  const cts = (await lxcJson(['list', '--format', 'json']).catch(() => [])).filter((x) => x.config?.[TAG] && x.status === 'Running')
  await Promise.all(cts.map((ct) => lxc(['stop', ct.name, '--force']).catch(() => {})))
  state.error = 'Runner stopped'
  saveState()
  process.exit(0)
}

process.on('SIGINT', () => stopAll('SIGINT'))
process.on('SIGTERM', () => stopAll('SIGTERM'))

const br = await bridgeIp()
log(`EC2 runner: image ${IMAGE}, max ${MAX_RUNNING} running, memory cap ${MEM_CAP_MIB} MiB each, bridge ${br}`)
imdsServer(br)
loop()
setInterval(() => metrics().catch((e) => log('metrics:', e.message)), METRIC_MS)
