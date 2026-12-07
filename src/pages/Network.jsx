import React, { useEffect, useState } from 'react'
import ContentLayout from '@cloudscape-design/components/content-layout'
import Table from '@cloudscape-design/components/table'
import Header from '@cloudscape-design/components/header'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Badge from '@cloudscape-design/components/badge'
import Box from '@cloudscape-design/components/box'
import Popover from '@cloudscape-design/components/popover'
import Button from '@cloudscape-design/components/button'
import { aws, tagName } from '../api.js'
import { useHelp, useNotify } from '../App.jsx'

const notes = (
  <div>
    <h3>Public or private?</h3>
    <p>It is decided by the <b>route table</b>, not by a setting on the subnet.</p>
    <ul>
      <li><b>Public</b>: has a route 0.0.0.0/0 to an <b>internet gateway</b>.</li>
      <li><b>Private</b>: no such route. For outbound internet, route 0.0.0.0/0 to a <b>NAT gateway</b> that sits in a public subnet.</li>
    </ul>
    <h3>Reaching S3 privately</h3>
    <p>A <b>gateway endpoint</b> for S3 or DynamoDB is free and adds a route to the route table.</p>
    <h3>High availability</h3>
    <p>One subnet is one Availability Zone. Use at least two zones.</p>
  </div>
)

import { tableFor, explain } from '../lib/routes.js'
export { tableFor, explain }

export default function Network() {
  const notify = useNotify()
  useHelp('Exam notes: VPC networking', notes)
  const [data, setData] = useState({ vpcs: [], subnets: [], tables: [] })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    ;(async () => {
      try {
        const [v, s, t] = await Promise.all([aws('ec2', 'DescribeVpcs'), aws('ec2', 'DescribeSubnets'), aws('ec2', 'DescribeRouteTables')])
        setData({ vpcs: v.Vpcs, subnets: s.Subnets, tables: t.RouteTables })
      } catch (e) {
        notify('error', e.message)
      }
      setLoading(false)
    })()
  }, [notify])

  return (
    <ContentLayout header={<Header variant="h1" description="Your private networks and the slices inside them." actions={<Button variant="primary" href="#/vpc/create">Create VPC</Button>}>VPCs and subnets</Header>}>
      <SpaceBetween size="l">
        <Table
          loading={loading}
          loadingText="Loading VPCs"
          items={data.vpcs}
          trackBy="VpcId"
          header={<Header counter={`(${data.vpcs.length})`}>VPCs</Header>}
          columnDefinitions={[
            { id: 'name', header: 'Name', cell: (v) => tagName(v.Tags) || '-' },
            { id: 'id', header: 'VPC ID', cell: (v) => v.VpcId },
            { id: 'cidr', header: 'IPv4 CIDR', cell: (v) => v.CidrBlock },
            { id: 'default', header: 'Default VPC', cell: (v) => (v.IsDefault ? 'Yes' : 'No') },
            { id: 'subnets', header: 'Subnets', cell: (v) => data.subnets.filter((s) => s.VpcId === v.VpcId).length }
          ]}
          empty={<Box textAlign="center">No VPCs</Box>}
        />
        <Table
          loading={loading}
          loadingText="Loading subnets"
          items={data.subnets}
          trackBy="SubnetId"
          header={<Header counter={`(${data.subnets.length})`} description="Click a Public or Private label to see the route that decides it.">Subnets</Header>}
          columnDefinitions={[
            { id: 'name', header: 'Name', cell: (s) => tagName(s.Tags) || '-' },
            { id: 'id', header: 'Subnet ID', cell: (s) => s.SubnetId },
            { id: 'vpc', header: 'VPC', cell: (s) => s.VpcId },
            { id: 'az', header: 'Availability Zone', cell: (s) => s.AvailabilityZone },
            { id: 'cidr', header: 'IPv4 CIDR', cell: (s) => s.CidrBlock },
            {
              id: 'kind',
              header: 'Public or private',
              cell: (s) => {
                const e = explain(s, data.tables)
                return (
                  <Popover header={e.kind} content={e.why} triggerType="custom" dismissButton={false}>
                    <span style={{ cursor: 'pointer' }}><Badge color={e.color}>{e.kind}</Badge></span>
                  </Popover>
                )
              }
            }
          ]}
          empty={<Box textAlign="center">No subnets</Box>}
        />
      </SpaceBetween>
    </ContentLayout>
  )
}
