// IAM (complete): users (permissions, groups, boundary, console access, MFA with TOTP, access keys),
// user groups, account settings (password policy), IAM dashboard summary and credential report.
import React, { useEffect, useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Input from '@cloudscape-design/components/input'
import Select from '@cloudscape-design/components/select'
import Multiselect from '@cloudscape-design/components/multiselect'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import FormField from '@cloudscape-design/components/form-field'
import Alert from '@cloudscape-design/components/alert'
import Badge from '@cloudscape-design/components/badge'
import Checkbox from '@cloudscape-design/components/checkbox'
import { go, useNotify } from '../shell.jsx'
import { aws, fmtDate, State, ResourceTable, DetailPage, CreateForm, SubTable, Json, crumbs } from '../lib/kit.jsx'

const enc = encodeURIComponent
const dec = decodeURIComponent
const errText = (e) => `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`
const base = (text, href) => crumbs(['IAM', '#/iam/dashboard'], [text, href])

const notes = {
  title: 'Exam notes: IAM users and groups',
  body: (
    <div>
      <ul>
        <li>Prefer <b>IAM Identity Center</b> (SSO) and <b>roles</b> for people and apps. IAM users with long-term keys are the last resort.</li>
        <li><b>Groups</b> hold users (not other groups) and attach policies to many users at once.</li>
        <li><b>Root</b>: lock it away with MFA (required since 2025 on all accounts), no access keys, use it only for root-only tasks. Organizations can centrally manage root access.</li>
        <li><b>MFA</b>: virtual (authenticator app), passkeys/security keys (FIDO2), hardware TOTP. Force MFA with a policy condition aws:MultiFactorAuthPresent.</li>
        <li>Access keys: max 2 per user so you can rotate (create new → switch → deactivate old → delete). Never put keys on EC2: use a role.</li>
        <li><b>Permissions boundary</b>: the most a user/role can ever do, even if its policies allow more. Great for delegated admins.</li>
        <li>Audit: <b>credential report</b> (all users' passwords, keys, MFA) and <b>Access Advisor</b> (services last used) for least privilege.</li>
      </ul>
    </div>
  )
}

// RFC 6238 TOTP from a Base32 seed, computed in the browser (practice only: real codes come from an authenticator app).
async function totp(seed, offset = 0) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const clean = seed.replace(/=+$/, '').toUpperCase()
  let bits = ''
  for (const c of clean) bits += alphabet.indexOf(c).toString(2).padStart(5, '0')
  const bytes = new Uint8Array(Math.floor(bits.length / 8)).map((_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2))
  const counter = Math.floor(Date.now() / 30000) + offset
  const msg = new ArrayBuffer(8)
  new DataView(msg).setUint32(4, counter)
  const key = await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg))
  const o = h[19] & 15
  const code = (((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1000000
  return String(code).padStart(6, '0')
}

const managedPolicies = async () => ((await aws('iam', 'ListPolicies', { Scope: 'All', MaxItems: 1000 })).Policies || []).sort((a, b) => a.PolicyName.localeCompare(b.PolicyName)).map((p) => ({ value: p.Arn, label: p.PolicyName, description: p.Arn.includes(':aws:policy') ? 'AWS managed' : 'Customer managed' }))

// ================================================================ DASHBOARD
function Dashboard() {
  const notify = useNotify()
  const [sum, setSum] = useState(null)
  const [report, setReport] = useState(null)
  useEffect(() => { aws('iam', 'GetAccountSummary').then((r) => setSum(r.SummaryMap || {})).catch((e) => notify('error', errText(e))) }, [])
  async function loadReport() {
    try {
      await aws('iam', 'GenerateCredentialReport')
      await new Promise((r) => setTimeout(r, 1200))
      const r = await aws('iam', 'GetCredentialReport')
      const text = r.Content?.$base64 ? atob(r.Content.$base64) : ''
      const [head, ...rows] = text.trim().split('\n').map((l) => l.split(','))
      setReport({ head, rows })
    } catch (e) { notify('error', errText(e)) }
  }
  const tile = (label, v, href) => <div><Box variant="awsui-key-label">{label}</Box><Link href={href} fontSize="display-l">{v ?? '…'}</Link></div>
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Identity and Access Management for account 000000000000.">IAM dashboard</Header>
      <Container header={<Header variant="h2">IAM resources</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          {tile('User groups', sum?.Groups, '#/iam/groups')}
          {tile('Users', sum?.Users, '#/iam/users')}
          {tile('Roles', sum?.Roles, '#/iam/roles')}
          {tile('Policies', sum?.Policies, '#/iam/policies')}
        </ColumnLayout>
      </Container>
      <Container header={<Header variant="h2">Security recommendations</Header>}>
        <SpaceBetween size="xs">
          <Box>{sum?.AccountMFAEnabled ? '✅ Root user has MFA' : '⚠️ Add MFA for the root user (required on all account types since 2025).'}</Box>
          <Box>{sum?.AccountAccessKeysPresent ? '⚠️ Root user has access keys: delete them.' : '✅ Root user has no active access keys'}</Box>
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2" description="Every user with password age, last sign-in, key ages and MFA status." actions={<Button onClick={loadReport}>Generate credential report</Button>}>Credential report</Header>}>
        {report ? <div style={{ overflowX: 'auto' }}><table style={{ borderCollapse: 'collapse', fontSize: 12 }}><thead><tr>{report.head.slice(0, 11).map((h) => <th key={h} style={{ textAlign: 'left', padding: '4px 8px', borderBottom: '1px solid #ddd' }}>{h}</th>)}</tr></thead><tbody>{report.rows.map((r, i) => <tr key={i}>{r.slice(0, 11).map((c, j) => <td key={j} style={{ padding: '4px 8px' }}>{c}</td>)}</tr>)}</tbody></table></div> : <Box color="text-body-secondary">Not generated yet.</Box>}
      </Container>
    </SpaceBetween>
  )
}

// ================================================================ USERS
function Users() {
  return (
    <ResourceTable
      title="Users"
      description="Long-term identities for people or apps that cannot use roles."
      help={notes}
      load={async () => {
        const users = (await aws('iam', 'ListUsers')).Users || []
        return Promise.all(users.map(async (u) => ({
          ...u,
          groups: ((await aws('iam', 'ListGroupsForUser', { UserName: u.UserName })).Groups || []).map((g) => g.GroupName),
          keys: (await aws('iam', 'ListAccessKeys', { UserName: u.UserName })).AccessKeyMetadata || [],
          console: await aws('iam', 'GetLoginProfile', { UserName: u.UserName }).then(() => true).catch(() => false)
        })))
      }}
      trackBy="UserName"
      nameOf={(u) => u.UserName}
      createHref="#/iam/users/create"
      createText="Create user"
      what="user"
      remove={async (u) => deleteUserFully(u.UserName)}
      deleteWarning="Removes its access keys, console password, MFA, group memberships and policies first."
      columns={[
        { id: 'n', header: 'User name', cell: (u) => <Link href={`#/iam/users/${enc(u.UserName)}`}>{u.UserName}</Link> },
        { id: 'g', header: 'Groups', cell: (u) => u.groups.join(', ') || '-' },
        { id: 'c', header: 'Console access', cell: (u) => (u.console ? 'Enabled' : 'Disabled') },
        { id: 'k', header: 'Access keys', cell: (u) => (u.keys.length ? u.keys.map((k) => `${k.Status} (${Math.max(0, Math.round((Date.now() - new Date(k.CreateDate)) / 86400e3))} d)`).join(', ') : '-') },
        { id: 'b', header: 'Permissions boundary', cell: (u) => (u.PermissionsBoundary ? u.PermissionsBoundary.PermissionsBoundaryArn.split('/').pop() : '-') },
        { id: 'cr', header: 'Created', cell: (u) => fmtDate(u.CreateDate) }
      ]}
    />
  )
}

async function deleteUserFully(name) {
  for (const k of (await aws('iam', 'ListAccessKeys', { UserName: name })).AccessKeyMetadata || []) await aws('iam', 'DeleteAccessKey', { UserName: name, AccessKeyId: k.AccessKeyId })
  await aws('iam', 'DeleteLoginProfile', { UserName: name }).catch(() => {})
  const mfas = await aws('iam', 'ListVirtualMFADevices', { AssignmentStatus: 'Assigned' }).then((r) => (r.VirtualMFADevices || []).filter((d) => d.User?.UserName === name)).catch(() => [])
  for (const d of mfas) { await aws('iam', 'DeactivateMFADevice', { UserName: name, SerialNumber: d.SerialNumber }).catch(() => {}); await aws('iam', 'DeleteVirtualMFADevice', { SerialNumber: d.SerialNumber }).catch(() => {}) }
  for (const g of (await aws('iam', 'ListGroupsForUser', { UserName: name })).Groups || []) await aws('iam', 'RemoveUserFromGroup', { UserName: name, GroupName: g.GroupName })
  for (const p of (await aws('iam', 'ListAttachedUserPolicies', { UserName: name })).AttachedPolicies || []) await aws('iam', 'DetachUserPolicy', { UserName: name, PolicyArn: p.PolicyArn })
  for (const p of (await aws('iam', 'ListUserPolicies', { UserName: name })).PolicyNames || []) await aws('iam', 'DeleteUserPolicy', { UserName: name, PolicyName: p })
  await aws('iam', 'DeleteUserPermissionsBoundary', { UserName: name }).catch(() => {})
  await aws('iam', 'DeleteUser', { UserName: name })
}

function CreateUser() {
  return (
    <CreateForm
      crumbs={base('Users', '#/iam/users').concat({ text: 'Create user', href: '#/iam/users/create' })}
      title="Create user"
      description="Details → permissions → review."
      help={notes}
      info={<Alert type="info">AWS recommends IAM Identity Center for people. Create IAM users only for specific cases, such as an app that cannot use a role.</Alert>}
      sections={[
        { title: 'User details', fields: [
          { id: 'name', label: 'User name', required: true, placeholder: 'dev-alex', validate: (v) => (/^[\w+=,.@-]{1,64}$/.test(v) ? '' : 'Up to 64 letters, numbers and + = , . @ - _') },
          { id: 'console', label: 'Provide user access to the AWS Management Console', type: 'toggle', default: false, toggleText: (on) => (on ? 'Yes: an autogenerated password is shown once' : 'No (programmatic only)') },
          { id: 'reset', label: 'Users must create a new password at next sign-in', type: 'toggle', default: true, showIf: (v) => v.console }
        ] },
        { title: 'Set permissions', fields: [
          { id: 'mode', label: 'Permissions options', type: 'tiles', default: 'group', options: [{ value: 'group', label: 'Add user to group', description: 'Recommended: manage permissions by job function.' }, { value: 'direct', label: 'Attach policies directly', description: 'Fine for one-off cases.' }] },
          { id: 'groups', label: 'User groups', type: 'multiselect', showIf: (v) => v.mode === 'group', loadOptions: async () => ((await aws('iam', 'ListGroups')).Groups || []).map((g) => ({ value: g.GroupName, label: g.GroupName })), empty: 'No groups yet: create one under User groups' },
          { id: 'policies', label: 'Permissions policies', type: 'multiselect', showIf: (v) => v.mode === 'direct', loadOptions: managedPolicies },
          { id: 'boundary', label: 'Permissions boundary (optional)', type: 'select', loadOptions: async () => [{ value: '', label: 'No boundary' }, ...(await managedPolicies())], description: 'The maximum permissions this user can ever have.' }
        ] }
      ]}
      submitText="Create user"
      onSubmit={async (v) => {
        await aws('iam', 'CreateUser', { UserName: v.name, ...(v.boundary ? { PermissionsBoundary: v.boundary } : {}) })
        for (const g of v.mode === 'group' ? v.groups : []) await aws('iam', 'AddUserToGroup', { UserName: v.name, GroupName: g })
        for (const p of v.mode === 'direct' ? v.policies : []) await aws('iam', 'AttachUserPolicy', { UserName: v.name, PolicyArn: p })
        if (v.console) {
          const pw = `${(await aws('secretsmanager', 'GetRandomPassword', { PasswordLength: 20, ExcludePunctuation: true })).RandomPassword}!1a`
          await aws('iam', 'CreateLoginProfile', { UserName: v.name, Password: pw, PasswordResetRequired: !!v.reset })
          try { sessionStorage.setItem(`practice-new-pw:${v.name}`, pw) } catch {}
        }
        return `#/iam/users/${enc(v.name)}`
      }}
      cli={(v) => `aws iam create-user --user-name ${v.name || 'NAME'}${v.boundary ? ` --permissions-boundary ${v.boundary}` : ''}${(v.groups || []).map((g) => `\naws iam add-user-to-group --user-name ${v.name || 'NAME'} --group-name ${g}`).join('')}`}
    />
  )
}

function Credentials({ u, reload }) {
  const notify = useNotify()
  const [newKey, setNewKey] = useState(null)
  const [mfa, setMfa] = useState(null)
  const [codes, setCodes] = useState(['', ''])
  const [pw] = useState(() => { try { const p = sessionStorage.getItem(`practice-new-pw:${u.UserName}`); sessionStorage.removeItem(`practice-new-pw:${u.UserName}`); return p } catch { return null } })
  const act = async (fn, msg) => { try { await fn(); notify('success', msg); reload() } catch (e) { notify('error', errText(e)) } }
  return (
    <SpaceBetween size="l">
      {pw && <Alert type="success" header="Console sign-in details (shown once)">Password: <code>{pw}</code>. The user must change it at first sign-in.</Alert>}
      <Container header={<Header variant="h2">Console sign-in</Header>}>
        <SpaceBetween direction="horizontal" size="s" alignItems="center">
          <Box>{u.console ? `Enabled${u.console.PasswordResetRequired ? ' (password reset required)' : ''}` : 'Disabled'}</Box>
          {u.console ? <Button onClick={() => act(() => aws('iam', 'DeleteLoginProfile', { UserName: u.UserName }), 'Console access removed.')}>Disable console access</Button> : null}
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2" description="Virtual MFA device (authenticator app)." actions={!u.mfa.length && !mfa && <Button onClick={async () => { try { const d = (await aws('iam', 'CreateVirtualMFADevice', { VirtualMFADeviceName: `${u.UserName}-${Date.now() % 10000}` })).VirtualMFADevice; setMfa({ serial: d.SerialNumber, seed: d.Base32StringSeed?.$base64 ? atob(d.Base32StringSeed.$base64) : '' }) } catch (e) { notify('error', errText(e)) } }}>Assign MFA device</Button>}>Multi-factor authentication (MFA)</Header>}>
        {u.mfa.length ? (
          <SpaceBetween size="xs">{u.mfa.map((d) => <SpaceBetween key={d.SerialNumber} direction="horizontal" size="s" alignItems="center"><Badge color="green">Assigned</Badge><Box>{d.SerialNumber}</Box><Button variant="inline-link" onClick={() => act(async () => { await aws('iam', 'DeactivateMFADevice', { UserName: u.UserName, SerialNumber: d.SerialNumber }); await aws('iam', 'DeleteVirtualMFADevice', { SerialNumber: d.SerialNumber }) }, 'MFA device removed.')}>Remove</Button></SpaceBetween>)}</SpaceBetween>
        ) : mfa ? (
          <SpaceBetween size="s">
            <Box>1. Add this secret to an authenticator app (practice seed): <code>{mfa.seed}</code></Box>
            <Box>2. Enter two consecutive codes:</Box>
            <ColumnLayout columns={3}>
              <Input value={codes[0]} onChange={({ detail }) => setCodes([detail.value, codes[1]])} placeholder="MFA code 1" />
              <Input value={codes[1]} onChange={({ detail }) => setCodes([codes[0], detail.value])} placeholder="MFA code 2" />
              <Button variant="link" onClick={async () => setCodes([await totp(mfa.seed, -1), await totp(mfa.seed, 0)])}>Fill codes from the seed (practice)</Button>
            </ColumnLayout>
            <Button variant="primary" disabled={!/^\d{6}$/.test(codes[0]) || !/^\d{6}$/.test(codes[1])} onClick={() => act(() => aws('iam', 'EnableMFADevice', { UserName: u.UserName, SerialNumber: mfa.serial, AuthenticationCode1: codes[0], AuthenticationCode2: codes[1] }).then(() => setMfa(null)), 'MFA device assigned.')}>Add MFA</Button>
          </SpaceBetween>
        ) : <Box color="text-body-secondary">No MFA device assigned.</Box>}
      </Container>
      <SubTable
        title="Access keys"
        description="Use access keys only for code outside AWS. Max 2 so you can rotate."
        items={u.keys}
        trackBy="AccessKeyId"
        actions={<Button disabled={u.keys.length >= 2} onClick={async () => { try { const k = (await aws('iam', 'CreateAccessKey', { UserName: u.UserName })).AccessKey; setNewKey(k); reload() } catch (e) { notify('error', errText(e)) } }}>Create access key</Button>}
        columns={[
          { id: 'i', header: 'Access key ID', cell: (k) => k.AccessKeyId },
          { id: 's', header: 'Status', cell: (k) => <State value={k.Status === 'Active' ? 'active' : 'inactive'} /> },
          { id: 'c', header: 'Created', cell: (k) => fmtDate(k.CreateDate) },
          { id: 'x', header: '', cell: (k) => <SpaceBetween direction="horizontal" size="xs"><Button variant="inline-link" onClick={() => act(() => aws('iam', 'UpdateAccessKey', { UserName: u.UserName, AccessKeyId: k.AccessKeyId, Status: k.Status === 'Active' ? 'Inactive' : 'Active' }), k.Status === 'Active' ? 'Key deactivated.' : 'Key activated.')}>{k.Status === 'Active' ? 'Deactivate' : 'Activate'}</Button>{k.Status !== 'Active' && <Button variant="inline-link" onClick={() => act(() => aws('iam', 'DeleteAccessKey', { UserName: u.UserName, AccessKeyId: k.AccessKeyId }), 'Key deleted.')}>Delete</Button>}</SpaceBetween> }
        ]}
        empty="No access keys (good)."
      />
      {newKey && <Alert type="warning" header="Emulator access key created: the secret is shown only now" dismissible onDismiss={() => setNewKey(null)}>Access key ID <code>{newKey.AccessKeyId}</code>. The secret key is {newKey.SecretAccessKey?.length || 40} characters long. This console does not display it; on AWS you would download it once and store it in a secrets manager.</Alert>}
    </SpaceBetween>
  )
}

function UserPage({ name }) {
  const notify = useNotify()
  const [pick, setPick] = useState([])
  const [opts, setOpts] = useState([])
  const [grp, setGrp] = useState(null)
  const [groupsAll, setGroupsAll] = useState([])
  const [sim, setSim] = useState(null)
  useEffect(() => { managedPolicies().then(setOpts); aws('iam', 'ListGroups').then((r) => setGroupsAll((r.Groups || []).map((g) => ({ value: g.GroupName, label: g.GroupName })))) }, [])
  return (
    <DetailPage
      crumbs={base('Users', '#/iam/users').concat({ text: name, href: `#/iam/users/${enc(name)}` })}
      help={notes}
      load={async () => {
        const u = (await aws('iam', 'GetUser', { UserName: name })).User
        const [groups, attached, inline, keys, login, mfa] = await Promise.all([
          aws('iam', 'ListGroupsForUser', { UserName: name }).then((r) => r.Groups || []),
          aws('iam', 'ListAttachedUserPolicies', { UserName: name }).then((r) => r.AttachedPolicies || []),
          aws('iam', 'ListUserPolicies', { UserName: name }).then((r) => r.PolicyNames || []),
          aws('iam', 'ListAccessKeys', { UserName: name }).then((r) => r.AccessKeyMetadata || []),
          aws('iam', 'GetLoginProfile', { UserName: name }).then((r) => r.LoginProfile).catch(() => null),
          aws('iam', 'ListMFADevices', { UserName: name }).then((r) => r.MFADevices || []).catch(() => aws('iam', 'ListVirtualMFADevices', { AssignmentStatus: 'Assigned' }).then((r) => (r.VirtualMFADevices || []).filter((d) => d.User?.UserName === name)).catch(() => []))
        ])
        return { ...u, groups, attached, inline, keys, console: login, mfa }
      }}
      title={(u) => u.UserName}
      summary={(u) => [
        { label: 'ARN', value: u.Arn },
        { label: 'Created', value: fmtDate(u.CreateDate) },
        { label: 'Console access', value: u.console ? 'Enabled' : 'Disabled' },
        { label: 'MFA', value: u.mfa.length ? 'Assigned' : 'Not assigned' },
        { label: 'Access keys', value: u.keys.length },
        { label: 'Permissions boundary', value: u.PermissionsBoundary?.PermissionsBoundaryArn?.split('/').pop() || 'Not set' }
      ]}
      remove={(u) => deleteUserFully(u.UserName)}
      nameOf={(u) => u.UserName}
      afterDelete="#/iam/users"
      what="user"
      tabs={(u, reload) => [
        {
          id: 'perm',
          label: 'Permissions',
          content: (
            <SpaceBetween size="l">
              <SubTable title="Permissions policies (attached directly)" items={u.attached} trackBy="PolicyArn" columns={[{ id: 'n', header: 'Policy name', cell: (p) => p.PolicyName }, { id: 'x', header: '', cell: (p) => <Button variant="inline-link" onClick={async () => { await aws('iam', 'DetachUserPolicy', { UserName: name, PolicyArn: p.PolicyArn }).catch((e) => notify('error', errText(e))); reload() }}>Remove</Button> }]} actions={<SpaceBetween direction="horizontal" size="xs"><Multiselect selectedOptions={pick} onChange={({ detail }) => setPick(detail.selectedOptions)} options={opts} filteringType="auto" placeholder="Add policies" /><Button disabled={!pick.length} onClick={async () => { try { for (const p of pick) await aws('iam', 'AttachUserPolicy', { UserName: name, PolicyArn: p.value }); setPick([]); notify('success', 'Policies attached.'); reload() } catch (e) { notify('error', errText(e)) } }}>Attach</Button></SpaceBetween>} empty="None. Permissions come from groups." />
              {u.inline.length > 0 && <SubTable title="Inline policies" items={u.inline.map((p) => ({ p }))} trackBy="p" columns={[{ id: 'p', header: 'Name', cell: (x) => x.p }]} />}
              <Container header={<Header variant="h2" description="Upper limit for this user's permissions." actions={<SpaceBetween direction="horizontal" size="xs"><Select selectedOption={null} placeholder="Set boundary" options={opts} filteringType="auto" onChange={async ({ detail }) => { try { await aws('iam', 'PutUserPermissionsBoundary', { UserName: name, PermissionsBoundary: detail.selectedOption.value }); notify('success', `Boundary set to ${detail.selectedOption.label}.`); reload() } catch (e) { notify('error', errText(e)) } }} />{u.PermissionsBoundary && <Button onClick={async () => { await aws('iam', 'DeleteUserPermissionsBoundary', { UserName: name }); reload() }}>Remove boundary</Button>}</SpaceBetween>}>Permissions boundary</Header>}>
                <SpaceBetween size="s">
                  <Box>{u.PermissionsBoundary ? u.PermissionsBoundary.PermissionsBoundaryArn : 'Not set'}</Box>
                  <SpaceBetween direction="horizontal" size="xs">
                    <Button onClick={async () => { try { setSim((await aws('iam', 'SimulatePrincipalPolicy', { PolicySourceArn: u.Arn, ActionNames: ['s3:GetObject', 's3:PutObject', 'ec2:RunInstances', 'iam:CreateUser', 'sqs:SendMessage'] })).EvaluationResults) } catch (e) { notify('error', errText(e)) } }}>Simulate common actions</Button>
                  </SpaceBetween>
                  {sim && <Box>{sim.map((r) => `${r.EvalActionName}: ${r.EvalDecision === 'allowed' ? '✅ allowed' : '⛔ ' + r.EvalDecision}`).join(' · ')}</Box>}
                </SpaceBetween>
              </Container>
            </SpaceBetween>
          )
        },
        {
          id: 'groups',
          label: 'Groups',
          content: <SubTable title="Groups" items={u.groups} trackBy="GroupName" columns={[{ id: 'g', header: 'Group name', cell: (g) => <Link href={`#/iam/groups/${enc(g.GroupName)}`}>{g.GroupName}</Link> }, { id: 'x', header: '', cell: (g) => <Button variant="inline-link" onClick={async () => { await aws('iam', 'RemoveUserFromGroup', { UserName: name, GroupName: g.GroupName }); reload() }}>Remove</Button> }]} actions={<SpaceBetween direction="horizontal" size="xs"><Select selectedOption={grp} onChange={({ detail }) => setGrp(detail.selectedOption)} options={groupsAll} placeholder="Choose group" /><Button disabled={!grp} onClick={async () => { try { await aws('iam', 'AddUserToGroup', { UserName: name, GroupName: grp.value }); setGrp(null); reload() } catch (e) { notify('error', errText(e)) } }}>Add user to group</Button></SpaceBetween>} empty="Not in any group." />
        },
        { id: 'creds', label: 'Security credentials', content: <Credentials u={u} reload={reload} /> }
      ]}
    />
  )
}

// ================================================================ GROUPS
function Groups() {
  return (
    <ResourceTable
      title="User groups"
      description="Attach policies once; every member gets them."
      help={notes}
      load={async () => {
        const gs = (await aws('iam', 'ListGroups')).Groups || []
        return Promise.all(gs.map(async (g) => ({ ...g, users: ((await aws('iam', 'GetGroup', { GroupName: g.GroupName })).Users || []).length, policies: ((await aws('iam', 'ListAttachedGroupPolicies', { GroupName: g.GroupName })).AttachedPolicies || []).map((p) => p.PolicyName) })))
      }}
      trackBy="GroupName"
      nameOf={(g) => g.GroupName}
      createHref="#/iam/groups/create"
      createText="Create group"
      what="user group"
      remove={async (g) => {
        for (const u of (await aws('iam', 'GetGroup', { GroupName: g.GroupName })).Users || []) await aws('iam', 'RemoveUserFromGroup', { GroupName: g.GroupName, UserName: u.UserName })
        for (const p of (await aws('iam', 'ListAttachedGroupPolicies', { GroupName: g.GroupName })).AttachedPolicies || []) await aws('iam', 'DetachGroupPolicy', { GroupName: g.GroupName, PolicyArn: p.PolicyArn })
        await aws('iam', 'DeleteGroup', { GroupName: g.GroupName })
      }}
      deleteWarning="Members lose the group's permissions."
      columns={[
        { id: 'n', header: 'Group name', cell: (g) => <Link href={`#/iam/groups/${enc(g.GroupName)}`}>{g.GroupName}</Link> },
        { id: 'u', header: 'Users', cell: (g) => g.users },
        { id: 'p', header: 'Permissions', cell: (g) => g.policies.join(', ') || '-' },
        { id: 'c', header: 'Creation time', cell: (g) => fmtDate(g.CreateDate) }
      ]}
    />
  )
}

function CreateGroup() {
  return (
    <CreateForm
      crumbs={base('User groups', '#/iam/groups').concat({ text: 'Create', href: '#/iam/groups/create' })}
      title="Create user group"
      help={notes}
      sections={[{ title: 'Name the group', fields: [
        { id: 'name', label: 'User group name', required: true, placeholder: 'developers' },
        { id: 'users', label: 'Add users to the group', type: 'multiselect', loadOptions: async () => ((await aws('iam', 'ListUsers')).Users || []).map((u) => ({ value: u.UserName, label: u.UserName })) },
        { id: 'policies', label: 'Attach permissions policies', type: 'multiselect', loadOptions: managedPolicies }
      ] }]}
      submitText="Create user group"
      onSubmit={async (v) => {
        await aws('iam', 'CreateGroup', { GroupName: v.name })
        for (const u of v.users) await aws('iam', 'AddUserToGroup', { GroupName: v.name, UserName: u })
        for (const p of v.policies) await aws('iam', 'AttachGroupPolicy', { GroupName: v.name, PolicyArn: p })
        return `#/iam/groups/${enc(v.name)}`
      }}
      cli={(v) => `aws iam create-group --group-name ${v.name || 'NAME'}${(v.policies || []).map((p) => `\naws iam attach-group-policy --group-name ${v.name || 'NAME'} --policy-arn ${p}`).join('')}`}
    />
  )
}

function GroupPage({ name }) {
  const notify = useNotify()
  return (
    <DetailPage
      crumbs={base('User groups', '#/iam/groups').concat({ text: name, href: `#/iam/groups/${enc(name)}` })}
      help={notes}
      load={async () => {
        const g = await aws('iam', 'GetGroup', { GroupName: name })
        const policies = (await aws('iam', 'ListAttachedGroupPolicies', { GroupName: name })).AttachedPolicies || []
        return { ...g.Group, users: g.Users || [], policies }
      }}
      title={(g) => g.GroupName}
      summary={(g) => [{ label: 'ARN', value: g.Arn }, { label: 'Users', value: g.users.length }, { label: 'Created', value: fmtDate(g.CreateDate) }]}
      tabs={(g, reload) => [
        { id: 'users', label: 'Users', content: <SubTable title="Users in this group" items={g.users} trackBy="UserName" columns={[{ id: 'u', header: 'User name', cell: (u) => <Link href={`#/iam/users/${enc(u.UserName)}`}>{u.UserName}</Link> }, { id: 'x', header: '', cell: (u) => <Button variant="inline-link" onClick={async () => { await aws('iam', 'RemoveUserFromGroup', { GroupName: name, UserName: u.UserName }).catch((e) => notify('error', errText(e))); reload() }}>Remove</Button> }]} empty="No users." /> },
        { id: 'perm', label: 'Permissions', content: <SubTable title="Permissions policies" items={g.policies} trackBy="PolicyArn" columns={[{ id: 'n', header: 'Policy name', cell: (p) => p.PolicyName }, { id: 'x', header: '', cell: (p) => <Button variant="inline-link" onClick={async () => { await aws('iam', 'DetachGroupPolicy', { GroupName: name, PolicyArn: p.PolicyArn }); reload() }}>Remove</Button> }]} empty="No policies." /> }
      ]}
    />
  )
}

// ================================================================ ACCOUNT SETTINGS
function AccountSettings() {
  return (
    <CreateForm
      crumbs={base('Account settings', '#/iam/account')}
      title="Password policy"
      description="Applies to IAM users' console passwords (not the root user)."
      help={notes}
      info={<PolicyNow />}
      sections={[{ title: 'Custom password policy', fields: [
        { id: 'min', label: 'Minimum password length', type: 'number', default: 14, validate: (n) => (n < 6 || n > 128 ? '6 to 128.' : '') },
        { id: 'upper', label: 'Require at least one uppercase letter', type: 'toggle', default: true },
        { id: 'lower', label: 'Require at least one lowercase letter', type: 'toggle', default: true },
        { id: 'num', label: 'Require at least one number', type: 'toggle', default: true },
        { id: 'sym', label: 'Require at least one symbol', type: 'toggle', default: true },
        { id: 'age', label: 'Password expiration (days, 0 = never)', type: 'number', default: 90 },
        { id: 'reuse', label: 'Prevent reuse of the last N passwords (0 = off)', type: 'number', default: 24 },
        { id: 'change', label: 'Allow users to change their own password', type: 'toggle', default: true }
      ] }]}
      submitText="Save changes"
      successText="Password policy saved."
      onSubmit={async (v) => {
        await aws('iam', 'UpdateAccountPasswordPolicy', { MinimumPasswordLength: v.min, RequireUppercaseCharacters: !!v.upper, RequireLowercaseCharacters: !!v.lower, RequireNumbers: !!v.num, RequireSymbols: !!v.sym, AllowUsersToChangePassword: !!v.change, ...(v.age ? { MaxPasswordAge: v.age } : {}), ...(v.reuse ? { PasswordReusePrevention: v.reuse } : {}) })
        return '#/iam/account?saved=' + Date.now()
      }}
    />
  )
}

function PolicyNow() {
  const [p, setP] = useState(undefined)
  useEffect(() => { aws('iam', 'GetAccountPasswordPolicy').then((r) => setP(r.PasswordPolicy)).catch(() => setP(null)) }, [window.location.hash])
  if (p === undefined) return null
  return <Alert type={p ? 'success' : 'info'} header={p ? 'Current policy' : 'No custom policy'}>{p ? `Min length ${p.MinimumPasswordLength}; ${[p.RequireUppercaseCharacters && 'uppercase', p.RequireLowercaseCharacters && 'lowercase', p.RequireNumbers && 'numbers', p.RequireSymbols && 'symbols'].filter(Boolean).join(', ')}; expires ${p.MaxPasswordAge ? `after ${p.MaxPasswordAge} days` : 'never'}; reuse prevention ${p.PasswordReusePrevention || 'off'}.` : 'IAM users get the AWS default policy (at least 8 characters, 3 character types).'}</Alert>
}

// ================================================================ registry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
export default {
  id: 'iam-users',
  section: 'Security, identity',
  group: 'IAM',
  nav: [
    { text: 'Dashboard', href: '#/iam/dashboard' },
    { text: 'User groups', href: '#/iam/groups' },
    { text: 'Users', href: '#/iam/users' },
    { text: 'Roles', href: '#/iam/roles' },
    { text: 'Policies', href: '#/iam/policies' },
    { text: 'Account settings', href: '#/iam/account' }
  ],
  routes: [
    r(/^\/iam\/dashboard$/, () => <Dashboard />, '#/iam/dashboard', 'default', 'IAM dashboard'),
    r(/^\/iam\/users$/, () => <Users />, '#/iam/users', 'table', 'IAM users'),
    r(/^\/iam\/users\/create$/, () => <CreateUser />, '#/iam/users', 'form', 'Create user'),
    r(/^\/iam\/users\/([^/]+)$/, (m) => <UserPage name={dec(m[1])} />, '#/iam/users', 'default', (m) => `IAM user ${dec(m[1])}`),
    r(/^\/iam\/groups$/, () => <Groups />, '#/iam/groups', 'table', 'IAM user groups'),
    r(/^\/iam\/groups\/create$/, () => <CreateGroup />, '#/iam/groups', 'form', 'Create user group'),
    r(/^\/iam\/groups\/([^/]+)$/, (m) => <GroupPage name={dec(m[1])} />, '#/iam/groups', 'default', (m) => `IAM group ${dec(m[1])}`),
    r(/^\/iam\/account/, () => <AccountSettings />, '#/iam/account', 'form', 'IAM account settings')
  ],
  tasks: [{ title: 'Give a team access through a group', sub: 'With IAM user groups · 3 mins', href: '#/iam/groups/create', check: async () => ((await aws('iam', 'ListGroups')).Groups || []).length > 0 }]
}
