// AWS KMS (keys, policies, rotation, encrypt/decrypt + data keys playground, deletion), Secrets Manager
// (store, retrieve, versions, rotation with Lambda permission, replication, recovery), SSM Parameter Store.
import React, { useEffect, useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Button from '@cloudscape-design/components/button'
import ButtonDropdown from '@cloudscape-design/components/button-dropdown'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Input from '@cloudscape-design/components/input'
import Select from '@cloudscape-design/components/select'
import Textarea from '@cloudscape-design/components/textarea'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import FormField from '@cloudscape-design/components/form-field'
import Toggle from '@cloudscape-design/components/toggle'
import Alert from '@cloudscape-design/components/alert'
import Badge from '@cloudscape-design/components/badge'
import SegmentedControl from '@cloudscape-design/components/segmented-control'
import { go, useNotify } from '../shell.jsx'
import { aws, fmtDate, State, ResourceTable, DetailPage, CreateForm, SubTable, Json, crumbs } from '../lib/kit.jsx'

const enc = encodeURIComponent
const dec = decodeURIComponent
const errText = (e) => `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}`
const b64 = (s) => btoa(unescape(encodeURIComponent(s)))
const unb64 = (s) => decodeURIComponent(escape(atob(s)))

// ================================================================ KMS
const kmsNotes = {
  title: 'Exam notes: KMS',
  body: (
    <div>
      <ul>
        <li><b>AWS managed keys</b> (aws/s3, aws/rds…): free, rotated yearly, you cannot manage them. <b>Customer managed keys</b>: $1/month, your key policy, optional rotation, can be shared cross-account.</li>
        <li>Every key has a <b>key policy</b> (resource policy). Without the default "Enable IAM User Permissions" statement, IAM policies alone cannot grant access.</li>
        <li>Encrypt directly up to 4 KB. Bigger data: <b>envelope encryption</b> with GenerateDataKey (encrypt locally with the data key, store the encrypted data key next to the data).</li>
        <li><b>Encryption context</b>: extra authenticated data; decrypt must pass the same context. Logged in CloudTrail.</li>
        <li>Rotation: automatic yearly (90-2,560 days configurable) or on demand; old ciphertexts still decrypt.</li>
        <li>Keys are Regional. <b>Multi-Region keys</b> share key material across Regions (for global DynamoDB tables, client-side encryption).</li>
        <li>Deleting a key waits 7-30 days (PendingDeletion). Data encrypted with a deleted key is lost forever.</li>
        <li>CloudHSM: single-tenant HSMs you control (FIPS 140-3 level 3) when compliance requires it.</li>
      </ul>
    </div>
  )
}

function Keys() {
  const [kind, setKind] = useState('CUSTOMER')
  return (
    <SpaceBetween size="s">
      <SegmentedControl selectedId={kind} onChange={({ detail }) => setKind(detail.selectedId)} options={[{ id: 'CUSTOMER', text: 'Customer managed keys' }, { id: 'AWS', text: 'AWS managed keys' }]} />
      <ResourceTable
        key={kind}
        title={kind === 'AWS' ? 'AWS managed keys' : 'Customer managed keys'}
        description={kind === 'AWS' ? 'Created by AWS services for you. Free; rotated every year.' : 'Keys you create and control.'}
        help={kmsNotes}
        load={async () => {
          const [keys, aliases] = await Promise.all([aws('kms', 'ListKeys'), aws('kms', 'ListAliases')])
          const all = await Promise.all((keys.Keys || []).map(async (k) => (await aws('kms', 'DescribeKey', { KeyId: k.KeyId })).KeyMetadata))
          return all.filter((m) => m.KeyManager === kind).map((m) => ({ ...m, aliases: (aliases.Aliases || []).filter((a) => a.TargetKeyId === m.KeyId).map((a) => a.AliasName) }))
        }}
        trackBy="KeyId"
        nameOf={(k) => k.aliases[0] || k.KeyId}
        createHref={kind === 'CUSTOMER' ? '#/kms/create' : undefined}
        createText="Create key"
        selection={kind === 'CUSTOMER' ? 'single' : null}
        columns={[
          { id: 'a', header: 'Aliases', cell: (k) => <Link href={`#/kms/key/${k.KeyId}`}>{k.aliases.join(', ') || '(none)'}</Link> },
          { id: 'i', header: 'Key ID', cell: (k) => k.KeyId },
          { id: 's', header: 'Status', cell: (k) => <State value={k.KeyState === 'Enabled' ? 'enabled' : k.KeyState === 'PendingDeletion' ? 'deleting' : k.KeyState} /> },
          { id: 'sp', header: 'Key spec', cell: (k) => k.KeySpec },
          { id: 'u', header: 'Key usage', cell: (k) => k.KeyUsage },
          { id: 'r', header: 'Regionality', cell: (k) => (k.MultiRegion ? `Multi-Region ${k.MultiRegionConfiguration?.MultiRegionKeyType?.toLowerCase() || ''}` : 'Single-Region') },
          { id: 'c', header: 'Created', cell: (k) => fmtDate(k.CreationDate) }
        ]}
      />
    </SpaceBetween>
  )
}

function CreateKey() {
  return (
    <CreateForm
      crumbs={crumbs(['KMS', '#/kms'], ['Customer managed keys', '#/kms'], ['Create key', '#/kms/create'])}
      title="Create key"
      help={kmsNotes}
      sections={[
        { title: 'Configure key', fields: [
          { id: 'type', label: 'Key type', type: 'tiles', default: 'sym', options: [{ value: 'sym', label: 'Symmetric', description: 'One key to encrypt and decrypt. Used by S3, EBS, RDS… Most common.' }, { value: 'asym', label: 'Asymmetric', description: 'Public/private pair for signing or encryption outside AWS.' }] },
          { id: 'usage', label: 'Key usage', type: 'radio', default: 'ENCRYPT_DECRYPT', showIf: (v) => v.type === 'asym', options: [{ value: 'SIGN_VERIFY', label: 'Sign and verify' }, { value: 'ENCRYPT_DECRYPT', label: 'Encrypt and decrypt' }] },
          { id: 'spec', label: 'Key spec', type: 'select', default: 'RSA_2048', showIf: (v) => v.type === 'asym', options: ['RSA_2048', 'RSA_3072', 'RSA_4096', 'ECC_NIST_P256', 'ECC_NIST_P384'].map((s) => ({ value: s, label: s })) },
          { id: 'mr', label: 'Regionality', type: 'radio', default: 'single', options: [{ value: 'single', label: 'Single-Region key' }, { value: 'multi', label: 'Multi-Region key', description: 'Can be replicated to other Regions with the same key material.' }] }
        ] },
        { title: 'Labels', fields: [
          { id: 'alias', label: 'Alias', required: true, placeholder: 'app-data', validate: (v) => (/^[a-zA-Z0-9/_-]{1,250}$/.test(v) && !v.startsWith('aws/') ? '' : 'Letters, numbers, / _ - ; cannot start with aws/.') },
          { id: 'desc', label: 'Description', placeholder: 'Encrypts application data' }
        ] },
        { title: 'Key policy', fields: [
          { id: 'rotate', label: 'Automatic key rotation', type: 'toggle', default: true, showIf: (v) => v.type === 'sym', toggleText: (on) => (on ? 'Rotate every year' : 'Off') }
        ] }
      ]}
      submitText="Create key"
      info={<Alert type="info">The default key policy gives the account root full access, so IAM policies decide who in the account can use the key.</Alert>}
      onSubmit={async (v) => {
        const k = (await aws('kms', 'CreateKey', { Description: v.desc || undefined, ...(v.type === 'asym' ? { KeySpec: v.spec, KeyUsage: v.spec.startsWith('ECC') && v.usage === 'ENCRYPT_DECRYPT' ? 'SIGN_VERIFY' : v.usage } : {}), MultiRegion: v.mr === 'multi' })).KeyMetadata
        await aws('kms', 'CreateAlias', { AliasName: `alias/${v.alias}`, TargetKeyId: k.KeyId })
        if (v.type === 'sym' && v.rotate) await aws('kms', 'EnableKeyRotation', { KeyId: k.KeyId })
        return `#/kms/key/${k.KeyId}`
      }}
      cli={(v) => `aws kms create-key${v.type === 'asym' ? ` --key-spec ${v.spec} --key-usage ${v.usage}` : ''}${v.mr === 'multi' ? ' --multi-region' : ''}\naws kms create-alias --alias-name alias/${v.alias || 'NAME'} --target-key-id KEY_ID${v.rotate && v.type === 'sym' ? '\naws kms enable-key-rotation --key-id KEY_ID' : ''}`}
    />
  )
}

function Playground({ k }) {
  const notify = useNotify()
  const [plain, setPlain] = useState('card-pin-1234')
  const [ctx, setCtx] = useState('app=billing')
  const [ct, setCt] = useState('')
  const [ctxDec, setCtxDec] = useState('app=billing')
  const [out, setOut] = useState(null)
  const [dk, setDk] = useState(null)
  const ctxObj = (s) => Object.fromEntries(s.split(',').map((x) => x.split('=').map((y) => y.trim())).filter(([a, b]) => a && b))
  if (k.KeyUsage !== 'ENCRYPT_DECRYPT' || k.KeySpec !== 'SYMMETRIC_DEFAULT') return <Box>The playground uses symmetric encryption keys.</Box>
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2" description="Direct KMS encryption: up to 4 KB." actions={<Button variant="primary" onClick={async () => { try { const r = await aws('kms', 'Encrypt', { KeyId: k.KeyId, Plaintext: { $base64: b64(plain) }, EncryptionContext: ctxObj(ctx) }); setCt(r.CiphertextBlob.$base64); setOut(null); notify('success', 'Encrypted.') } catch (e) { notify('error', errText(e)) } }}>Encrypt</Button>}>Encrypt</Header>}>
        <ColumnLayout columns={2}>
          <FormField label="Plaintext"><Input value={plain} onChange={({ detail }) => setPlain(detail.value)} /></FormField>
          <FormField label="Encryption context (key=value, comma separated)"><Input value={ctx} onChange={({ detail }) => setCtx(detail.value)} /></FormField>
        </ColumnLayout>
      </Container>
      <Container header={<Header variant="h2" description="Decrypt needs the SAME encryption context. Try changing it." actions={<Button disabled={!ct} onClick={async () => { try { const r = await aws('kms', 'Decrypt', { CiphertextBlob: { $base64: ct }, EncryptionContext: ctxObj(ctxDec) }); setOut({ ok: true, text: unb64(r.Plaintext.$base64), key: r.KeyId }) } catch (e) { setOut({ ok: false, text: errText(e) }) } }}>Decrypt</Button>}>Decrypt</Header>}>
        <SpaceBetween size="s">
          <FormField label="Ciphertext (base64)"><div className="policy-json"><Textarea value={ct} onChange={({ detail }) => setCt(detail.value)} rows={3} /></div></FormField>
          <FormField label="Encryption context for decrypt"><Input value={ctxDec} onChange={({ detail }) => setCtxDec(detail.value)} /></FormField>
          {out && (out.ok ? <Alert type="success" header="Decrypted">{out.text} <Box fontSize="body-s" color="text-body-secondary">The ciphertext itself says which key was used: no key ID needed.</Box></Alert> : <Alert type="error" header="Decrypt failed">{out.text || 'InvalidCiphertextException'} - usually a different encryption context.</Alert>)}
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2" description="Envelope encryption: KMS returns a data key in plaintext (use it, then forget it) and encrypted (store it with the data)." actions={<Button onClick={async () => { try { const r = await aws('kms', 'GenerateDataKey', { KeyId: k.KeyId, KeySpec: 'AES_256' }); setDk(r) } catch (e) { notify('error', errText(e)) } }}>Generate data key</Button>}>Generate data key</Header>}>
        {dk ? <SpaceBetween size="xs"><Box><b>Plaintext data key</b> (256-bit, use in memory only): <code>{dk.Plaintext.$base64}</code></Box><Box><b>Encrypted data key</b> (store next to your data): <code>{dk.CiphertextBlob.$base64.slice(0, 60)}…</code></Box></SpaceBetween> : <Box color="text-body-secondary">Not generated yet.</Box>}
      </Container>
    </SpaceBetween>
  )
}

function KeyPage({ id }) {
  const notify = useNotify()
  const [policy, setPolicy] = useState('')
  return (
    <DetailPage
      crumbs={crumbs(['KMS', '#/kms'], ['Keys', '#/kms'], [id, `#/kms/key/${id}`])}
      help={kmsNotes}
      load={async () => {
        const k = (await aws('kms', 'DescribeKey', { KeyId: id })).KeyMetadata
        const [rot, pol, al] = await Promise.all([
          aws('kms', 'GetKeyRotationStatus', { KeyId: id }).catch(() => ({})),
          aws('kms', 'GetKeyPolicy', { KeyId: id, PolicyName: 'default' }).then((r) => r.Policy).catch(() => ''),
          aws('kms', 'ListAliases', { KeyId: id }).then((r) => (r.Aliases || []).map((a) => a.AliasName)).catch(() => [])
        ])
        setPolicy(pol ? JSON.stringify(JSON.parse(pol), null, 2) : '')
        return { ...k, rot, pol, al }
      }}
      title={(k) => k.al[0] || k.KeyId}
      description={(k) => k.Description}
      actions={(k, reload) => k.KeyManager === 'CUSTOMER' && (
        <ButtonDropdown
          items={[
            { id: 'disable', text: 'Disable', disabled: k.KeyState !== 'Enabled' },
            { id: 'enable', text: 'Enable', disabled: k.KeyState !== 'Disabled' },
            { id: 'delete', text: 'Schedule key deletion (7 days)', disabled: k.KeyState === 'PendingDeletion' },
            { id: 'cancel', text: 'Cancel key deletion', disabled: k.KeyState !== 'PendingDeletion' }
          ]}
          onItemClick={async ({ detail }) => {
            try {
              if (detail.id === 'disable') await aws('kms', 'DisableKey', { KeyId: id })
              if (detail.id === 'enable') await aws('kms', 'EnableKey', { KeyId: id })
              if (detail.id === 'delete') { if (!window.confirm('Schedule this key for deletion in 7 days? Anything encrypted with it becomes unreadable once it is deleted.')) return; await aws('kms', 'ScheduleKeyDeletion', { KeyId: id, PendingWindowInDays: 7 }) }
              if (detail.id === 'cancel') { await aws('kms', 'CancelKeyDeletion', { KeyId: id }); await aws('kms', 'EnableKey', { KeyId: id }) }
              notify('success', { disable: 'Key disabled: encrypt and decrypt now fail.', enable: 'Key enabled.', delete: 'Key scheduled for deletion in 7 days.', cancel: 'Deletion cancelled; key enabled.' }[detail.id])
              reload()
            } catch (e) { notify('error', errText(e)) }
          }}
        >
          Key actions
        </ButtonDropdown>
      )}
      summary={(k) => [
        { label: 'Status', value: <>{k.KeyState}{k.DeletionDate ? ` (deletes ${fmtDate(k.DeletionDate)})` : ''}</> },
        { label: 'ARN', value: k.Arn },
        { label: 'Key spec / usage', value: `${k.KeySpec} · ${k.KeyUsage}` },
        { label: 'Origin', value: k.Origin },
        { label: 'Regionality', value: k.MultiRegion ? 'Multi-Region' : 'Single-Region' },
        { label: 'Created', value: fmtDate(k.CreationDate) }
      ]}
      tabs={(k, reload) => [
        { id: 'play', label: 'Encrypt / decrypt', content: <Playground k={k} /> },
        { id: 'policy', label: 'Key policy', content: <Container header={<Header variant="h2" description="Resource-based policy: who may administer and use the key." actions={k.KeyManager === 'CUSTOMER' && <Button onClick={async () => { try { JSON.parse(policy); await aws('kms', 'PutKeyPolicy', { KeyId: id, PolicyName: 'default', Policy: policy }); notify('success', 'Key policy saved.'); reload() } catch (e) { notify('error', errText(e)) } }}>Save policy</Button>}>Key policy</Header>}><div className="policy-json"><Textarea value={policy} onChange={({ detail }) => setPolicy(detail.value)} rows={16} readOnly={k.KeyManager !== 'CUSTOMER'} spellcheck={false} /></div></Container> },
        {
          id: 'rotation',
          label: 'Key rotation',
          content: (
            <Container header={<Header variant="h2" description="New key material on a schedule; old data still decrypts.">Key rotation</Header>}>
              {k.KeySpec !== 'SYMMETRIC_DEFAULT' ? <Box>Only symmetric keys rotate automatically.</Box> : (
                <SpaceBetween direction="horizontal" size="s" alignItems="center">
                  <Toggle checked={!!k.rot.KeyRotationEnabled} disabled={k.KeyManager !== 'CUSTOMER'} onChange={async ({ detail }) => { try { await aws('kms', detail.checked ? 'EnableKeyRotation' : 'DisableKeyRotation', { KeyId: id }); reload() } catch (e) { notify('error', errText(e)) } }}>{k.rot.KeyRotationEnabled ? `Automatic rotation every ${k.rot.RotationPeriodInDays || 365} days` : 'Automatic rotation off'}</Toggle>
                  {k.rot.NextRotationDate && <Box color="text-body-secondary">Next: {fmtDate(k.rot.NextRotationDate)}</Box>}
                  {k.KeyManager === 'CUSTOMER' && <Button onClick={async () => { try { await aws('kms', 'RotateKeyOnDemand', { KeyId: id }); notify('success', 'Rotated now (on-demand rotation).') } catch (e) { notify('error', errText(e)) } }}>Rotate now</Button>}
                </SpaceBetween>
              )}
            </Container>
          )
        },
        { id: 'aliases', label: 'Aliases', content: <SubTable title="Aliases" items={k.al.map((a) => ({ a }))} trackBy="a" columns={[{ id: 'a', header: 'Alias', cell: (x) => x.a }]} empty="No aliases." /> }
      ]}
    />
  )
}

// ================================================================ SECRETS MANAGER
const smNotes = {
  title: 'Exam notes: Secrets Manager',
  body: (
    <div>
      <ul>
        <li>Stores secrets encrypted with KMS; apps call GetSecretValue instead of hard-coding passwords.</li>
        <li><b>Automatic rotation</b> with a Lambda function (built-in for RDS, Redshift, DocumentDB). The function's policy must allow secretsmanager.amazonaws.com.</li>
        <li>Versions: <b>AWSCURRENT</b>, <b>AWSPENDING</b> (during rotation), <b>AWSPREVIOUS</b>.</li>
        <li>Replicate secrets to other Regions for DR. Share cross-account with a resource policy + KMS key policy.</li>
        <li>Deleting waits 7-30 days (recoverable). Replicas must be removed first.</li>
        <li>vs <b>SSM Parameter Store</b>: free standard parameters and SecureString (KMS), no built-in rotation. Pick Secrets Manager when the question says rotation.</li>
      </ul>
    </div>
  )
}

function Secrets() {
  return (
    <ResourceTable
      title="Secrets"
      description="Credentials and API keys, encrypted and rotatable."
      help={smNotes}
      load={async () => (await aws('secretsmanager', 'ListSecrets', { IncludePlannedDeletion: true })).SecretList || []}
      trackBy="ARN"
      nameOf={(s) => s.Name}
      createHref="#/secrets/create"
      createText="Store a new secret"
      what="secret"
      remove={(s) => aws('secretsmanager', 'DeleteSecret', { SecretId: s.ARN, RecoveryWindowInDays: 7 })}
      deleteWarning="It is scheduled for deletion after 7 days and can be restored until then. Remove replica Regions first."
      columns={[
        { id: 'n', header: 'Secret name', cell: (s) => <Link href={`#/secrets/${enc(s.ARN)}`}>{s.Name}</Link> },
        { id: 'd', header: 'Description', cell: (s) => s.Description || '-' },
        { id: 'r', header: 'Rotation', cell: (s) => (s.RotationEnabled ? `Every ${s.RotationRules?.AutomaticallyAfterDays} days` : 'Disabled') },
        { id: 'o', header: 'Managed by', cell: (s) => s.OwningService || '-' },
        { id: 'l', header: 'Last retrieved', cell: (s) => fmtDate(s.LastAccessedDate) },
        { id: 'del', header: 'Status', cell: (s) => (s.DeletedDate ? <Badge color="red">Scheduled for deletion</Badge> : 'Active') }
      ]}
    />
  )
}

function CreateSecret() {
  return (
    <CreateForm
      crumbs={crumbs(['Secrets Manager', '#/secrets'], ['Secrets', '#/secrets'], ['Store a new secret', '#/secrets/create'])}
      title="Store a new secret"
      help={smNotes}
      info={<Alert type="warning">Practice values only. Never type a real password into this console.</Alert>}
      sections={[
        { title: 'Secret type', fields: [
          { id: 'type', label: 'Secret type', type: 'tiles', default: 'db', options: [{ value: 'db', label: 'Credentials for a database', description: 'username + password (+ host, port, engine).' }, { value: 'kv', label: 'Other type of secret', description: 'API keys, tokens: key/value pairs.' }] },
          { id: 'user', label: 'User name', default: 'admin', showIf: (v) => v.type === 'db' },
          { id: 'pw', label: 'Password', secret: true, showIf: (v) => v.type === 'db', description: 'Leave empty to generate a random one.' },
          { id: 'host', label: 'Host', placeholder: 'mydb.cluster-xyz.us-east-1.rds.amazonaws.com', showIf: (v) => v.type === 'db' },
          { id: 'kv', label: 'Key/value pairs (key=value per line)', type: 'code', rows: 4, default: 'api_key=practice-123\nendpoint=https://api.example.com', showIf: (v) => v.type === 'kv' },
          { id: 'kms', label: 'Encryption key', type: 'select', default: '', loadOptions: async () => [{ value: '', label: 'aws/secretsmanager (AWS managed)' }, ...((await aws('kms', 'ListAliases')).Aliases || []).filter((a) => !a.AliasName.startsWith('alias/aws/') && a.TargetKeyId).map((a) => ({ value: a.AliasName, label: a.AliasName }))] }
        ] },
        { title: 'Configure secret', fields: [
          { id: 'name', label: 'Secret name', required: true, placeholder: 'prod/app/db', validate: (v) => (/^[\w/+=.@-]{1,512}$/.test(v) ? '' : 'Letters, numbers and /_+=.@-') },
          { id: 'desc', label: 'Description', placeholder: 'Database credentials for the app' }
        ] }
      ]}
      submitText="Store"
      successText="Secret stored."
      onSubmit={async (v) => {
        let value
        if (v.type === 'db') {
          const pw = v.pw || (await aws('secretsmanager', 'GetRandomPassword', { PasswordLength: 24, ExcludePunctuation: true })).RandomPassword
          value = { username: v.user, password: pw, ...(v.host ? { host: v.host, port: 3306, engine: 'mysql' } : {}) }
        } else value = Object.fromEntries(v.kv.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => [l.split('=')[0], l.split('=').slice(1).join('=')]))
        const r = await aws('secretsmanager', 'CreateSecret', { Name: v.name, Description: v.desc || undefined, SecretString: JSON.stringify(value), ...(v.kms ? { KmsKeyId: v.kms } : {}) })
        return `#/secrets/${enc(r.ARN)}`
      }}
      cli={(v) => `aws secretsmanager create-secret --name ${v.name || 'NAME'} --secret-string '{"username":"${v.user || 'admin'}","password":"..."}'`}
    />
  )
}

function SecretPage({ arn }) {
  const notify = useNotify()
  const [value, setValue] = useState(null)
  const [edit, setEdit] = useState('')
  const [fn, setFn] = useState(null)
  const [fns, setFns] = useState([])
  const [days, setDays] = useState('30')
  useEffect(() => { aws('lambda', 'ListFunctions').then((r) => setFns((r.Functions || []).map((f) => ({ value: f.FunctionArn, label: f.FunctionName })))).catch(() => {}) }, [])
  return (
    <DetailPage
      crumbs={crumbs(['Secrets Manager', '#/secrets'], ['Secrets', '#/secrets'], [arn.split(':').pop().replace(/-\w{6}$/, ''), `#/secrets/${enc(arn)}`])}
      help={smNotes}
      load={async () => {
        const d = await aws('secretsmanager', 'DescribeSecret', { SecretId: arn })
        const versions = (await aws('secretsmanager', 'ListSecretVersionIds', { SecretId: arn, IncludeDeprecated: true })).Versions || []
        const pol = await aws('secretsmanager', 'GetResourcePolicy', { SecretId: arn }).then((r) => r.ResourcePolicy).catch(() => null)
        return { ...d, versions, pol }
      }}
      title={(s) => s.Name}
      description={(s) => s.Description}
      actions={(s, reload) => s.DeletedDate && <Button variant="primary" onClick={async () => { try { await aws('secretsmanager', 'RestoreSecret', { SecretId: arn }); notify('success', 'Secret restored.'); reload() } catch (e) { notify('error', errText(e)) } }}>Cancel deletion</Button>}
      summary={(s) => [
        { label: 'Secret ARN', value: s.ARN },
        { label: 'Encryption key', value: s.KmsKeyId || 'aws/secretsmanager' },
        { label: 'Rotation', value: s.RotationEnabled ? `Every ${s.RotationRules?.AutomaticallyAfterDays} days via ${s.RotationLambdaARN?.split(':').pop()}` : 'Disabled' },
        { label: 'Replication', value: (s.ReplicationStatus || []).map((r) => `${r.Region} (${r.Status})`).join(', ') || 'None' },
        { label: 'Status', value: s.DeletedDate ? <Badge color="red">Scheduled for deletion</Badge> : 'Active' },
        { label: 'Last retrieved', value: fmtDate(s.LastAccessedDate) }
      ]}
      remove={() => aws('secretsmanager', 'DeleteSecret', { SecretId: arn, RecoveryWindowInDays: 7 })}
      nameOf={(s) => s.Name}
      afterDelete="#/secrets"
      what="secret"
      deleteWarning="Scheduled for deletion in 7 days; you can restore it until then. Remove replicas first."
      tabs={(s, reload) => [
        {
          id: 'value',
          label: 'Secret value',
          content: (
            <Container header={<Header variant="h2" actions={<SpaceBetween direction="horizontal" size="xs"><Button onClick={async () => { try { const r = await aws('secretsmanager', 'GetSecretValue', { SecretId: arn }); setValue(r); setEdit(r.SecretString || '') } catch (e) { notify('error', errText(e)) } }}>Retrieve secret value</Button>{value && <Button variant="primary" onClick={async () => { try { await aws('secretsmanager', 'PutSecretValue', { SecretId: arn, SecretString: edit }); notify('success', 'New version is AWSCURRENT; the old one is AWSPREVIOUS.'); setValue(null); reload() } catch (e) { notify('error', errText(e)) } }}>Save as new version</Button>}</SpaceBetween>}>Secret value</Header>}>
              {value ? <div className="policy-json"><Textarea value={edit} onChange={({ detail }) => setEdit(detail.value)} rows={5} spellcheck={false} /></div> : <Box color="text-body-secondary">Hidden. Retrieving it is logged in CloudTrail.</Box>}
            </Container>
          )
        },
        { id: 'versions', label: 'Versions', content: <SubTable title="Versions" items={s.versions} trackBy="VersionId" columns={[{ id: 'v', header: 'Version ID', cell: (x) => x.VersionId }, { id: 's', header: 'Staging labels', cell: (x) => (x.VersionStages || []).join(', ') || '(deprecated)' }, { id: 'c', header: 'Created', cell: (x) => fmtDate(x.CreatedDate) }]} /> },
        {
          id: 'rotation',
          label: 'Rotation',
          content: (
            <Container header={<Header variant="h2" description="A Lambda function creates a new password, sets it on the database and updates the secret.">Rotation configuration</Header>}>
              <SpaceBetween size="s">
                <ColumnLayout columns={3}>
                  <FormField label="Rotation function"><Select selectedOption={fn} onChange={({ detail }) => setFn(detail.selectedOption)} options={fns} placeholder="Choose a Lambda function" empty="Create a Lambda function first" /></FormField>
                  <FormField label="Rotate every (days)"><Input value={days} onChange={({ detail }) => setDays(detail.value)} /></FormField>
                  <FormField label="&nbsp;"><Button disabled={!fn} onClick={async () => {
                    try {
                      await aws('lambda', 'AddPermission', { FunctionName: fn.value, StatementId: `secretsmanager-${Date.now() % 100000}`, Action: 'lambda:InvokeFunction', Principal: 'secretsmanager.amazonaws.com' }).catch(() => {})
                      await aws('secretsmanager', 'RotateSecret', { SecretId: arn, RotationLambdaARN: fn.value, RotationRules: { AutomaticallyAfterDays: Number(days) }, RotateImmediately: false })
                      notify('success', `Rotation on: every ${days} days with ${fn.label} (the function now allows secretsmanager.amazonaws.com).`)
                      reload()
                    } catch (e) { notify('error', errText(e)) }
                  }}>Turn on rotation</Button></FormField>
                </ColumnLayout>
                {s.RotationEnabled && <Button onClick={async () => { try { await aws('secretsmanager', 'CancelRotateSecret', { SecretId: arn }); notify('success', 'Rotation turned off.'); reload() } catch (e) { notify('error', errText(e)) } }}>Turn off rotation</Button>}
              </SpaceBetween>
            </Container>
          )
        },
        {
          id: 'replication',
          label: 'Replicate secret',
          content: (
            <SpaceBetween size="l">
              <SubTable title="Replica secrets" items={s.ReplicationStatus || []} trackBy="Region" columns={[{ id: 'r', header: 'Region', cell: (x) => x.Region }, { id: 's', header: 'Status', cell: (x) => <State value={x.Status} /> }, { id: 'x', header: '', cell: (x) => <Button variant="inline-link" onClick={async () => { try { await aws('secretsmanager', 'RemoveRegionsFromReplication', { SecretId: arn, RemoveReplicaRegions: [x.Region] }); reload() } catch (e) { notify('error', errText(e)) } }}>Remove</Button> }]} empty="Not replicated." />
              <Button onClick={async () => { try { await aws('secretsmanager', 'ReplicateSecretToRegions', { SecretId: arn, AddReplicaRegions: [{ Region: 'us-west-2' }] }); notify('success', 'Replicating to us-west-2.'); reload() } catch (e) { notify('error', errText(e)) } }}>Replicate to us-west-2</Button>
            </SpaceBetween>
          )
        },
        { id: 'policy', label: 'Resource permissions', content: <Container><Json value={s.pol ? JSON.parse(s.pol) : 'No resource policy: only principals in this account with IAM permissions can read it.'} /></Container> }
      ]}
    />
  )
}

// ================================================================ PARAMETER STORE
function Parameters() {
  return (
    <ResourceTable
      title="Parameters"
      description="Systems Manager Parameter Store: configuration and SecureString values."
      help={smNotes}
      load={async () => (await aws('ssm', 'DescribeParameters', { MaxResults: 50 })).Parameters || []}
      trackBy="Name"
      nameOf={(p) => p.Name}
      createHref="#/parameters/create"
      createText="Create parameter"
      what="parameter"
      remove={(p) => aws('ssm', 'DeleteParameter', { Name: p.Name })}
      columns={[
        { id: 'n', header: 'Name', cell: (p) => <Link href={`#/parameters/p/${enc(p.Name)}`}>{p.Name}</Link> },
        { id: 't', header: 'Type', cell: (p) => p.Type },
        { id: 'tier', header: 'Tier', cell: (p) => p.Tier || 'Standard' },
        { id: 'v', header: 'Version', cell: (p) => p.Version },
        { id: 'm', header: 'Last modified', cell: (p) => fmtDate(p.LastModifiedDate) }
      ]}
    />
  )
}

function CreateParameter() {
  return (
    <CreateForm
      crumbs={crumbs(['Parameter Store', '#/parameters'], ['Create', '#/parameters/create'])}
      title="Create parameter"
      help={smNotes}
      sections={[{ title: 'Parameter details', fields: [
        { id: 'name', label: 'Name', required: true, placeholder: '/prod/app/api-url', description: 'Use / paths to build a hierarchy (GetParametersByPath).' },
        { id: 'type', label: 'Type', type: 'radio', default: 'String', options: [{ value: 'String', label: 'String' }, { value: 'StringList', label: 'StringList', description: 'Comma-separated.' }, { value: 'SecureString', label: 'SecureString', description: 'Encrypted with KMS.' }] },
        { id: 'value', label: 'Value', required: true, placeholder: 'https://api.example.com' },
        { id: 'tier', label: 'Tier', type: 'radio', default: 'Standard', options: [{ value: 'Standard', label: 'Standard', description: 'Free, up to 4 KB, 10,000 parameters.' }, { value: 'Advanced', label: 'Advanced', description: '8 KB, policies (expiration), paid.' }] }
      ] }]}
      submitText="Create parameter"
      onSubmit={async (v) => {
        await aws('ssm', 'PutParameter', { Name: v.name, Value: v.value, Type: v.type, Tier: v.tier })
        return `#/parameters/p/${enc(v.name)}`
      }}
      cli={(v) => `aws ssm put-parameter --name ${v.name || '/path/name'} --type ${v.type} --value "${v.value || 'VALUE'}"`}
    />
  )
}

function ParameterPage({ name }) {
  const notify = useNotify()
  const [shown, setShown] = useState(null)
  return (
    <DetailPage
      crumbs={crumbs(['Parameter Store', '#/parameters'], [name, `#/parameters/p/${enc(name)}`])}
      help={smNotes}
      load={async () => {
        const p = (await aws('ssm', 'GetParameter', { Name: name })).Parameter
        const hist = (await aws('ssm', 'GetParameterHistory', { Name: name })).Parameters || []
        return { ...p, hist }
      }}
      title={() => name}
      summary={(p) => [
        { label: 'Type', value: p.Type },
        { label: 'Version', value: p.Version },
        { label: 'Value', value: p.Type === 'SecureString' ? (shown ?? <Button variant="inline-link" onClick={async () => { try { setShown((await aws('ssm', 'GetParameter', { Name: name, WithDecryption: true })).Parameter.Value) } catch (e) { notify('error', errText(e)) } }}>Show decrypted value</Button>) : p.Value },
        { label: 'Last modified', value: fmtDate(p.LastModifiedDate) },
        { label: 'ARN', value: p.ARN }
      ]}
      remove={() => aws('ssm', 'DeleteParameter', { Name: name })}
      nameOf={() => name}
      afterDelete="#/parameters"
      what="parameter"
      tabs={(p) => [{ id: 'hist', label: 'History', content: <SubTable title="History" items={p.hist} trackBy="Version" columns={[{ id: 'v', header: 'Version', cell: (h) => h.Version }, { id: 't', header: 'Type', cell: (h) => h.Type }, { id: 'val', header: 'Value', cell: (h) => (h.Type === 'SecureString' ? '(encrypted)' : h.Value) }, { id: 'd', header: 'Modified', cell: (h) => fmtDate(h.LastModifiedDate) }]} /> }]}
    />
  )
}

// ================================================================ registry
const r = (match, render, nav, type, title) => ({ match, render, nav, type, title })
const kms = {
  id: 'kms',
  section: 'Security, identity',
  group: 'Key Management Service',
  nav: [{ text: 'Keys', href: '#/kms' }],
  home: { key: 'kms', name: 'KMS', color: '#DD344C', href: '#/kms' },
  routes: [
    r(/^\/kms$/, () => <Keys />, '#/kms', 'table', 'KMS keys'),
    r(/^\/kms\/create$/, () => <CreateKey />, '#/kms', 'form', 'Create KMS key'),
    r(/^\/kms\/key\/([\w-]+)$/, (m) => <KeyPage id={m[1]} />, '#/kms', 'default', (m) => `KMS key ${m[1].slice(0, 8)}`)
  ],
  tasks: [{ title: 'Encrypt data with your own key', sub: 'With AWS KMS · 3 mins', href: '#/kms/create', check: async () => ((await aws('kms', 'ListAliases')).Aliases || []).some((a) => !a.AliasName.startsWith('alias/aws/')) }]
}
const secretsmanager = {
  id: 'secrets',
  section: 'Security, identity',
  group: 'Secrets Manager',
  nav: [{ text: 'Secrets', href: '#/secrets' }, { text: 'Parameter Store', href: '#/parameters' }],
  home: { key: 'secrets', name: 'SM', color: '#DD344C', href: '#/secrets' },
  routes: [
    r(/^\/secrets$/, () => <Secrets />, '#/secrets', 'table', 'Secrets Manager'),
    r(/^\/secrets\/create$/, () => <CreateSecret />, '#/secrets', 'form', 'Store a new secret'),
    r(/^\/secrets\/(arn.+)$/, (m) => <SecretPage arn={dec(m[1])} />, '#/secrets', 'default', (m) => `Secret ${dec(m[1]).split(':').pop()}`),
    r(/^\/parameters$/, () => <Parameters />, '#/parameters', 'table', 'Parameter Store'),
    r(/^\/parameters\/create$/, () => <CreateParameter />, '#/parameters', 'form', 'Create parameter'),
    r(/^\/parameters\/p\/(.+)$/, (m) => <ParameterPage name={dec(m[1])} />, '#/parameters', 'default', (m) => `Parameter ${dec(m[1])}`)
  ],
  tasks: [{ title: 'Stop hard-coding passwords', sub: 'With Secrets Manager · 3 mins', href: '#/secrets/create', check: async () => ((await aws('secretsmanager', 'ListSecrets')).SecretList || []).some((s) => !s.OwningService) }]
}
export default [kms, secretsmanager]
