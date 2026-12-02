import { aws } from '../api.js'

// Trust and permission policies can arrive URL-encoded (real IAM does this).
export function parseDoc(doc) {
  if (!doc) return null
  if (typeof doc === 'object') return doc
  try {
    return JSON.parse(doc)
  } catch {
    try {
      return JSON.parse(decodeURIComponent(doc))
    } catch {
      return null
    }
  }
}

// "AWS service: ec2", "AWS account: 000000000000" ... from a trust policy.
export function trustedEntities(doc) {
  const out = []
  for (const s of parseDoc(doc)?.Statement || []) {
    const p = s.Principal || {}
    for (const v of [].concat(p.Service || [])) out.push(`AWS service: ${String(v).replace('.amazonaws.com', '')}`)
    for (const v of [].concat(p.AWS || [])) out.push(`AWS account: ${String(v).match(/\d{12}/)?.[0] || v}`)
    for (const v of [].concat(p.Federated || [])) out.push(`Identity provider: ${v}`)
  }
  return out
}

export const trustFor = (principal) => ({
  Version: '2012-10-17',
  Statement: [{ Effect: 'Allow', Principal: principal, Action: 'sts:AssumeRole' }]
})

// Deletes a role the way the console does: detach, remove inline, clear instance profiles, then delete.
export async function deleteRoleFully(name) {
  const attached = (await aws('iam', 'ListAttachedRolePolicies', { RoleName: name })).AttachedPolicies || []
  for (const p of attached) await aws('iam', 'DetachRolePolicy', { RoleName: name, PolicyArn: p.PolicyArn })
  const inline = (await aws('iam', 'ListRolePolicies', { RoleName: name })).PolicyNames || []
  for (const p of inline) await aws('iam', 'DeleteRolePolicy', { RoleName: name, PolicyName: p })
  const profiles = (await aws('iam', 'ListInstanceProfilesForRole', { RoleName: name })).InstanceProfiles || []
  for (const ip of profiles) {
    await aws('iam', 'RemoveRoleFromInstanceProfile', { InstanceProfileName: ip.InstanceProfileName, RoleName: name })
    if (ip.InstanceProfileName === name) await aws('iam', 'DeleteInstanceProfile', { InstanceProfileName: name }).catch(() => {})
  }
  await aws('iam', 'DeleteRole', { RoleName: name })
}

export const roleNotes = (
  <div>
    <h3>Role vs user</h3>
    <p>A <b>user</b> has long-term keys. A <b>role</b> has no keys: whoever assumes it gets temporary credentials from STS.</p>
    <h3>Two policies on every role</h3>
    <ul>
      <li><b>Trust policy</b>: who may assume the role (for example the EC2 service).</li>
      <li><b>Permission policies</b>: what the role may do once assumed.</li>
    </ul>
    <h3>EC2 and roles</h3>
    <p>EC2 uses a role through an <b>instance profile</b>. The console creates one with the same name for you.</p>
    <h3>Exam patterns</h3>
    <ul>
      <li>App on EC2 needs S3: an <b>IAM role</b>, never access keys on the server.</li>
      <li>Access from another account: a role in that account that <b>trusts</b> your account (cross-account role).</li>
      <li>Least privilege: grant only the actions needed. Anything not allowed is an <b>implicit deny</b>; an explicit Deny always wins.</li>
    </ul>
  </div>
)

// Deletes a customer managed policy: detach everywhere, drop old versions, then delete.
export async function deletePolicyFully(arn) {
  const e = await aws('iam', 'ListEntitiesForPolicy', { PolicyArn: arn })
  for (const r of e.PolicyRoles || []) await aws('iam', 'DetachRolePolicy', { RoleName: r.RoleName, PolicyArn: arn })
  for (const u of e.PolicyUsers || []) await aws('iam', 'DetachUserPolicy', { UserName: u.UserName, PolicyArn: arn })
  for (const g of e.PolicyGroups || []) await aws('iam', 'DetachGroupPolicy', { GroupName: g.GroupName, PolicyArn: arn })
  const versions = (await aws('iam', 'ListPolicyVersions', { PolicyArn: arn })).Versions || []
  for (const v of versions.filter((x) => !x.IsDefaultVersion)) await aws('iam', 'DeletePolicyVersion', { PolicyArn: arn, VersionId: v.VersionId })
  await aws('iam', 'DeletePolicy', { PolicyArn: arn })
}

const doc = (...Statement) => ({ Version: '2012-10-17', Statement })

// Starting points that match common SAA questions.
export const TEMPLATES = [
  {
    id: 'blank',
    label: 'Blank',
    doc: doc({ Effect: 'Allow', Action: [], Resource: '*' })
  },
  {
    id: 's3-one-bucket',
    label: 'Read one S3 bucket only',
    hint: 'ListBucket needs the bucket ARN; GetObject needs bucket/*. Mixing them up is a classic trap.',
    doc: doc(
      { Sid: 'ListTheBucket', Effect: 'Allow', Action: 's3:ListBucket', Resource: 'arn:aws:s3:::reports' },
      { Sid: 'ReadObjects', Effect: 'Allow', Action: 's3:GetObject', Resource: 'arn:aws:s3:::reports/*' }
    ),
    test: { actions: ['s3:ListBucket', 's3:GetObject', 's3:PutObject'], resource: 'arn:aws:s3:::reports/a.txt' }
  },
  {
    id: 'deny-delete',
    label: 'Full S3, but never delete',
    hint: 'An explicit Deny beats any Allow, even s3:*.',
    doc: doc(
      { Sid: 'AllS3', Effect: 'Allow', Action: 's3:*', Resource: '*' },
      { Sid: 'NoDeletes', Effect: 'Deny', Action: ['s3:DeleteObject', 's3:DeleteBucket'], Resource: '*' }
    ),
    test: { actions: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'], resource: 'arn:aws:s3:::any-bucket/file.txt' }
  },
  {
    id: 'region-lock',
    label: 'EC2 only in us-east-1',
    hint: 'Conditions narrow an Allow. Change the test region to eu-west-1 and run it again.',
    doc: doc({
      Effect: 'Allow',
      Action: ['ec2:RunInstances', 'ec2:StartInstances', 'ec2:StopInstances'],
      Resource: '*',
      Condition: { StringEquals: { 'aws:RequestedRegion': 'us-east-1' } }
    }),
    test: { actions: ['ec2:RunInstances', 'ec2:StopInstances'], resource: '*', key: 'aws:RequestedRegion', value: 'eu-west-1' }
  },
  {
    id: 'mfa',
    label: 'Stop instances only with MFA',
    hint: 'aws:MultiFactorAuthPresent is true only when the user signed in with MFA.',
    doc: doc({
      Effect: 'Allow',
      Action: ['ec2:StopInstances', 'ec2:TerminateInstances'],
      Resource: '*',
      Condition: { Bool: { 'aws:MultiFactorAuthPresent': 'true' } }
    }),
    test: { actions: ['ec2:StopInstances', 'ec2:TerminateInstances'], resource: '*', key: 'aws:MultiFactorAuthPresent', value: 'false', type: 'boolean' }
  },
  {
    id: 'ip',
    label: 'Only from the office IP range',
    hint: 'aws:SourceIp limits where requests may come from.',
    doc: doc({
      Effect: 'Allow',
      Action: 's3:*',
      Resource: '*',
      Condition: { IpAddress: { 'aws:SourceIp': '203.0.113.0/24' } }
    }),
    test: { actions: ['s3:GetObject'], resource: 'arn:aws:s3:::reports/a.txt', key: 'aws:SourceIp', value: '198.51.100.7', type: 'ip' }
  },
  {
    id: 'dynamodb-table',
    label: 'One DynamoDB table, no deletes',
    hint: 'Scope to a table ARN and leave out the actions you do not want.',
    doc: doc({
      Effect: 'Allow',
      Action: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:Query'],
      Resource: 'arn:aws:dynamodb:us-east-1:000000000000:table/Orders'
    }),
    test: { actions: ['dynamodb:GetItem', 'dynamodb:DeleteItem'], resource: 'arn:aws:dynamodb:us-east-1:000000000000:table/Orders' }
  }
]

export const policyNotes = (
  <div>
    <h3>How AWS decides</h3>
    <ol>
      <li>Everything starts <b>denied</b> (implicit deny).</li>
      <li>An <b>Allow</b> that matches the action, resource and conditions opens it.</li>
      <li>An explicit <b>Deny</b> anywhere wins over every Allow.</li>
    </ol>
    <h3>Parts of a statement</h3>
    <ul>
      <li><b>Effect</b>: Allow or Deny.</li>
      <li><b>Action</b>: service:Operation, wildcards allowed (s3:Get*).</li>
      <li><b>Resource</b>: an ARN. Buckets and objects are different ARNs.</li>
      <li><b>Condition</b>: extra checks, such as region, source IP, MFA or tags.</li>
    </ul>
    <h3>Policy types</h3>
    <ul>
      <li><b>Identity-based</b>: attached to a user, group or role.</li>
      <li><b>Resource-based</b>: attached to a resource, such as an S3 bucket policy. It has a Principal.</li>
      <li><b>SCP</b> (Organizations): a ceiling for whole accounts. It never grants anything by itself.</li>
      <li><b>Permissions boundary</b>: a ceiling for one user or role.</li>
    </ul>
    <h3>Managed vs inline</h3>
    <p>Prefer <b>customer managed</b> policies: reusable and versioned (up to 5 versions). Inline policies live and die with one identity.</p>
  </div>
)
