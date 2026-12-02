import React, { useEffect, useState } from 'react'
import Wizard from '@cloudscape-design/components/wizard'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import SpaceBetween from '@cloudscape-design/components/space-between'
import FormField from '@cloudscape-design/components/form-field'
import Input from '@cloudscape-design/components/input'
import Textarea from '@cloudscape-design/components/textarea'
import Tiles from '@cloudscape-design/components/tiles'
import RadioGroup from '@cloudscape-design/components/radio-group'
import Table from '@cloudscape-design/components/table'
import TextFilter from '@cloudscape-design/components/text-filter'
import Box from '@cloudscape-design/components/box'
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs'
import Alert from '@cloudscape-design/components/alert'
import { aws } from '../api.js'
import { go, useHelp, useNotify } from '../App.jsx'
import { roleNotes, trustFor } from './iam.jsx'

const USE_CASES = [
  { value: 'ec2.amazonaws.com', label: 'EC2', description: 'Lets EC2 instances call AWS services for you. An instance profile is created too.' },
  { value: 'lambda.amazonaws.com', label: 'Lambda', description: 'Lets Lambda functions call AWS services for you.' },
  { value: 'ecs-tasks.amazonaws.com', label: 'Elastic Container Service Task', description: 'Lets ECS tasks call AWS services for you.' }
]

const pre = (obj) => <pre style={{ margin: 0, fontSize: 12, whiteSpace: 'pre-wrap' }}>{JSON.stringify(obj, null, 2)}</pre>

export default function CreateRole() {
  const notify = useNotify()
  useHelp('Exam notes: IAM roles', roleNotes)
  const [step, setStep] = useState(0)
  const [kind, setKind] = useState('service')
  const [service, setService] = useState('ec2.amazonaws.com')
  const [account, setAccount] = useState('this')
  const [otherAccount, setOtherAccount] = useState('')
  const [policies, setPolicies] = useState([])
  const [loadingPolicies, setLoadingPolicies] = useState(true)
  const [chosen, setChosen] = useState([])
  const [filter, setFilter] = useState('')
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    aws('iam', 'ListPolicies', { Scope: 'AWS', MaxItems: 1000 })
      .then((r) => setPolicies((r.Policies || []).sort((a, b) => a.PolicyName.localeCompare(b.PolicyName))))
      .catch((e) => notify('error', e.message))
      .finally(() => setLoadingPolicies(false))
  }, [notify])

  const accountId = account === 'this' ? '000000000000' : otherAccount.trim()
  const principal = kind === 'service' ? { Service: service } : { AWS: `arn:aws:iam::${accountId}:root` }
  const trust = trustFor(principal)
  const isEc2 = kind === 'service' && service === 'ec2.amazonaws.com'
  const shown = policies.filter((p) => p.PolicyName.toLowerCase().includes(filter.toLowerCase()))

  function validate(index) {
    const e = {}
    if (index === 0 && kind === 'account' && account === 'other' && !/^\d{12}$/.test(accountId)) e.account = 'Enter a 12-digit account ID.'
    if (index === 2 && !/^[\w+=,.@-]{1,64}$/.test(name)) e.name = 'Use up to 64 letters, numbers or + = , . @ - _'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function create() {
    if (!validate(2)) return
    setBusy(true)
    try {
      await aws('iam', 'CreateRole', { RoleName: name, AssumeRolePolicyDocument: JSON.stringify(trust), ...(desc ? { Description: desc } : {}) })
      for (const p of chosen) await aws('iam', 'AttachRolePolicy', { RoleName: name, PolicyArn: p.Arn })
      if (isEc2) {
        await aws('iam', 'CreateInstanceProfile', { InstanceProfileName: name })
        await aws('iam', 'AddRoleToInstanceProfile', { InstanceProfileName: name, RoleName: name })
      }
      notify('success', `Role ${name} created.${isEc2 ? ' You can pick it in the EC2 launch wizard.' : ''}`)
      go(`/iam/roles/${encodeURIComponent(name)}`)
    } catch (e) {
      setErrors({ name: /EntityAlreadyExists|already exists/i.test(`${e.name} ${e.message}`) ? 'A role with this name already exists.' : e.message })
    }
    setBusy(false)
  }

  const cli = [
    `aws iam create-role --role-name ${name || 'NAME'} --assume-role-policy-document file://trust.json`,
    ...chosen.map((p) => `aws iam attach-role-policy --role-name ${name || 'NAME'} --policy-arn ${p.Arn}`),
    ...(isEc2 ? [`aws iam create-instance-profile --instance-profile-name ${name || 'NAME'}`, `aws iam add-role-to-instance-profile --instance-profile-name ${name || 'NAME'} --role-name ${name || 'NAME'}`] : [])
  ].join('\n')

  return (
    <Wizard
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onNavigate={({ detail }) => {
        if (detail.requestedStepIndex > step && !validate(step)) return
        setStep(detail.requestedStepIndex)
      }}
      onCancel={() => go('/iam/roles')}
      onSubmit={create}
      submitButtonText="Create role"
      i18nStrings={{ stepNumberLabel: (n) => `Step ${n}`, collapsedStepsLabel: (n, t) => `Step ${n} of ${t}`, cancelButton: 'Cancel', previousButton: 'Previous', nextButton: 'Next', optional: 'optional' }}
      steps={[
        {
          title: 'Select trusted entity',
          description: 'Who is allowed to assume this role? This becomes the trust policy.',
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Trusted entity type</Header>}>
                <Tiles
                  value={kind}
                  onChange={({ detail }) => setKind(detail.value)}
                  items={[
                    { value: 'service', label: 'AWS service', description: 'Allow a service like EC2 or Lambda to act in this account.' },
                    { value: 'account', label: 'AWS account', description: 'Allow people or apps in an AWS account to assume it.' }
                  ]}
                />
              </Container>
              {kind === 'service' ? (
                <Container header={<Header variant="h2">Use case</Header>}>
                  <RadioGroup value={service} onChange={({ detail }) => setService(detail.value)} items={USE_CASES} />
                </Container>
              ) : (
                <Container header={<Header variant="h2">An AWS account</Header>}>
                  <SpaceBetween size="m">
                    <RadioGroup
                      value={account}
                      onChange={({ detail }) => setAccount(detail.value)}
                      items={[
                        { value: 'this', label: 'This account (000000000000)' },
                        { value: 'other', label: 'Another AWS account', description: 'A cross-account role: a common SAA answer for access between accounts.' }
                      ]}
                    />
                    {account === 'other' && (
                      <FormField label="Account ID" errorText={errors.account}>
                        <Input value={otherAccount} placeholder="111122223333" onChange={({ detail }) => setOtherAccount(detail.value)} />
                      </FormField>
                    )}
                  </SpaceBetween>
                </Container>
              )}
              <Container header={<Header variant="h2" description="Generated from your choices.">Trust policy</Header>}>{pre(trust)}</Container>
            </SpaceBetween>
          )
        },
        {
          title: 'Add permissions',
          description: 'What may the role do? Pick AWS managed policies. Anything not allowed is denied.',
          content: (
            <Table
              loading={loadingPolicies}
              loadingText="Loading policies"
              items={shown}
              trackBy="Arn"
              selectionType="multi"
              selectedItems={chosen}
              onSelectionChange={({ detail }) => setChosen(detail.selectedItems)}
              filter={<TextFilter filteringText={filter} filteringPlaceholder="Filter policies, e.g. S3" onChange={({ detail }) => setFilter(detail.filteringText)} />}
              header={<Header counter={`(${chosen.length}/${policies.length})`}>Permissions policies</Header>}
              columnDefinitions={[
                { id: 'name', header: 'Policy name', cell: (p) => p.PolicyName },
                { id: 'type', header: 'Type', cell: () => 'AWS managed' },
                { id: 'desc', header: 'Description', cell: (p) => p.Description || '-' }
              ]}
              empty={<Box textAlign="center">No policies match</Box>}
            />
          )
        },
        {
          title: 'Name, review, and create',
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Role details</Header>}>
                <SpaceBetween size="m">
                  <FormField label="Role name" errorText={errors.name}>
                    <Input value={name} placeholder="my-app-role" onChange={({ detail }) => setName(detail.value)} />
                  </FormField>
                  <FormField label="Description" description="Optional">
                    <Textarea value={desc} rows={2} onChange={({ detail }) => setDesc(detail.value)} />
                  </FormField>
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2">Review</Header>}>
                <KeyValuePairs
                  columns={2}
                  items={[
                    { label: 'Trusted entity', value: kind === 'service' ? `AWS service: ${service.replace('.amazonaws.com', '')}` : `AWS account: ${accountId || '-'}` },
                    { label: 'Permissions', value: chosen.length ? chosen.map((p) => p.PolicyName).join(', ') : 'None: the role can do nothing yet' },
                    { label: 'Instance profile', value: isEc2 ? `Yes, ${name || 'same name'}` : 'No (only EC2 needs one)' }
                  ]}
                />
              </Container>
              {!chosen.length && <Alert type="warning">No permissions selected. The role will be denied every action until you attach a policy.</Alert>}
              <Container header={<Header variant="h2" description="The same thing from the command line.">CLI equivalent</Header>}>
                <pre style={{ margin: 0, fontSize: 12, whiteSpace: 'pre-wrap' }}>{cli}</pre>
              </Container>
            </SpaceBetween>
          )
        }
      ]}
    />
  )
}
