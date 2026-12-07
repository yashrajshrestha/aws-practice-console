// Calls one AWS action on the local emulator through the bridge.
// Example: aws('ec2', 'DescribeInstances', {})
export async function aws(service, command, input = {}, region) {
  const res = await fetch('/api/call', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-practice-console': '1' },
    body: JSON.stringify({ service, command, input, ...(region ? { region } : {}) })
  })
  const data = await res.json().catch(() => ({ error: { name: 'Error', message: 'Bad response from the bridge' } }))
  if (!res.ok) {
    const err = new Error(data.error?.message || 'Request failed')
    err.name = data.error?.name || 'Error'
    throw err
  }
  return data
}

export async function status() {
  const res = await fetch('/api/status')
  const data = await res.json().catch(() => ({}))
  return res.ok ? { ok: true, ...data } : { ok: false, message: data.error?.message || 'Bridge error' }
}

export async function blog() {
  const res = await fetch('/api/blog')
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error?.message || 'Could not load the AWS blog')
  return data.posts || []
}

export const tagName = (tags) => (tags || []).find((t) => t.Key === 'Name')?.Value || ''
