// Local bridge between the browser and the AWS Emulator.
// The browser cannot call the emulator directly: it uses a private certificate and
// signed requests with keys that change on every start. This reads those keys from
// the emulator's own folder and forwards calls with the AWS SDK.
//
// Safety: the endpoint is fixed to 127.0.0.1, the keys only ever come from the
// emulator's folder, and every key set must report the fake account 000000000000.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import https from 'node:https'
import { NodeHttpHandler } from '@smithy/node-http-handler'
import * as ec2 from '@aws-sdk/client-ec2'
import * as s3 from '@aws-sdk/client-s3'
import * as iam from '@aws-sdk/client-iam'
import * as ssm from '@aws-sdk/client-ssm'
import * as sts from '@aws-sdk/client-sts'
import * as elbv2 from '@aws-sdk/client-elastic-load-balancing-v2'
import * as autoscaling from '@aws-sdk/client-auto-scaling'
import * as rds from '@aws-sdk/client-rds'
import * as dynamodb from '@aws-sdk/client-dynamodb'
import * as lambda from '@aws-sdk/client-lambda'
import * as sqs from '@aws-sdk/client-sqs'
import * as sns from '@aws-sdk/client-sns'
import * as cloudwatch from '@aws-sdk/client-cloudwatch'
import * as logs from '@aws-sdk/client-cloudwatch-logs'
import * as route53 from '@aws-sdk/client-route-53'
import * as cloudfront from '@aws-sdk/client-cloudfront'
import * as kms from '@aws-sdk/client-kms'
import * as secretsmanager from '@aws-sdk/client-secrets-manager'
import * as apigateway from '@aws-sdk/client-api-gateway'
import * as events from '@aws-sdk/client-eventbridge'
import * as sfn from '@aws-sdk/client-sfn'
import * as efs from '@aws-sdk/client-efs'
import * as ecs from '@aws-sdk/client-ecs'
import * as ecr from '@aws-sdk/client-ecr'
import * as kinesis from '@aws-sdk/client-kinesis'
import * as cloudtrail from '@aws-sdk/client-cloudtrail'
import * as organizations from '@aws-sdk/client-organizations'
import * as backup from '@aws-sdk/client-backup'
import * as cloudformation from '@aws-sdk/client-cloudformation'
import * as acm from '@aws-sdk/client-acm'
import * as config from '@aws-sdk/client-config-service'
import * as codebuild from '@aws-sdk/client-codebuild'
import * as codepipeline from '@aws-sdk/client-codepipeline'
import * as wafv2 from '@aws-sdk/client-wafv2'
import * as guardduty from '@aws-sdk/client-guardduty'
import * as dlm from '@aws-sdk/client-dlm'
import * as savingsplans from '@aws-sdk/client-savingsplans'
import * as s3control from '@aws-sdk/client-s3-control'
import * as s3tables from '@aws-sdk/client-s3tables'
import * as s3vectors from '@aws-sdk/client-s3vectors'
import * as accessanalyzer from '@aws-sdk/client-accessanalyzer'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

const PORT = process.env.AWS_EMU_PORT || '9297'
const DIR = path.join(os.homedir(), '.aws', 'emulator', PORT)
const ENDPOINT = `https://127.0.0.1:${PORT}`
const FAKE_ACCOUNT = '000000000000'

const SERVICES = {
  ec2: { mod: ec2, Client: ec2.EC2Client },
  s3: { mod: s3, Client: s3.S3Client, extra: { forcePathStyle: true } },
  iam: { mod: iam, Client: iam.IAMClient },
  ssm: { mod: ssm, Client: ssm.SSMClient },
  sts: { mod: sts, Client: sts.STSClient },
  elbv2: { mod: elbv2, Client: elbv2.ElasticLoadBalancingV2Client },
  autoscaling: { mod: autoscaling, Client: autoscaling.AutoScalingClient },
  rds: { mod: rds, Client: rds.RDSClient },
  dynamodb: { mod: dynamodb, Client: dynamodb.DynamoDBClient },
  lambda: { mod: lambda, Client: lambda.LambdaClient },
  sqs: { mod: sqs, Client: sqs.SQSClient },
  sns: { mod: sns, Client: sns.SNSClient },
  cloudwatch: { mod: cloudwatch, Client: cloudwatch.CloudWatchClient },
  logs: { mod: logs, Client: logs.CloudWatchLogsClient },
  route53: { mod: route53, Client: route53.Route53Client },
  cloudfront: { mod: cloudfront, Client: cloudfront.CloudFrontClient },
  kms: { mod: kms, Client: kms.KMSClient },
  secretsmanager: { mod: secretsmanager, Client: secretsmanager.SecretsManagerClient },
  apigateway: { mod: apigateway, Client: apigateway.APIGatewayClient },
  events: { mod: events, Client: events.EventBridgeClient },
  sfn: { mod: sfn, Client: sfn.SFNClient },
  efs: { mod: efs, Client: efs.EFSClient },
  ecs: { mod: ecs, Client: ecs.ECSClient },
  ecr: { mod: ecr, Client: ecr.ECRClient },
  kinesis: { mod: kinesis, Client: kinesis.KinesisClient },
  cloudtrail: { mod: cloudtrail, Client: cloudtrail.CloudTrailClient },
  organizations: { mod: organizations, Client: organizations.OrganizationsClient },
  backup: { mod: backup, Client: backup.BackupClient },
  cloudformation: { mod: cloudformation, Client: cloudformation.CloudFormationClient },
  acm: { mod: acm, Client: acm.ACMClient },
  config: { mod: config, Client: config.ConfigServiceClient },
  codebuild: { mod: codebuild, Client: codebuild.CodeBuildClient },
  codepipeline: { mod: codepipeline, Client: codepipeline.CodePipelineClient },
  wafv2: { mod: wafv2, Client: wafv2.WAFV2Client },
  guardduty: { mod: guardduty, Client: guardduty.GuardDutyClient },
  dlm: { mod: dlm, Client: dlm.DLMClient },
  savingsplans: { mod: savingsplans, Client: savingsplans.SavingsplansClient },
  // S3 Control normally puts the account ID in the hostname (000000000000.s3-control...). Pin it to
  // the emulator's address instead, still signed as "s3".
  s3control: { mod: s3control, Client: s3control.S3ControlClient, extra: { disableHostPrefix: true, endpointProvider: () => ({ url: new URL(`${ENDPOINT}/`), properties: { authSchemes: [{ name: 'sigv4', signingName: 's3', signingRegion: 'us-east-1', disableDoubleEncoding: true }] } }) } },
  s3tables: { mod: s3tables, Client: s3tables.S3TablesClient },
  s3vectors: { mod: s3vectors, Client: s3vectors.S3VectorsClient },
  accessanalyzer: { mod: accessanalyzer, Client: accessanalyzer.AccessAnalyzerClient }
}

// Binary values travel as { $base64: '...' } in both directions (Lambda zips, KMS blobs, S3 bodies).
function decodeBinary(value) {
  if (Array.isArray(value)) return value.map(decodeBinary)
  if (value && typeof value === 'object') {
    if (typeof value.$base64 === 'string' && Object.keys(value).length === 1) return Buffer.from(value.$base64, 'base64')
    // Dates arrive as ISO strings from the browser; SDK timestamp fields need Date objects.
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, /^(StartTime|EndTime|Timestamp)$/.test(k) && typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v) : decodeBinary(v)]))
  }
  return value
}

async function encodeBinary(value, depth = 0) {
  if (depth > 20 || value === null || typeof value !== 'object') return value
  if (value instanceof Uint8Array) return { $base64: Buffer.from(value).toString('base64') }
  if (typeof value.transformToByteArray === 'function') return { $base64: Buffer.from(await value.transformToByteArray()).toString('base64') }
  if (value instanceof Date) return value
  if (Array.isArray(value)) return Promise.all(value.map((v) => encodeBinary(v, depth + 1)))
  const out = {}
  for (const [k, v] of Object.entries(value)) out[k] = await encodeBinary(v, depth + 1)
  return out
}

let cache = null // { mtime, clients }

function readKeys() {
  const text = fs.readFileSync(path.join(DIR, 'emulator_credentials'), 'utf8')
  const get = (key) => (text.match(new RegExp(`^${key}\\s*=\\s*(.+)$`, 'm')) || [])[1]?.trim()
  const accessKeyId = get('aws_access_key_id')
  const secretAccessKey = get('aws_secret_access_key')
  if (!accessKeyId || !secretAccessKey) throw new Error('Emulator key file is incomplete')
  return { accessKeyId, secretAccessKey }
}

async function getClients() {
  const credFile = path.join(DIR, 'emulator_credentials')
  let mtime
  try {
    mtime = fs.statSync(credFile).mtimeMs
  } catch {
    throw Object.assign(new Error(`No emulator files in ${DIR}. Start the emulator first: ~/aws-emu/start.sh`), { name: 'EmulatorNotFound' })
  }
  if (cache && cache.mtime === mtime) return cache.clients

  const base = {
    region: 'us-east-1',
    endpoint: ENDPOINT,
    credentials: readKeys(),
    requestHandler: new NodeHttpHandler({
      httpsAgent: new https.Agent({ ca: fs.readFileSync(path.join(DIR, 'ca.pem')) }),
      connectionTimeout: 4000
    })
  }
  const clients = {}
  for (const [name, s] of Object.entries(SERVICES)) clients[name] = new s.Client({ ...base, ...s.extra })

  const who = await clients.sts.send(new sts.GetCallerIdentityCommand({}))
  if (who.Account !== FAKE_ACCOUNT) {
    throw Object.assign(new Error(`Refusing to continue: account ${who.Account} is not the emulator's fake account`), { name: 'NotTheEmulator' })
  }
  cache = { mtime, clients, base, regional: {} }
  return clients
}

function friendly(err) {
  const down = err.code === 'ECONNREFUSED' || /ECONNREFUSED|connect ETIMEDOUT|socket hang up/i.test(err.message || '')
  if (down) return { name: 'EmulatorDown', message: 'The emulator is not running. Start it with: ~/aws-emu/start.sh' }
  return { name: err.name || 'Error', message: err.message || String(err) }
}

function send(res, status, body) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(body))
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (c) => {
      data += c
      if (data.length > 8 * 1024 * 1024) reject(new Error('Request too large (8 MB limit)'))
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

// Latest posts from the public AWS News Blog feed (fixed URL, cached 30 minutes).
const BLOG_FEED = 'https://aws.amazon.com/blogs/aws/feed/'
let blogCache = null // { at, posts }

const decode = (s) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .trim()

async function blogPosts() {
  if (blogCache && Date.now() - blogCache.at < 30 * 60 * 1000) return blogCache.posts
  const xml = await (await fetch(BLOG_FEED, { signal: AbortSignal.timeout(8000) })).text()
  const tag = (item, name) => decode((item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)) || [])[1] || '')
  const posts = (xml.match(/<item>[\s\S]*?<\/item>/g) || []).slice(0, 8).map((item) => ({
    title: tag(item, 'title'),
    link: tag(item, 'link'),
    date: tag(item, 'pubDate'),
    summary: tag(item, 'description').slice(0, 220)
  }))
  const safePosts = posts.filter((p) => p.link.startsWith('https://aws.amazon.com/'))
  blogCache = { at: Date.now(), posts: safePosts }
  return safePosts
}

// Mounted at /api by the dev server.
export async function apiHandler(req, res) {
  // Only this machine's own page may use the bridge.
  const host = (req.headers.host || '').split(':')[0]
  if (!['127.0.0.1', 'localhost'].includes(host)) return send(res, 403, { error: { name: 'Forbidden', message: 'Local use only' } })

  if (req.method === 'GET' && req.url.startsWith('/blog')) {
    try {
      return send(res, 200, { posts: await blogPosts() })
    } catch (err) {
      return send(res, 502, { error: { name: 'BlogUnavailable', message: `Could not load the AWS blog feed (${err.message}). Check your internet.` } })
    }
  }

  // Last lines of the emulator's own log (JSON lines), read-only, fixed path.
  if (req.method === 'GET' && req.url.startsWith('/emulator-log')) {
    try {
      const file = path.join(os.homedir(), 'aws-emu', 'emulator.log')
      const size = fs.statSync(file).size
      const len = Math.min(size, 256 * 1024)
      const fd = fs.openSync(file, 'r')
      const buf = Buffer.alloc(len)
      fs.readSync(fd, buf, 0, len, size - len)
      fs.closeSync(fd)
      const lines = buf.toString('utf8').split('\n').filter(Boolean).slice(-400)
      const entries = lines.map((l) => { try { const j = JSON.parse(l); return { time: j.timestamp, level: j.level, op: j.fields?.operation || '', outcome: j.fields?.outcome || '', message: j.fields?.message || '', target: j.target || '', fields: j.fields } } catch { return { time: '', level: 'RAW', message: l } } })
      return send(res, 200, { size, entries })
    } catch (err) {
      return send(res, 500, { error: { name: 'LogUnavailable', message: err.message } })
    }
  }

  // EC2 runner status (runner/ec2-runner.js writes it every 5 s). Read-only, fixed path.
  if (req.method === 'GET' && req.url.startsWith('/ec2-runner')) {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(os.homedir(), 'ec2-runner', 'state.json'), 'utf8'))
      const age = Date.now() - Date.parse(s.updated)
      return send(res, 200, { ...s, online: age < 20000 && !s.error, ageSeconds: Math.round(age / 1000) })
    } catch {
      return send(res, 200, { online: false, instances: {}, error: 'The EC2 runner has not run yet. Start it: ~/aws-practice-console/runner/start.sh' })
    }
  }

  try {
    if (req.method === 'GET' && req.url.startsWith('/status')) {
      await getClients()
      return send(res, 200, { ok: true, account: FAKE_ACCOUNT, endpoint: ENDPOINT })
    }
    if (req.method !== 'POST' || !(req.url.startsWith('/call') || req.url.startsWith('/presign'))) return send(res, 404, { error: { name: 'NotFound', message: 'Unknown route' } })
    // A custom header that plain cross-site forms cannot send.
    if (req.headers['x-practice-console'] !== '1') return send(res, 403, { error: { name: 'Forbidden', message: 'Missing header' } })

    // Presigned S3 GET URL (signed with the emulator's keys, pointing at the emulator).
    if (req.url.startsWith('/presign')) {
      const { bucket, key, expires = 300 } = JSON.parse((await readBody(req)) || '{}')
      if (!bucket || !key) return send(res, 400, { error: { name: 'BadRequest', message: 'bucket and key are required' } })
      const clients = await getClients()
      const url = await getSignedUrl(clients.s3, new s3.GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: Math.min(Math.max(Number(expires) || 300, 1), 604800) })
      return send(res, 200, { url, expires: Number(expires) })
    }

    const { service, command, input: rawInput = {}, region } = JSON.parse((await readBody(req)) || '{}')
    if (region !== undefined && !/^[a-z]{2}(-[a-z]+)+-\d$/.test(region)) return send(res, 400, { error: { name: 'BadRequest', message: 'Bad region name' } })
    const input = decodeBinary(rawInput)
    const svc = SERVICES[service]
    if (!svc) return send(res, 400, { error: { name: 'BadRequest', message: `Unknown service: ${service}` } })
    if (!/^[A-Z][A-Za-z0-9]+$/.test(command || '')) return send(res, 400, { error: { name: 'BadRequest', message: 'Bad command name' } })
    const Command = svc.mod[`${command}Command`]
    if (!Command) return send(res, 400, { error: { name: 'BadRequest', message: `Unknown command: ${service} ${command}` } })

    // File uploads arrive as base64 text.
    if (input.BodyBase64 !== undefined) {
      input.Body = Buffer.from(input.BodyBase64, 'base64')
      delete input.BodyBase64
    }

    const clients = await getClients()
    // Other Regions (EC2 Global View): same local emulator endpoint, only the signing Region changes.
    let client = clients[service]
    if (region && region !== 'us-east-1') {
      const k = `${service}:${region}`
      client = cache.regional[k] ||= new svc.Client({ ...cache.base, ...svc.extra, region })
    }
    const { $metadata, ...result } = await client.send(new Command(input))
    send(res, 200, await encodeBinary(result))
  } catch (err) {
    if (err.name === 'EmulatorNotFound' || err.code === 'ECONNREFUSED') cache = null
    const e = friendly(err)
    send(res, e.name === 'EmulatorDown' || e.name === 'EmulatorNotFound' ? 503 : 400, { error: e })
  }
}
