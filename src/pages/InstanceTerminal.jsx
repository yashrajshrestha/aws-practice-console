// "Connect" tab: pick EC2 Instance Connect or Session Manager, see the real-AWS checks,
// then use a simulated shell. Shell commands are pretend; "aws" commands really run against
// the emulator, but only if this instance's IAM role allows them (checked with the IAM simulator).
import React, { useEffect, useRef, useState } from 'react'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Tiles from '@cloudscape-design/components/tiles'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import Button from '@cloudscape-design/components/button'
import Alert from '@cloudscape-design/components/alert'
import Box from '@cloudscape-design/components/box'
import { aws } from '../api.js'
import { AWS_HELP, parseAws, permissionFor, tokenize } from './awscli.js'

const SPECS = { 't2.micro': [1, 1024], 't3.micro': [2, 1024], 't3.small': [2, 2048], 'm5.large': [2, 8192], 'c5.large': [2, 4096], 'r5.large': [2, 16384] }
const SSM_ACTIONS = ['ssm:UpdateInstanceInformation', 'ssmmessages:CreateControlChannel', 'ec2messages:GetMessages']
const MUTATING = /^(Run|Start|Stop|Reboot|Terminate|Create|Delete|Modify|Associate|Disassociate|Attach|Detach|Put|Authorize|Revoke)/

const HELP = `Commands you can try:
  whoami  hostname  hostname -I  pwd  ls  cat <file>  echo <text> > <file>
  date  uptime  uname -a  nproc  free -m  df -h  sudo dnf install -y httpd
  curl http://169.254.169.254/latest/meta-data/instance-id
  curl http://169.254.169.254/latest/meta-data/iam/security-credentials/
  curl https://example.com   ping -c 2 amazon.com
  aws help   (AWS CLI with this instance's role)
  clear  exit`

function checks(method, inst, net, roleOk, role) {
  const running = { ok: inst.State?.Name === 'running', text: 'Instance is running' }
  if (method === 'ic') {
    return [
      running,
      { ok: net.hasPublicIp, text: net.hasPublicIp ? `Public IPv4 address ${inst.PublicIpAddress}` : 'Has a public IPv4 address (it has none: use Session Manager or an EC2 Instance Connect Endpoint)' },
      { ok: net.publicSubnet, text: 'Subnet routes to an internet gateway' },
      { ok: net.port22, text: net.port22 ? 'Security group allows inbound SSH (port 22)' : 'Security group allows inbound SSH (port 22): no rule found' }
    ]
  }
  return [
    running,
    { ok: !!role, text: role ? `IAM role attached (${role.RoleName})` : 'IAM role attached (none: attach one with AmazonSSMManagedInstanceCore)' },
    { ok: roleOk, text: roleOk === null ? 'Checking role permissions…' : roleOk ? 'Role allows Systems Manager (AmazonSSMManagedInstanceCore)' : 'Role allows Systems Manager: missing ssm/ssmmessages/ec2messages permissions' },
    { ok: net.internet || net.ssmEndpoints, text: net.internet ? 'Route to the SSM service (internet or NAT)' : net.ssmEndpoints ? 'Route to SSM through interface endpoints' : 'Route to the SSM service: no internet, no NAT and no ssm/ssmmessages/ec2messages interface endpoints' }
  ]
}

function Shell({ method, inst, role, net, onExit, onChange }) {
  const ssm = method === 'ssm'
  const user = ssm ? 'ssm-user' : 'ec2-user'
  const host = (inst.PrivateDnsName || `ip-${(inst.PrivateIpAddress || '10.0.0.1').replaceAll('.', '-')}`).split('.')[0]
  const home = ssm ? '/usr/bin' : `/home/${user}`
  const prompt = ssm ? 'sh-5.2$ ' : `[${user}@${host} ~]$ `
  const banner = ssm
    ? [`Starting session with SessionId: practice-${Math.random().toString(36).slice(2, 12)}`]
    : ['', '   Amazon Linux 2023 (practice terminal)', '   https://aws.amazon.com/linux/amazon-linux-2023', '', `Connected to ${inst.InstanceId} with EC2 Instance Connect.`]
  const [lines, setLines] = useState([...banner, 'Type "help" for things to try.', ''])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState([])
  const [pos, setPos] = useState(-1)
  const files = useRef({ 'notes.txt': `This server (${inst.InstanceId}) is a record in the AWS Emulator.\nThe shell is simulated; aws commands are real emulator calls.\n`, 'app.log': 'INFO app started\nINFO listening on :8080\n' })
  const vars = useRef({})
  const box = useRef(null)
  const field = useRef(null)
  const sessionArn = role ? `arn:aws:sts::000000000000:assumed-role/${role.RoleName}/${inst.InstanceId}` : null

  useEffect(() => {
    box.current?.scrollTo(0, box.current.scrollHeight)
  }, [lines])
  useEffect(() => field.current?.focus(), [])

  const print = (...out) => setLines((l) => [...l, ...out.flatMap((o) => String(o).split('\n'))])

  function metadata(path, hasToken) {
    if (inst.MetadataOptions?.HttpTokens === 'required' && !hasToken) return '<?xml version="1.0"?>\n<Error><Code>Unauthorized</Code><Message>IMDSv2 is required: get a token first with\nTOKEN=$(curl -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 21600")</Message></Error>'
    const p = path.replace(/^\/latest\/meta-data\/?/, '')
    const map = {
      '': 'ami-id\nhostname\niam/\ninstance-id\ninstance-type\nlocal-ipv4\nplacement/\npublic-ipv4\nsecurity-groups',
      'ami-id': inst.ImageId,
      hostname: inst.PrivateDnsName || host,
      'instance-id': inst.InstanceId,
      'instance-type': inst.InstanceType,
      'local-ipv4': inst.PrivateIpAddress,
      'public-ipv4': inst.PublicIpAddress,
      'placement/': 'availability-zone\nregion',
      'placement/availability-zone': inst.Placement?.AvailabilityZone,
      'placement/region': 'us-east-1',
      'security-groups': (inst.SecurityGroups || []).map((g) => g.GroupName).join('\n'),
      'iam/': role ? 'info\nsecurity-credentials/' : '',
      'iam/security-credentials/': role?.RoleName,
      [`iam/security-credentials/${role?.RoleName}`]: role
        ? JSON.stringify({ Code: 'Success', Type: 'AWS-HMAC', AccessKeyId: 'ASIAPRACTICEEXAMPLE0', SecretAccessKey: '(hidden in practice)', Token: '(temporary session token)', Expiration: new Date(Date.now() + 6 * 3600e3).toISOString() }, null, 2)
        : undefined
    }
    const v = map[p]
    return v === undefined || v === '' ? '<html><body><h1>404 - Not Found</h1></body></html>' : v
  }

  const reach = (service) => net.internet || (service === 's3' && net.s3Endpoint)
  const timeout = (host2) => `Connect timeout on endpoint URL: "https://${host2}/"\n(No route out: this subnet has no internet gateway route with a public IP, no NAT gateway${host2.startsWith('s3') ? ', and no S3 gateway endpoint' : ''}.)`

  async function runAws(line) {
    if (/^aws(\s+help)?\s*$/.test(line)) return print(AWS_HELP)
    if (/\saws\s+configure|^aws\s+configure/.test(line)) return print('Tip: on EC2, never store access keys with "aws configure". Attach an IAM role; the CLI reads temporary credentials from instance metadata.')
    const parsed = parseAws(line)
    if (parsed.help) return print(AWS_HELP)
    if (!role) return print('Unable to locate credentials. You can configure credentials by running "aws configure".', '(This instance has no IAM role. Attach one instead of saving keys on the server.)')
    for (const call of parsed.calls) {
      const host2 = call.service === 's3' ? 's3.us-east-1.amazonaws.com' : `${call.service}.${call.service === 'iam' ? '' : 'us-east-1.'}amazonaws.com`
      if (!reach(call.service)) return print(timeout(host2))
      if (call.service === 'sts' && call.command === 'GetCallerIdentity') {
        return print(JSON.stringify({ UserId: `AROAPRACTICE:${inst.InstanceId}`, Account: '000000000000', Arn: sessionArn }, null, 4))
      }
      const need = permissionFor(call)
      const sim = await aws('iam', 'SimulatePrincipalPolicy', { PolicySourceArn: role.Arn, ActionNames: [need.action], ...(need.resource !== '*' ? { ResourceArns: [need.resource] } : {}) })
      const decision = sim.EvaluationResults?.[0]?.EvalDecision
      if (decision !== 'allowed') {
        const why = decision === 'explicitDeny' ? 'with an explicit deny in an identity-based policy' : `because no identity-based policy allows the ${need.action} action`
        const code = call.service === 'ec2' ? 'UnauthorizedOperation' : 'AccessDenied'
        const prefix = call.service === 'ec2' ? 'You are not authorized to perform this operation. ' : ''
        return print(`An error occurred (${code}) when calling the ${call.command} operation: ${prefix}User: ${sessionArn} is not authorized to perform: ${need.action}${need.resource !== '*' ? ` on resource: "${need.resource}"` : ''} ${why}`)
      }
      const input = { ...call.input }
      let command = call.command
      if (input.localFile !== undefined) {
        const name = input.localFile.split('/').pop()
        if (files.current[name] === undefined) return print(`The user-provided path ${input.localFile} does not exist.`)
        input.BodyBase64 = btoa(unescape(encodeURIComponent(files.current[name])))
        delete input.localFile
      }
      if (command === 'GetObject') command = 'HeadObject' // the bridge returns JSON, so only check the object exists
      let result
      try {
        result = await aws(call.service, command, input)
      } catch (e) {
        return print(`An error occurred (${e.name}) when calling the ${call.command} operation: ${e.message}`)
      }
      if (call.command === 'GetObject') files.current[call.input.Key.split('/').pop()] = `(downloaded from s3://${call.input.Bucket}/${call.input.Key})\n`
      if (call.service === 'ec2' && MUTATING.test(call.command)) setTimeout(onChange, 300)
      const fmt = (d) => new Date(d).toISOString().replace('T', ' ').slice(0, 19)
      if (parsed.print === 'buckets') print(...(result.Buckets || []).map((b) => `${fmt(b.CreationDate)} ${b.Name}`))
      else if (parsed.print === 'objects') print(...(result.Contents || []).map((o) => `${fmt(o.LastModified)} ${String(o.Size).padStart(10)} ${o.Key}`))
      else if (typeof parsed.print === 'function') print(parsed.print(result))
      else print(JSON.stringify(result, null, 4))
      if (parsed.ignored?.length) print(`(ignored in practice: ${parsed.ignored.join(' ')})`)
    }
  }

  async function runOne(raw) {
    let line = raw.trim().replace(/^sudo\s+(-i\s*)?/, '')
    const tokenCmd = /^(\w+)=\$\((curl .*)\)$/.exec(line)
    if (tokenCmd) {
      vars.current[tokenCmd[1]] = /api\/token/.test(tokenCmd[2]) ? 'AQAEAPracticeToken==' : ''
      return
    }
    line = line.replace(/\$(\w+)/g, (_, v) => vars.current[v] ?? '')
    const [cmd, ...args] = tokenize(line)
    const [cpus, mem] = SPECS[inst.InstanceType] || [2, 4096]
    switch (cmd) {
      case undefined: return
      case 'help': return print(HELP)
      case 'clear': return setLines([])
      case 'exit': case 'logout': return onExit()
      case 'whoami': return print(user)
      case 'id': return print(`uid=1000(${user}) gid=1000(${user}) groups=1000(${user})`)
      case 'pwd': return print(home)
      case 'hostname': return print(args[0] === '-I' ? inst.PrivateIpAddress : inst.PrivateDnsName || host)
      case 'ip': case 'ifconfig': return print(`2: ens5: <BROADCAST,MULTICAST,UP> mtu 9001\n    inet ${inst.PrivateIpAddress}/20 scope global dynamic ens5`, '(The public IP is not on the server itself: the internet gateway translates it.)')
      case 'ls': return print(Object.keys(files.current).join('  '))
      case 'cat':
        if (args[0] === '/etc/os-release') return print('NAME="Amazon Linux"\nVERSION="2023"\nPRETTY_NAME="Amazon Linux 2023"')
        return print(files.current[args[0]] ?? `cat: ${args[0] || ''}: No such file or directory`)
      case 'echo': {
        const i = args.indexOf('>')
        if (i >= 0) {
          files.current[args[i + 1]] = `${args.slice(0, i).join(' ')}\n`
          return
        }
        return print(args.join(' '))
      }
      case 'date': return print(new Date().toUTCString())
      case 'uptime': return print(` ${new Date().toTimeString().slice(0, 8)} up ${Math.max(1, Math.round((Date.now() - new Date(inst.LaunchTime)) / 60000))} min,  1 user,  load average: 0.00, 0.01, 0.00`)
      case 'uname': return print(args.includes('-a') ? `Linux ${host} 6.1.0-practice.amzn2023.x86_64 #1 SMP x86_64 GNU/Linux` : 'Linux')
      case 'nproc': return print(cpus)
      case 'free': return print(`               total        used        free\nMem:          ${String(mem).padStart(6)}         ${Math.round(mem * 0.2)}        ${Math.round(mem * 0.7)}`)
      case 'df': return print('Filesystem      Size  Used Avail Use% Mounted on\n/dev/nvme0n1p1  8.0G  1.6G  6.4G  20% /')
      case 'yum': case 'dnf':
        if (!(net.internet || net.s3Endpoint)) return print('Error: Failed to download metadata for repo \'amazonlinux\': Curl error (28): Timeout was reached for https://al2023-repos-us-east-1-de612dc2.s3.dualstack.us-east-1.amazonaws.com/', '(Amazon Linux repos live in S3: a NAT gateway or an S3 gateway endpoint fixes this.)')
        return print(`Amazon Linux 2023 repository                    35 MB/s |  30 MB     00:00\nDependencies resolved.\nInstalling: ${args.filter((a) => !a.startsWith('-') && a !== 'install').join(' ') || 'nothing'}\nComplete!`)
      case 'curl': {
        const url = args.find((a) => /^https?:\/\//.test(a)) || ''
        if (url.includes('169.254.169.254')) {
          const path = url.replace(/^https?:\/\/169\.254\.169\.254/, '')
          if (path.startsWith('/latest/api/token')) return print('AQAEAPracticeToken==')
          return print(metadata(path, args.includes('-H') && args.some((a) => /X-aws-ec2-metadata-token:\s*\S/.test(a))))
        }
        if (!url) return print('curl: try "curl https://example.com"')
        if (!net.internet) return print(`curl: (28) Failed to connect to ${url.replace(/^https?:\/\//, '').split('/')[0]} port 443 after 130000 ms: Connection timed out`)
        return print('<!doctype html><html><head><title>Example Domain</title></head>...</html>')
      }
      case 'ping': {
        const target = args.filter((a) => !a.startsWith('-') && !/^\d+$/.test(a))[0] || 'amazon.com'
        if (!net.internet) return print(`PING ${target}: 2 packets transmitted, 0 received, 100% packet loss`)
        return print(`PING ${target} 56(84) bytes of data.\n64 bytes from ${target}: icmp_seq=1 ttl=50 time=1.21 ms\n64 bytes from ${target}: icmp_seq=2 ttl=50 time=1.18 ms`)
      }
      case 'aws': return runAws(line)
      case 'ssh': return print('Tip: SSH between servers works by private IP inside the VPC if the security group allows port 22 from the source.')
      default: return print(`${ssm ? 'sh' : '-bash'}: ${cmd}: command not found`)
    }
  }

  async function submit() {
    const line = input
    setInput('')
    print(prompt + line)
    if (line.trim()) setHistory((h) => [line, ...h].slice(0, 50))
    setPos(-1)
    setBusy(true)
    try {
      for (const part of line.split('&&')) await runOne(part)
    } catch (e) {
      print(e.message)
    }
    setBusy(false)
    setTimeout(() => field.current?.focus(), 0)
  }

  function onKey(e) {
    if (e.key === 'Enter' && !busy) submit()
    else if (e.key === 'ArrowUp' && history.length) {
      const p = Math.min(pos + 1, history.length - 1)
      setPos(p)
      setInput(history[p])
      e.preventDefault()
    } else if (e.key === 'ArrowDown') {
      const p = pos - 1
      setPos(Math.max(p, -1))
      setInput(p >= 0 ? history[p] : '')
      e.preventDefault()
    } else if (e.key === 'l' && e.ctrlKey) {
      setLines([])
      e.preventDefault()
    }
  }

  return (
    <div
      ref={box}
      onClick={() => field.current?.focus()}
      style={{ background: '#0f1b2a', color: '#d1d5db', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13, lineHeight: 1.45, padding: 12, borderRadius: 8, height: 420, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
    >
      {lines.map((l, i) => <div key={i}>{l || ' '}</div>)}
      <div style={{ display: 'flex' }}>
        <span style={{ color: '#7ee787' }}>{prompt}</span>
        <input
          ref={field}
          value={input}
          disabled={busy}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKey}
          spellCheck={false}
          autoComplete="off"
          aria-label="Terminal input"
          style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: 'inherit', font: 'inherit', padding: 0 }}
        />
      </div>
    </div>
  )
}

export default function InstanceTerminal({ inst, role, net, onChange }) {
  const [method, setMethod] = useState(inst.PublicIpAddress ? 'ic' : 'ssm')
  const [roleOk, setRoleOk] = useState(role ? null : false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!role) return
    aws('iam', 'SimulatePrincipalPolicy', { PolicySourceArn: role.Arn, ActionNames: SSM_ACTIONS })
      .then((r) => setRoleOk((r.EvaluationResults || []).every((x) => x.EvalDecision === 'allowed')))
      .catch(() => setRoleOk(false))
  }, [role])

  const list = checks(method, inst, net, roleOk, role)
  const failing = list.filter((c) => c.ok === false)
  const running = inst.State?.Name === 'running'

  return (
    <Container header={<Header variant="h2" description="Pick a way in. The checks show whether it would work on real AWS.">Connect to instance</Header>}>
      <SpaceBetween size="l">
        <Tiles
          value={method}
          onChange={({ detail }) => { setMethod(detail.value); setOpen(false) }}
          items={[
            { value: 'ic', label: 'EC2 Instance Connect', description: 'SSH from the browser. Needs a public IP and port 22 open.' },
            { value: 'ssm', label: 'Session Manager', description: 'No open ports or keys. Needs an SSM role and a route to SSM.' }
          ]}
        />
        <SpaceBetween size="xs">
          {list.map((c) => <StatusIndicator key={c.text} type={c.ok === null ? 'loading' : c.ok ? 'success' : 'error'}>{c.text}</StatusIndicator>)}
        </SpaceBetween>
        {failing.length > 0 && running && (
          <Alert type="warning" header="On real AWS this connection would fail">
            Fix the red items to make it work for real. You can still open the practice terminal to explore.
          </Alert>
        )}
        {!running ? (
          <Box color="text-body-secondary">Start the instance to connect.</Box>
        ) : open ? (
          <SpaceBetween size="s">
            <Shell method={method} inst={inst} role={role} net={net} onExit={() => setOpen(false)} onChange={onChange} />
            <Box float="right"><Button onClick={() => setOpen(false)}>Disconnect</Button></Box>
          </SpaceBetween>
        ) : (
          <Button variant="primary" onClick={() => setOpen(true)}>{failing.length ? 'Connect anyway (practice)' : 'Connect'}</Button>
        )}
      </SpaceBetween>
    </Container>
  )
}
