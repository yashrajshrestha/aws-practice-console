// Emulator clients for the EC2 runner. Same safety rules as server/api.js:
// fixed 127.0.0.1 endpoint, keys only from the emulator's folder, and the
// account must be the fake 000000000000 or nothing runs.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import https from 'node:https'
import { NodeHttpHandler } from '@smithy/node-http-handler'
import { EC2Client } from '@aws-sdk/client-ec2'
import { IAMClient } from '@aws-sdk/client-iam'
import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts'
import { CloudWatchClient } from '@aws-sdk/client-cloudwatch'

const PORT = process.env.AWS_EMU_PORT || '9297'
const DIR = path.join(os.homedir(), '.aws', 'emulator', PORT)
const FAKE_ACCOUNT = '000000000000'

let cache = null

export async function emulator() {
  const credFile = path.join(DIR, 'emulator_credentials')
  const mtime = fs.statSync(credFile).mtimeMs
  if (cache && cache.mtime === mtime) return cache.clients
  const text = fs.readFileSync(credFile, 'utf8')
  const get = (k) => (text.match(new RegExp(`^${k}\\s*=\\s*(.+)$`, 'm')) || [])[1]?.trim()
  const base = {
    region: 'us-east-1',
    endpoint: `https://127.0.0.1:${PORT}`,
    credentials: { accessKeyId: get('aws_access_key_id'), secretAccessKey: get('aws_secret_access_key') },
    requestHandler: new NodeHttpHandler({ httpsAgent: new https.Agent({ ca: fs.readFileSync(path.join(DIR, 'ca.pem')) }), connectionTimeout: 4000 })
  }
  const clients = { ec2: new EC2Client(base), iam: new IAMClient(base), sts: new STSClient(base), cloudwatch: new CloudWatchClient(base) }
  const who = await clients.sts.send(new GetCallerIdentityCommand({}))
  if (who.Account !== FAKE_ACCOUNT) throw new Error(`Refusing to run: account ${who.Account} is not the emulator's fake account`)
  cache = { mtime, clients }
  return clients
}
