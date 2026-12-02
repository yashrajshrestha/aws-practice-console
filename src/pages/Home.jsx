// Console Home: laid out like the real AWS Console Home widgets.
import React, { useCallback, useEffect, useState } from 'react'
import ContentLayout from '@cloudscape-design/components/content-layout'
import Header from '@cloudscape-design/components/header'
import Container from '@cloudscape-design/components/container'
import SpaceBetween from '@cloudscape-design/components/space-between'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import Grid from '@cloudscape-design/components/grid'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Button from '@cloudscape-design/components/button'
import BarChart from '@cloudscape-design/components/bar-chart'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import Spinner from '@cloudscape-design/components/spinner'
import { aws, blog, status } from '../api.js'
import { recentPages } from '../App.jsx'
import REGISTRY from '../services/index.js'

// Rough us-east-1 on-demand prices (USD). For learning only.
const PRICE = { 't3.micro': 0.0104, 'm5.large': 0.096, 'c5.large': 0.085, 'r5.large': 0.126 }
const HOURS = 730
const NAT_HOUR = 0.045
const IPV4_HOUR = 0.005
const EBS_8GB_MONTH = 0.64

const SERVICES = {
  ec2: { name: 'EC2', color: '#ED7100', href: '#/ec2' },
  s3: { name: 'S3', color: '#7AA116', href: '#/s3' },
  vpc: { name: 'VPC', color: '#8C4FFF', href: '#/vpc' },
  iam: { name: 'IAM', color: '#DD344C', href: '#/iam/roles' }
}
for (const s of REGISTRY) if (s.home) SERVICES[s.home.key] = s.home

const TIPS = [
  ['Stopped is not free', 'A stopped EC2 instance has no compute charge, but its EBS disks and Elastic IPs still bill.'],
  ['NAT gateway cost', 'A NAT gateway bills every hour plus per GB. For S3 and DynamoDB traffic, a free gateway endpoint avoids it.'],
  ['Public subnet', 'A subnet is public only because its route table sends 0.0.0.0/0 to an internet gateway.'],
  ['High availability', 'One subnet lives in one Availability Zone. "Highly available" in a question means at least two zones.'],
  ['S3 durability', 'S3 Standard copies data across at least three zones. One Zone-IA does not, so use it only for data you can recreate.'],
  ['Security groups vs NACLs', 'Security groups are stateful and allow-only. NACLs are stateless and can deny, so they need return-traffic rules.'],
  ['Instance roles', 'Give an EC2 app access to S3 with an IAM role on the instance, never with access keys on the disk.']
]

const money = (n) => `$${n.toFixed(2)}`
const safe = async (fn, fallback) => {
  try {
    return await fn()
  } catch {
    return fallback
  }
}

async function loadResources() {
  const [instances, buckets, vpcs, nats, eips, endpoints, roles, policies] = await Promise.all([
    safe(async () => (await aws('ec2', 'DescribeInstances')).Reservations.flatMap((r) => r.Instances), []),
    safe(async () => (await aws('s3', 'ListBuckets')).Buckets || [], []),
    safe(async () => (await aws('ec2', 'DescribeVpcs')).Vpcs || [], []),
    safe(async () => ((await aws('ec2', 'DescribeNatGateways')).NatGateways || []).filter((n) => ['available', 'pending'].includes(n.State)), []),
    safe(async () => (await aws('ec2', 'DescribeAddresses')).Addresses || [], []),
    safe(async () => (await aws('ec2', 'DescribeVpcEndpoints')).VpcEndpoints || [], []),
    safe(async () => (await aws('iam', 'ListRoles')).Roles || [], []),
    safe(async () => (await aws('iam', 'ListPolicies', { Scope: 'Local' })).Policies || [], [])
  ])
  return { instances: instances.filter((i) => i.State?.Name !== 'terminated'), buckets, vpcs, nats, eips, endpoints, roles, policies }
}

// Monthly cost per service, named the way Cost Explorer names them.
function costByService(d) {
  const running = d.instances.filter((i) => i.State?.Name === 'running')
  const publicIps = running.filter((i) => i.PublicIpAddress).length + d.eips.filter((e) => !e.InstanceId).length
  return [
    { service: 'EC2 - Instances', cost: running.reduce((s, i) => s + (PRICE[i.InstanceType] ?? 0.05) * HOURS, 0), why: `${running.length} running` },
    { service: 'EC2 - Other', cost: d.instances.length * EBS_8GB_MONTH, why: `${d.instances.length} EBS disks` },
    { service: 'VPC', cost: (d.nats.length * NAT_HOUR + publicIps * IPV4_HOUR) * HOURS, why: `${d.nats.length} NAT, ${publicIps} public IPv4` },
    { service: 'S3', cost: 0, why: `${d.buckets.length} buckets, almost empty` }
  ]
    .filter((c) => c.cost > 0 || c.service === 'S3')
    .sort((a, b) => b.cost - a.cost)
}

function ServiceIcon({ id }) {
  const s = SERVICES[id]
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28, borderRadius: 4, background: s.color, color: '#fff', fontSize: 10, fontWeight: 700 }}>
      {s.name}
    </span>
  )
}

function RecentlyVisited() {
  const ids = []
  for (const r of recentPages()) {
    const id = r.path.split('/')[1]
    if (SERVICES[id] && !ids.includes(id)) ids.push(id)
  }
  return (
    <Container fitHeight header={<Header variant="h2">Recently visited</Header>} footer={<Box textAlign="center"><Link href="#/ec2">View all services</Link></Box>}>
      {ids.length ? (
        <SpaceBetween size="s">
          {ids.map((id) => (
            <SpaceBetween key={id} direction="horizontal" size="xs" alignItems="center">
              <ServiceIcon id={id} />
              <Link href={SERVICES[id].href}>{SERVICES[id].name}</Link>
            </SpaceBetween>
          ))}
        </SpaceBetween>
      ) : (
        <Box color="text-body-secondary">No recently visited services. Open EC2, S3, VPC or IAM from the menu.</Box>
      )}
    </Container>
  )
}

function Welcome() {
  const item = (title, text, href) => (
    <div>
      <Link external href={href} fontSize="heading-s">{title}</Link>
      <Box color="text-body-secondary" fontSize="body-s">{text}</Box>
    </div>
  )
  return (
    <Container fitHeight header={<Header variant="h2">Welcome to AWS</Header>}>
      <SpaceBetween size="m">
        {item('Getting started with AWS', 'Learn the basics and find useful guides.', 'https://aws.amazon.com/getting-started/')}
        {item('Training and certification', 'Learn from AWS experts and prepare for the SAA exam.', 'https://aws.amazon.com/training/')}
        {item("What's new with AWS?", 'Discover new AWS services, features and Regions.', 'https://aws.amazon.com/new/')}
      </SpaceBetween>
    </Container>
  )
}

function Health({ emu }) {
  const n = (label, value) => (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <Box fontSize="display-l" fontWeight="light">{value}</Box>
    </div>
  )
  return (
    <Container fitHeight header={<Header variant="h2" description="Past 7 days">AWS Health</Header>}>
      <SpaceBetween size="m">
        <ColumnLayout columns={3} variant="text-grid">
          {n('Open issues', 0)}
          {n('Scheduled changes', 0)}
          {n('Other notifications', 0)}
        </ColumnLayout>
        <div>
          <Box variant="awsui-key-label">Local emulator</Box>
          {emu ? <StatusIndicator type={emu.ok ? 'success' : 'error'}>{emu.ok ? 'Running · account 000000000000' : 'Offline'}</StatusIndicator> : <StatusIndicator type="loading">Checking</StatusIndicator>}
        </div>
      </SpaceBetween>
    </Container>
  )
}

function CostAndUsage({ d }) {
  const rows = d ? costByService(d) : []
  const month = rows.reduce((s, r) => s + r.cost, 0)
  const now = new Date()
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const toDate = (month * now.getDate()) / daysInMonth
  const max = Math.max(1, ...rows.map((r) => r.cost))

  return (
    <Container
      fitHeight
      header={
        <Header variant="h2" description="Estimated from the resources in your emulator, as if they ran on real AWS. You pay $0 here.">
          Cost and usage
        </Header>
      }
    >
      {!d ? (
        <Spinner />
      ) : (
        <SpaceBetween size="l">
          <ColumnLayout columns={3} variant="text-grid">
            <div>
              <Box variant="awsui-key-label">Current month costs</Box>
              <Box fontSize="display-l" fontWeight="light">{money(toDate)}</Box>
            </div>
            <div>
              <Box variant="awsui-key-label">Forecasted month end costs</Box>
              <Box fontSize="display-l" fontWeight="light">{money(month)}</Box>
            </div>
            <div>
              <Box variant="awsui-key-label">Your real bill here</Box>
              <Box fontSize="display-l" fontWeight="light" color="text-status-success">$0.00</Box>
            </div>
          </ColumnLayout>
          <BarChart
            series={[{ title: 'Forecast per month', type: 'bar', data: rows.map((r) => ({ x: r.service, y: Number(r.cost.toFixed(2)) })), valueFormatter: money }]}
            xDomain={rows.map((r) => r.service)}
            yDomain={[0, Math.ceil(max * 1.1)]}
            xTitle="Service"
            yTitle="Cost (USD)"
            height={180}
            hideFilter
            hideLegend
            horizontalBars
            ariaLabel="Cost by service"
            empty={<Box textAlign="center" color="inherit">No costs yet</Box>}
          />
          <div>
            <Box variant="h3" padding={{ bottom: 'xs' }}>Top costs for current month</Box>
            {rows.map((r) => (
              <ColumnLayout key={r.service} columns={3} borders="horizontal">
                <Box>{r.service}</Box>
                <Box color="text-body-secondary" fontSize="body-s">{r.why}</Box>
                <Box textAlign="right">{money(r.cost)}</Box>
              </ColumnLayout>
            ))}
          </div>
        </SpaceBetween>
      )}
    </Container>
  )
}

function BuildASolution({ d }) {
  const tasks = [
    ['Launch a virtual machine', 'With EC2 · 2-3 mins', !!d?.instances.length, '#/ec2/launch'],
    ['Store files in the cloud', 'With S3 · 1 min', !!d?.buckets.length, '#/s3'],
    ['Build your own network', 'With VPC · 3 mins', !!d?.vpcs.some((v) => !v.IsDefault), '#/vpc/create'],
    ['Give private subnets internet', 'With a NAT gateway', !!d?.nats.length, '#/vpc/create'],
    ['Reach S3 privately', 'With a gateway endpoint', !!d?.endpoints.some((e) => e.VpcEndpointType === 'Gateway'), '#/vpc/create'],
    ['Give an app permissions', 'With an IAM role · 2 mins', !!d?.roles.length, '#/iam/roles/create'],
    ['Write a least-privilege policy', 'With the IAM policy editor · 5 mins', !!d?.policies.length, '#/iam/policies/create']
  ]
  const [extra, setExtra] = useState({})
  const registryTasks = REGISTRY.flatMap((s) => s.tasks || [])
  useEffect(() => {
    for (const t of registryTasks) t.check?.().then((ok) => setExtra((x) => ({ ...x, [t.title]: ok }))).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d])
  for (const t of registryTasks) tasks.push([t.title, t.sub, !!extra[t.title], t.href])
  return (
    <Container fitHeight header={<Header variant="h2" description="Start building with simple wizards.">Build a solution</Header>}>
      <SpaceBetween size="s">
        {tasks.map(([title, sub, done, href]) => (
          <div key={title}>
            <SpaceBetween direction="horizontal" size="xs">
              <Link href={href}>{title}</Link>
              {done && <StatusIndicator type="success">Done</StatusIndicator>}
            </SpaceBetween>
            <Box color="text-body-secondary" fontSize="body-s">{sub}</Box>
          </div>
        ))}
      </SpaceBetween>
    </Container>
  )
}

function BlogPosts() {
  const [posts, setPosts] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    blog().then(setPosts).catch((e) => setError(e.message))
  }, [])
  return (
    <Container
      fitHeight
      header={<Header variant="h2" description="From the AWS News Blog">Latest AWS blog posts</Header>}
      footer={<Box textAlign="center"><Link external href="https://aws.amazon.com/blogs/aws/">See all AWS blog posts</Link></Box>}
    >
      {error ? (
        <StatusIndicator type="warning">{error}</StatusIndicator>
      ) : !posts ? (
        <Spinner />
      ) : (
        <SpaceBetween size="m">
          {posts.slice(0, 5).map((p) => (
            <div key={p.link}>
              <Link external href={p.link} fontSize="heading-xs">{p.title}</Link>
              <Box color="text-body-secondary" fontSize="body-s">{p.date ? new Date(p.date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : ''}</Box>
            </div>
          ))}
        </SpaceBetween>
      )}
    </Container>
  )
}

function ExploreAws() {
  const [tip, setTip] = useState(() => Math.floor(Math.random() * TIPS.length))
  return (
    <Container
      fitHeight
      header={<Header variant="h2" actions={<Button iconName="angle-right" variant="icon" ariaLabel="Next tip" onClick={() => setTip((t) => (t + 1) % TIPS.length)} />}>Explore AWS: SAA tip</Header>}
    >
      <Box variant="h4">{TIPS[tip][0]}</Box>
      <Box variant="p">{TIPS[tip][1]}</Box>
    </Container>
  )
}

export default function Home() {
  const [d, setD] = useState(null)
  const [emu, setEmu] = useState(null)

  const refresh = useCallback(() => {
    setD(null)
    loadResources().then(setD)
    status().then(setEmu)
  }, [])
  useEffect(refresh, [refresh])

  const third = { colspan: { default: 12, m: 4 } }
  const twoThirds = { colspan: { default: 12, m: 8 } }

  return (
    <ContentLayout
      header={
        <Header variant="h1" actions={<Button iconName="refresh" onClick={refresh}>Refresh</Button>}>
          Console Home
        </Header>
      }
    >
      <Grid gridDefinition={[third, third, third, twoThirds, third, twoThirds, third]}>
        <RecentlyVisited />
        <Welcome />
        <Health emu={emu} />
        <CostAndUsage d={d} />
        <BuildASolution d={d} />
        <BlogPosts />
        <ExploreAws />
      </Grid>
    </ContentLayout>
  )
}
