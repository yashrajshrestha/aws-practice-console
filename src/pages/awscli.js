// A small AWS CLI for the practice terminal. It turns "aws ec2 describe-instances --instance-ids i-1"
// into { service: 'ec2', command: 'DescribeInstances', input: { InstanceIds: ['i-1'] } }.

const SERVICES = { ec2: 'ec2', s3api: 's3', iam: 'iam', ssm: 'ssm', sts: 'sts' }
const ALWAYS_LIST = /(Ids|Names|Arns|Keys|Filters)$/
const NUMBER = /^(Count|MinCount|MaxCount|MaxResults|MaxItems|MaxKeys|DurationSeconds|Port|FromPort|ToPort)$/

const pascal = (s) => s.replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase())

// Splits a command line, keeping "quoted strings" together.
export function tokenize(line) {
  const out = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  let m
  while ((m = re.exec(line))) out.push(m[1] ?? m[2] ?? m[3])
  return out
}

function convert(value) {
  if (value === 'true') return true
  if (value === 'false') return false
  if (/^[[{]/.test(value)) {
    try {
      return JSON.parse(value)
    } catch {}
  }
  return value
}

// --instance-ids a b --dry-run  =>  { InstanceIds: [a, b], DryRun: true }
function parseOptions(args) {
  const input = {}
  const ignored = []
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('--')) throw new Error(`Unknown argument: ${args[i]}`)
    const raw = args[i].slice(2)
    const values = []
    while (i + 1 < args.length && !args[i + 1].startsWith('--')) values.push(args[++i])
    if (['query', 'output', 'region', 'profile', 'no-cli-pager'].includes(raw)) {
      ignored.push(`--${raw}`)
      continue
    }
    if (raw.startsWith('no-')) {
      input[pascal(raw.slice(3))] = false
      continue
    }
    const key = pascal(raw)
    if (!values.length) input[key] = true
    else if (values.length > 1 || ALWAYS_LIST.test(key)) input[key] = values.map(convert)
    else input[key] = NUMBER.test(key) ? Number(values[0]) : convert(values[0])
  }
  return { input, ignored }
}

const s3Path = (uri) => {
  const m = /^s3:\/\/([^/]+)\/?(.*)$/.exec(uri || '')
  if (!m) throw new Error(`Expected an s3:// path, got: ${uri || 'nothing'}`)
  return { bucket: m[1], key: m[2] }
}

// Returns a list of calls, plus how to print the result.
export function parseAws(line) {
  const [, svc, op, ...rest] = tokenize(line)
  if (!svc || svc === 'help') return { help: true }

  // High-level "aws s3" commands.
  if (svc === 's3') {
    if (op === 'ls' && !rest[0]) return { calls: [{ service: 's3', command: 'ListBuckets', input: {} }], print: 'buckets' }
    if (op === 'ls') {
      const { bucket, key } = s3Path(rest[0])
      return { calls: [{ service: 's3', command: 'ListObjectsV2', input: { Bucket: bucket, ...(key ? { Prefix: key } : {}) } }], print: 'objects' }
    }
    if (op === 'mb') return { calls: [{ service: 's3', command: 'CreateBucket', input: { Bucket: s3Path(rest[0]).bucket } }], print: () => `make_bucket: ${s3Path(rest[0]).bucket}` }
    if (op === 'rb') return { calls: [{ service: 's3', command: 'DeleteBucket', input: { Bucket: s3Path(rest[0]).bucket } }], print: () => `remove_bucket: ${s3Path(rest[0]).bucket}` }
    if (op === 'rm') {
      const { bucket, key } = s3Path(rest[0])
      return { calls: [{ service: 's3', command: 'DeleteObject', input: { Bucket: bucket, Key: key } }], print: () => `delete: s3://${bucket}/${key}` }
    }
    if (op === 'cp' && rest[1]?.startsWith('s3://')) {
      const { bucket, key } = s3Path(rest[1])
      const name = key && !key.endsWith('/') ? key : `${key}${rest[0].split('/').pop()}`
      return { calls: [{ service: 's3', command: 'PutObject', input: { Bucket: bucket, Key: name, localFile: rest[0] } }], print: () => `upload: ${rest[0]} to s3://${bucket}/${name}` }
    }
    if (op === 'cp' && rest[0]?.startsWith('s3://')) {
      const { bucket, key } = s3Path(rest[0])
      return { calls: [{ service: 's3', command: 'GetObject', input: { Bucket: bucket, Key: key } }], print: () => `download: s3://${bucket}/${key} to ./${key.split('/').pop()}` }
    }
    throw new Error('Supported: aws s3 ls | mb | rb | rm | cp')
  }

  const service = SERVICES[svc]
  if (!service) throw new Error(`This practice terminal supports: aws ${[...Object.keys(SERVICES), 's3'].join(', ')}`)
  if (!op) throw new Error(`Usage: aws ${svc} <command> [--option value ...]`)
  const command = pascal(op)
  const { input, ignored } = parseOptions(rest)

  // The CLI's --count N means MinCount = MaxCount = N.
  if (command === 'RunInstances') {
    const n = input.Count || 1
    delete input.Count
    input.MinCount ??= n
    input.MaxCount ??= n
  }
  return { calls: [{ service, command, input }], print: 'json', ignored }
}

// The IAM action and resource that a call needs.
const S3_ACTION = { ListBuckets: 'ListAllMyBuckets', ListObjectsV2: 'ListBucket', ListObjects: 'ListBucket', HeadBucket: 'ListBucket' }
export function permissionFor({ service, command, input }) {
  if (service === 'sts' && command === 'GetCallerIdentity') return null // never needs permission
  if (service === 's3') {
    const action = `s3:${S3_ACTION[command] || command}`
    const resource = !input.Bucket ? '*' : input.Key ? `arn:aws:s3:::${input.Bucket}/${input.Key}` : `arn:aws:s3:::${input.Bucket}`
    return { action, resource }
  }
  return { action: `${service}:${command}`, resource: '*' }
}

export const AWS_HELP = `Examples (run with this instance's IAM role):
  aws sts get-caller-identity
  aws s3 ls
  aws s3 ls s3://my-bucket
  aws s3 mb s3://my-new-bucket
  aws s3 cp notes.txt s3://my-bucket/
  aws ec2 describe-instances --instance-ids i-123
  aws ec2 run-instances --image-id ami-0000000000000004c --instance-type t3.micro --count 1
  aws ec2 terminate-instances --instance-ids i-123
  aws iam list-roles
Options: --kebab-case names become API fields (--instance-type -> InstanceType).`
