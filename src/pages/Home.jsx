import React, { useEffect, useState } from 'react'
import ContentLayout from '@cloudscape-design/components/content-layout'
import Header from '@cloudscape-design/components/header'
import Container from '@cloudscape-design/components/container'
import SpaceBetween from '@cloudscape-design/components/space-between'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import Alert from '@cloudscape-design/components/alert'
import Box from '@cloudscape-design/components/box'
import Link from '@cloudscape-design/components/link'
import Button from '@cloudscape-design/components/button'
import { aws } from '../api.js'

const count = async (fn) => {
  try {
    return await fn()
  } catch {
    return '-'
  }
}

export default function Home() {
  const [n, setN] = useState({})

  useEffect(() => {
    Promise.all([
      count(async () => (await aws('ec2', 'DescribeInstances')).Reservations.flatMap((r) => r.Instances).filter((i) => i.State?.Name !== 'terminated').length),
      count(async () => (await aws('s3', 'ListBuckets')).Buckets?.length ?? 0),
      count(async () => (await aws('ec2', 'DescribeVpcs')).Vpcs.length),
      count(async () => (await aws('ec2', 'DescribeSubnets')).Subnets.length)
    ]).then(([instances, buckets, vpcs, subnets]) => setN({ instances, buckets, vpcs, subnets }))
  }, [])

  const tile = (label, value, href) => (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <Link href={href} fontSize="display-l">{value ?? '…'}</Link>
    </div>
  )

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Practise AWS screens and choices for free. Everything here lives in the emulator on this laptop." actions={<Button variant="primary" href="#/ec2/launch">Launch instance</Button>}>
          Console home
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Alert type="info" header="This is a practice console, not AWS">
          Nothing here costs money or touches a real account. Servers are records only: you can create, stop and
          terminate them, but you cannot log in to them. Restarting the emulator clears everything.
        </Alert>

        <Container header={<Header variant="h2">Your resources</Header>}>
          <ColumnLayout columns={4} variant="text-grid">
            {tile('EC2 instances', n.instances, '#/ec2')}
            {tile('S3 buckets', n.buckets, '#/s3')}
            {tile('VPCs', n.vpcs, '#/vpc')}
            {tile('Subnets', n.subnets, '#/vpc')}
          </ColumnLayout>
        </Container>

        <Container header={<Header variant="h2">Practice tasks</Header>}>
          <SpaceBetween size="s">
            <Box><Link href="#/ec2/launch">1. Launch an EC2 instance</Link> : pick an image, a size, a subnet and a role.</Box>
            <Box><Link href="#/s3">2. Create an S3 bucket</Link> : turn on versioning and upload a file.</Box>
            <Box><Link href="#/vpc">3. Read a network</Link> : see why a subnet is public or private.</Box>
            <Box color="text-body-secondary">Open the "Exam notes" panel on the right of each page for the SAA reasoning.</Box>
          </SpaceBetween>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  )
}
