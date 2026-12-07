// Route-table helpers shared by the VPC pages, EC2 instance page and the Lambda VPC check.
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
