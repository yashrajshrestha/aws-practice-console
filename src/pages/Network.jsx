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

// The route table for a subnet: its own association, or the VPC's main table.
export function tableFor(subnet, tables) {
  return (
    tables.find((t) => t.Associations?.some((a) => a.SubnetId === subnet.SubnetId)) ||
    tables.find((t) => t.VpcId === subnet.VpcId && t.Associations?.some((a) => a.Main))
  )
}

export function explain(subnet, tables) {
  const table = tableFor(subnet, tables)
  const routes = table?.Routes || []
  const igw = routes.find((r) => r.GatewayId?.startsWith('igw-'))
  const nat = routes.find((r) => r.NatGatewayId)
  const s3 = routes.some((r) => r.GatewayId?.startsWith('vpce-')) ? ' It also has a route to an S3 gateway endpoint.' : ''
  if (igw) return { kind: 'Public', color: 'green', why: `Route table ${table.RouteTableId} sends ${igw.DestinationCidrBlock} to internet gateway ${igw.GatewayId}.${s3}` }
  if (nat) return { kind: 'Private (NAT)', color: 'blue', why: `Route table ${table.RouteTableId} sends ${nat.DestinationCidrBlock} to NAT gateway ${nat.NatGatewayId}: outbound only.${s3}` }
  return { kind: 'Private', color: 'grey', why: table ? `Route table ${table.RouteTableId} has no route to an internet gateway.${s3}` : 'No route table found.' }
}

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
