import React, { useEffect, useMemo, useState } from 'react'
import Wizard from '@cloudscape-design/components/wizard'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import FormField from '@cloudscape-design/components/form-field'
import Input from '@cloudscape-design/components/input'
import Select from '@cloudscape-design/components/select'
import Tiles from '@cloudscape-design/components/tiles'
import Toggle from '@cloudscape-design/components/toggle'
import Textarea from '@cloudscape-design/components/textarea'
import Alert from '@cloudscape-design/components/alert'
import Button from '@cloudscape-design/components/button'
import Box from '@cloudscape-design/components/box'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import SpaceBetween from '@cloudscape-design/components/space-between'
import { aws, tagName } from '../api.js'
import { go, useHelp, useNotify } from '../App.jsx'

const TYPES = [
  { value: 't3.micro', label: 't3.micro', description: 'Burstable. 2 vCPU, 1 GiB. Small sites, dev and test.' },
  { value: 'm5.large', label: 'm5.large', description: 'General purpose. 2 vCPU, 8 GiB. Balanced apps.' },
  { value: 'c5.large', label: 'c5.large', description: 'Compute optimized. 2 vCPU, 4 GiB. Batch jobs, encoding.' },
  { value: 'r5.large', label: 'r5.large', description: 'Memory optimized. 2 vCPU, 16 GiB. Caches, databases.' }
]

const ROLE = 'practice-ec2-s3-read'
const TRUST = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'ec2.amazonaws.com' }, Action: 'sts:AssumeRole' }] }
const S3_READ = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: ['s3:GetObject', 's3:ListBucket'], Resource: '*' }] }

const HELP = [
  {
    title: 'Exam notes: name and image',
    body: (
      <div>
        <p>An <b>AMI</b> (machine image) is the template for the server's disk: the operating system plus anything pre-installed.</p>
        <p>AMIs are <b>regional</b>. To use one in another region, copy it there.</p>
        <p>A <b>golden AMI</b> with your software baked in makes new servers start faster than installing at boot.</p>
      </div>
    )
  },
  {
    title: 'Exam notes: instance type',
    body: (
      <div>
        <p>The first letter is the family:</p>
        <ul>
          <li><b>T</b>: burstable, cheap, for spiky low use</li>
          <li><b>M</b>: general purpose</li>
          <li><b>C</b>: compute (CPU) heavy</li>
          <li><b>R</b>: memory (RAM) heavy</li>
        </ul>
        <p>How you pay is a separate choice: On-Demand, Savings Plans or Reserved for steady use, Spot for work that can be interrupted.</p>
      </div>
    )
  },
  {
    title: 'Exam notes: network',
    body: (
      <div>
        <p>A subnet lives in <b>one Availability Zone</b>. For high availability, spread instances across subnets in different zones.</p>
        <p><b>Public subnet</b> = its route table has a route to an internet gateway. <b>Private subnet</b> = no such route.</p>
        <p>A <b>security group</b> is a firewall on the instance. It is stateful and has allow rules only. To block one IP, use a network ACL.</p>
      </div>
    )
  },
  {
    title: 'Exam notes: permissions',
    body: (
      <div>
        <p>Never store access keys on a server. Attach an <b>IAM role</b> through an instance profile.</p>
        <p>The role gives the instance <b>temporary credentials</b> that AWS rotates for you.</p>
        <p>"EC2 needs to read S3, most secure way" is almost always: <b>IAM role</b>.</p>
      </div>
    )
  },
  {
    title: 'Exam notes: review',
    body: (
      <div>
        <p>Everything the wizard does is one API call: <b>RunInstances</b>. The command shown is the same thing in the AWS CLI.</p>
        <p>Teams usually put this in a <b>launch template</b>, so an Auto Scaling group can repeat it.</p>
      </div>
    )
  }
]

const Pair = ({ label, children }) => (
  <div>
    <Box variant="awsui-key-label">{label}</Box>
    <div>{children || '-'}</div>
  </div>
)

export default function LaunchInstance() {
  const notify = useNotify()
  const [step, setStep] = useState(0)
  useHelp(HELP[step].title, HELP[step].body)

  const [name, setName] = useState('')
  const [images, setImages] = useState([])
  const [image, setImage] = useState(null)
  const [type, setType] = useState('t3.micro')
  const [vpcs, setVpcs] = useState([])
  const [subnets, setSubnets] = useState([])
  const [groups, setGroups] = useState([])
  const [vpc, setVpc] = useState(null)
  const [subnet, setSubnet] = useState(null)
  const [group, setGroup] = useState(null)
  const [publicIp, setPublicIp] = useState(null) // null = follow the subnet's setting
  const [profiles, setProfiles] = useState([])
  const [profile, setProfile] = useState({ label: 'No role', value: '' })
  const [keyPairs, setKeyPairs] = useState([])
  const [keyPair, setKeyPair] = useState({ label: 'No key pair', value: '' })
  const [userData, setUserData] = useState('')
  const [real, setReal] = useState(true) // tag ec2-runner=on so the EC2 runner boots it on this laptop
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    aws('ec2', 'DescribeKeyPairs').then((r) => setKeyPairs((r.KeyPairs || []).map((k) => ({ label: k.KeyName, value: k.KeyName, description: k.KeyType })))).catch(() => {})
  }, [])

  async function loadProfiles() {
    const res = await aws('iam', 'ListInstanceProfiles').catch(() => ({ InstanceProfiles: [] }))
    const list = (res.InstanceProfiles || []).map((p) => ({ label: p.InstanceProfileName, value: p.InstanceProfileName, description: p.Roles?.[0]?.RoleName ? `Role: ${p.Roles[0].RoleName}` : 'No role attached' }))
    setProfiles(list)
    return list
  }

  useEffect(() => {
    ;(async () => {
      try {
        const [latest, all, v, s, g] = await Promise.all([
          aws('ssm', 'GetParameter', { Name: '/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64' }).catch(() => null),
          aws('ec2', 'DescribeImages', { Owners: ['amazon'] }).catch(() => ({ Images: [] })),
          aws('ec2', 'DescribeVpcs'),
          aws('ec2', 'DescribeSubnets'),
          aws('ec2', 'DescribeSecurityGroups')
        ])
        const options = []
        if (latest?.Parameter?.Value) options.push({ label: 'Amazon Linux 2023', value: latest.Parameter.Value, description: `${latest.Parameter.Value} · latest, from Systems Manager` })
        // Opened from AMIs → "Launch instance from AMI": put that image first.
        const wanted = new URLSearchParams(window.location.hash.split('?')[1] || '').get('ami')
        const picked = (all.Images || []).find((i) => i.ImageId === wanted)
        if (picked) options.unshift({ label: picked.Name || picked.ImageId, value: picked.ImageId, description: `${picked.ImageId} · chosen from AMIs` })
        for (const img of (all.Images || []).slice(0, 4)) {
          if (!options.some((o) => o.value === img.ImageId)) options.push({ label: img.Name || img.ImageId, value: img.ImageId, description: img.ImageId })
        }
        setImages(options)
        setImage(options[0] || null)

        const vpcOptions = v.Vpcs.map((x) => ({ label: `${tagName(x.Tags) || x.VpcId}${x.IsDefault ? ' (default)' : ''}`, value: x.VpcId, description: `${x.VpcId} · ${x.CidrBlock}` }))
        setVpcs(vpcOptions)
        setSubnets(s.Subnets)
        setGroups(g.SecurityGroups)
        setVpc(vpcOptions.find((o) => o.label.includes('(default)')) || vpcOptions[0] || null)
        await loadProfiles()
      } catch (e) {
        notify('error', e.message)
      }
    })()
  }, [notify])

  const subnetOptions = useMemo(
    () => subnets.filter((s) => s.VpcId === vpc?.value).map((s) => ({
      label: `${tagName(s.Tags) || s.SubnetId} · ${s.AvailabilityZone}`,
      value: s.SubnetId,
      description: `${s.CidrBlock} · auto-assign public IP: ${s.MapPublicIpOnLaunch ? 'on' : 'off'}`,
      auto: !!s.MapPublicIpOnLaunch
    })),
    [subnets, vpc]
  )
  const groupOptions = useMemo(
    () => groups.filter((g) => g.VpcId === vpc?.value).map((g) => ({ label: g.GroupName, value: g.GroupId, description: `${g.GroupId} · ${g.Description || ''}` })),
    [groups, vpc]
  )

  // When the VPC changes, pick its first subnet and security group.
  useEffect(() => {
    setSubnet(subnetOptions[0] || null)
    setGroup(groupOptions[0] || null)
    setPublicIp(null)
  }, [vpc, subnetOptions.length, groupOptions.length])

  const wantsPublicIp = publicIp ?? subnet?.auto ?? false

  async function createRole() {
    setBusy(true)
    try {
      const ignoreExists = (e) => {
        if (!/EntityAlreadyExists|already exists|LimitExceeded/i.test(`${e.name} ${e.message}`)) throw e
      }
      await aws('iam', 'CreateRole', { RoleName: ROLE, AssumeRolePolicyDocument: JSON.stringify(TRUST), Description: 'Lets EC2 read S3' }).catch(ignoreExists)
      await aws('iam', 'PutRolePolicy', { RoleName: ROLE, PolicyName: 's3-read', PolicyDocument: JSON.stringify(S3_READ) })
      await aws('iam', 'CreateInstanceProfile', { InstanceProfileName: ROLE }).catch(ignoreExists)
      await aws('iam', 'AddRoleToInstanceProfile', { InstanceProfileName: ROLE, RoleName: ROLE }).catch(ignoreExists)
      const list = await loadProfiles()
      setProfile(list.find((p) => p.value === ROLE) || profile)
      notify('success', `Role ${ROLE} is ready and selected.`)
    } catch (e) {
      notify('error', e.message)
    }
    setBusy(false)
  }

  const input = useMemo(() => {
    const base = { ImageId: image?.value, InstanceType: type, MinCount: 1, MaxCount: 1 }
    if (publicIp === null) {
      base.SubnetId = subnet?.value
      base.SecurityGroupIds = group ? [group.value] : []
    } else {
      base.NetworkInterfaces = [{ DeviceIndex: 0, SubnetId: subnet?.value, Groups: group ? [group.value] : [], AssociatePublicIpAddress: publicIp }]
    }
    if (profile.value) base.IamInstanceProfile = { Name: profile.value }
    if (keyPair.value) base.KeyName = keyPair.value
    if (userData.trim()) base.UserData = btoa(unescape(encodeURIComponent(userData)))
    const tags = [...(name.trim() ? [{ Key: 'Name', Value: name.trim() }] : []), ...(real ? [{ Key: 'ec2-runner', Value: 'on' }] : [])]
    if (tags.length) base.TagSpecifications = [{ ResourceType: 'instance', Tags: tags }]
    return base
  }, [image, type, subnet, group, publicIp, profile, name, keyPair, userData, real])

  const cli = [
    'aws ec2 run-instances',
    `  --image-id ${image?.value || '<image>'}`,
    `  --instance-type ${type}`,
    publicIp === null
      ? `  --subnet-id ${subnet?.value || '<subnet>'} --security-group-ids ${group?.value || '<group>'}`
      : `  --network-interfaces 'DeviceIndex=0,SubnetId=${subnet?.value},Groups=${group?.value},AssociatePublicIpAddress=${publicIp}'`,
    profile.value ? `  --iam-instance-profile Name=${profile.value}` : null,
    keyPair.value ? `  --key-name ${keyPair.value}` : null,
    userData.trim() ? '  --user-data file://user-data.sh' : null,
    name.trim() || real ? `  --tag-specifications 'ResourceType=instance,Tags=[${[name.trim() ? `{Key=Name,Value=${name.trim()}}` : '', real ? '{Key=ec2-runner,Value=on}' : ''].filter(Boolean).join(',')}]'` : null
  ].filter(Boolean).join(' \\\n')

  function check(index) {
    if (index === 0 && !image) return 'Choose a machine image.'
    if (index === 2 && (!subnet || !group)) return 'Choose a subnet and a security group.'
    return ''
  }

  async function launch() {
    setBusy(true)
    try {
      const res = await aws('ec2', 'RunInstances', input)
      notify('success', `Launched ${res.Instances?.[0]?.InstanceId}${name.trim() ? ` (${name.trim()})` : ''}.`)
      go('/ec2')
    } catch (e) {
      setError(e.message)
    }
    setBusy(false)
  }

  return (
    <Wizard
      i18nStrings={{
        stepNumberLabel: (n) => `Step ${n}`,
        collapsedStepsLabel: (n, total) => `Step ${n} of ${total}`,
        skipToButtonLabel: (s) => `Skip to ${s.title}`,
        navigationAriaLabel: 'Steps',
        cancelButton: 'Cancel',
        previousButton: 'Previous',
        nextButton: 'Next',
        optional: 'optional'
      }}
      submitButtonText="Launch instance"
      isLoadingNextStep={busy}
      activeStepIndex={step}
      onCancel={() => go('/ec2')}
      onSubmit={launch}
      onNavigate={({ detail }) => {
        const problem = detail.requestedStepIndex > step ? check(step) : ''
        setError(problem)
        if (!problem) setStep(detail.requestedStepIndex)
      }}
      steps={[
        {
          title: 'Name and image',
          description: 'What the server is called and what it runs.',
          errorText: step === 0 ? error : undefined,
          content: (
            <Container header={<Header variant="h2">Name and machine image</Header>}>
              <SpaceBetween size="l">
                <FormField label="Name" description="Saved as the Name tag. Tags help you find and bill resources." constraintText="Optional, but always name things.">
                  <Input value={name} placeholder="web-server-1" onChange={({ detail }) => setName(detail.value)} />
                </FormField>
                <FormField label="Machine image (AMI)" description="The template for the server's disk.">
                  <Select selectedOption={image} options={images} onChange={({ detail }) => setImage(detail.selectedOption)} placeholder="Choose an image" empty="No images found" />
                </FormField>
              </SpaceBetween>
            </Container>
          )
        },
        {
          title: 'Instance type',
          description: 'How much CPU and memory.',
          content: (
            <Container header={<Header variant="h2">Instance type</Header>}>
              <SpaceBetween size="l">
                <Tiles columns={2} value={type} items={TYPES} onChange={({ detail }) => setType(detail.value)} />
                <Alert type="info" header="Exam tip">
                  Match the family to the bottleneck: CPU-bound work wants C, memory-bound wants R, mixed wants M, and small spiky work wants T.
                </Alert>
              </SpaceBetween>
            </Container>
          )
        },
        {
          title: 'Network',
          description: 'Where the server sits and what can reach it.',
          errorText: step === 2 ? error : undefined,
          content: (
            <Container header={<Header variant="h2">Network settings</Header>}>
              <SpaceBetween size="l">
                <FormField label="VPC" description="Your private network in AWS.">
                  <Select selectedOption={vpc} options={vpcs} onChange={({ detail }) => setVpc(detail.selectedOption)} placeholder="Choose a VPC" />
                </FormField>
                <FormField label="Subnet" description="One slice of the VPC, in one Availability Zone.">
                  <Select selectedOption={subnet} options={subnetOptions} onChange={({ detail }) => { setSubnet(detail.selectedOption); setPublicIp(null) }} placeholder="Choose a subnet" empty="This VPC has no subnets" />
                </FormField>
                <FormField label="Auto-assign public IP" description="A public IP only works if the subnet also routes to an internet gateway.">
                  <Toggle checked={wantsPublicIp} onChange={({ detail }) => setPublicIp(detail.checked)}>{wantsPublicIp ? 'Enabled' : 'Disabled'}</Toggle>
                </FormField>
                <FormField label="Security group" description="The firewall around this instance.">
                  <Select selectedOption={group} options={groupOptions} onChange={({ detail }) => setGroup(detail.selectedOption)} placeholder="Choose a security group" empty="This VPC has no security groups" />
                </FormField>
                <FormField label="Key pair (login)" description="Its public key is put on the server so you can SSH in with the matching private key. Import your own public key under EC2 → Key pairs.">
                  <Select selectedOption={keyPair} options={[{ label: 'No key pair', value: '' }, ...keyPairs]} onChange={({ detail }) => setKeyPair(detail.selectedOption)} empty="No key pairs yet" />
                </FormField>
                {wantsPublicIp && (
                  <Alert type="warning" header="This server would be reachable from the internet">
                    Web servers behind a load balancer, app servers and databases normally go in private subnets with no public IP.
                  </Alert>
                )}
              </SpaceBetween>
            </Container>
          )
        },
        {
          title: 'Permissions',
          description: 'What the server is allowed to do in AWS.',
          isOptional: true,
          content: (
            <Container header={<Header variant="h2">IAM instance profile</Header>}>
              <SpaceBetween size="l">
                <FormField label="IAM role" description="Gives the server temporary credentials. No access keys on disk.">
                  <Select selectedOption={profile} options={[{ label: 'No role', value: '' }, ...profiles]} onChange={({ detail }) => setProfile(detail.selectedOption)} />
                </FormField>
                <Box>
                  <Button loading={busy} onClick={createRole}>Create an S3 read-only role for me</Button>
                  <Box color="text-body-secondary" fontSize="body-s" padding={{ top: 'xs' }}>
                    Makes the role "{ROLE}" (trusts EC2, may read S3) and selects it.
                  </Box>
                </Box>
                <Alert type="info" header="Exam tip">
                  "An application on EC2 must read S3 without long-term credentials" → attach an IAM role.
                </Alert>
                <FormField label="User data" description="A script (#!/bin/bash) or #cloud-config that runs once, as root, on first boot." constraintText="Runs for real when the instance runs on this laptop.">
                  <Textarea rows={6} value={userData} placeholder={'#!/bin/bash\ndnf install -y httpd || apt-get install -y apache2\necho "hello from $(hostname)" > /var/www/html/index.html'} onChange={({ detail }) => setUserData(detail.value)} />
                </FormField>
                <FormField label="Run on this laptop" description="Boots a real Linux container for this instance (EC2 runner): SSH, user data, metadata service and security group rules all work. Adds the tag ec2-runner = on.">
                  <Toggle checked={real} onChange={({ detail }) => setReal(detail.checked)}>{real ? 'Run it for real' : 'Settings only (emulator)'}</Toggle>
                </FormField>
              </SpaceBetween>
            </Container>
          )
        },
        {
          title: 'Review and launch',
          errorText: step === 4 ? error : undefined,
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Summary</Header>}>
                <ColumnLayout columns={3} variant="text-grid">
                  <Pair label="Name">{name.trim()}</Pair>
                  <Pair label="Image">{image?.label}</Pair>
                  <Pair label="Instance type">{type}</Pair>
                  <Pair label="VPC">{vpc?.label}</Pair>
                  <Pair label="Subnet">{subnet?.label}</Pair>
                  <Pair label="Public IP">{wantsPublicIp ? 'Yes' : 'No'}</Pair>
                  <Pair label="Security group">{group?.label}</Pair>
                  <Pair label="IAM role">{profile.value || 'None'}</Pair>
                  <Pair label="Key pair">{keyPair.value || 'None'}</Pair>
                  <Pair label="User data">{userData.trim() ? `${userData.trim().split('\n').length} lines` : 'None'}</Pair>
                  <Pair label="Runs on this laptop">{real ? 'Yes (EC2 runner)' : 'No'}</Pair>
                </ColumnLayout>
              </Container>
              <Container header={<Header variant="h2" description="The wizard sends exactly this. Try it in a terminal next time.">Same thing as a command</Header>}>
                <Box variant="code"><pre style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{cli}</pre></Box>
              </Container>
            </SpaceBetween>
          )
        }
      ]}
    />
  )
}
