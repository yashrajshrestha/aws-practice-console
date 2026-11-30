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

const PORT = process.env.AWS_EMU_PORT || '9297'
const DIR = path.join(os.homedir(), '.aws', 'emulator', PORT)
const ENDPOINT = `https://127.0.0.1:${PORT}`
const FAKE_ACCOUNT = '000000000000'

const SERVICES = {
  ec2: { mod: ec2, Client: ec2.EC2Client },
  s3: { mod: s3, Client: s3.S3Client, extra: { forcePathStyle: true } },
  iam: { mod: iam, Client: iam.IAMClient },
  ssm: { mod: ssm, Client: ssm.SSMClient },
  sts: { mod: sts, Client: sts.STSClient }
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
  cache = { mtime, clients }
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

  try {
    if (req.method === 'GET' && req.url.startsWith('/status')) {
      await getClients()
      return send(res, 200, { ok: true, account: FAKE_ACCOUNT, endpoint: ENDPOINT })
    }
    if (req.method !== 'POST' || !req.url.startsWith('/call')) return send(res, 404, { error: { name: 'NotFound', message: 'Unknown route' } })
    // A custom header that plain cross-site forms cannot send.
    if (req.headers['x-practice-console'] !== '1') return send(res, 403, { error: { name: 'Forbidden', message: 'Missing header' } })

    const { service, command, input = {} } = JSON.parse((await readBody(req)) || '{}')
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
    const { $metadata, ...result } = await clients[service].send(new Command(input))
    send(res, 200, result)
  } catch (err) {
    if (err.name === 'EmulatorNotFound' || err.code === 'ECONNREFUSED') cache = null
    const e = friendly(err)
    send(res, e.name === 'EmulatorDown' || e.name === 'EmulatorNotFound' ? 503 : 400, { error: e })
  }
}
