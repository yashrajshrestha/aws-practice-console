// Works out what a VPC-attached Lambda function could reach on real AWS (internet, S3, DynamoDB,
// other AWS APIs, RDS) from route tables, NAT gateways, VPC endpoints and security groups.
// Plain JavaScript (no React) so it can also be tested from Node. `aws` is (service, operation, input) => Promise.
import { tableFor, explain } from './routes.js'

export const VPC_ACTIONS = ['ec2:CreateNetworkInterface', 'ec2:DescribeNetworkInterfaces', 'ec2:DeleteNetworkInterface']
export const VPC_POLICY = 'arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole'

// ---------- small network helpers ----------
const ipNum = (ip) => ip.split('.').reduce((a, o) => a * 256 + Number(o), 0)
function cidrContains(outer, inner) {
  if (!outer || !inner) return false
  const [oa, ob] = outer.split('/')
  const [ia, ib] = inner.split('/')
  if (Number(ib) < Number(ob)) return false
  const size = 2 ** (32 - Number(ob))
  return Math.floor(ipNum(ia) / size) === Math.floor(ipNum(oa) / size)
}
const portOk = (r, port) => r.IpProtocol === '-1' || ((r.IpProtocol === 'tcp' || r.IpProtocol === '6') && r.FromPort <= port && port <= r.ToPort)
const anyCidr = (r) => (r.IpRanges || []).some((x) => x.CidrIp === '0.0.0.0/0')

// Lambda's security groups let traffic out on this port to anywhere (or to the target group / prefix list).
function egressOk(sgs, port, { groupIds = [], cidrs = [], prefix } = {}) {
  return sgs.some((g) => (g.IpPermissionsEgress || []).some((r) => portOk(r, port) && (
    anyCidr(r) ||
    (r.UserIdGroupPairs || []).some((p) => groupIds.includes(p.GroupId)) ||
    (r.IpRanges || []).some((x) => cidrs.length && cidrs.every((c) => cidrContains(x.CidrIp, c))) ||
    (prefix && (r.PrefixListIds || []).some((p) => p.PrefixListId === prefix))
  )))
}
// A target's security groups let the Lambda in on this port (by security group or by subnet CIDR).
function ingressOk(sgs, port, fromGroups, fromCidrs) {
  return sgs.some((g) => (g.IpPermissions || []).some((r) => portOk(r, port) && (
    (r.UserIdGroupPairs || []).some((p) => fromGroups.includes(p.GroupId)) ||
    (r.IpRanges || []).some((x) => fromCidrs.every((c) => cidrContains(x.CidrIp, c)))
  )))
}

// ---------- load everything the check needs ----------
export async function loadNetwork(aws, fn) {
  const vc = fn.VpcConfig || {}
  const vpcId = vc.VpcId || null
  const roleName = fn.Role.split('/').pop()
  const [vpcs, sim, attached, dbs] = await Promise.all([
    aws('ec2', 'DescribeVpcs').then((x) => x.Vpcs || []),
    aws('iam', 'SimulatePrincipalPolicy', { PolicySourceArn: fn.Role, ActionNames: VPC_ACTIONS }).then((x) => x.EvaluationResults || []).catch(() => null),
    aws('iam', 'ListAttachedRolePolicies', { RoleName: roleName }).then((x) => x.AttachedPolicies || []).catch(() => []),
    aws('rds', 'DescribeDBInstances').then((x) => x.DBInstances || []).catch(() => [])
  ])
  const roleOk = sim ? sim.every((x) => x.EvalDecision === 'allowed') : attached.some((p) => p.PolicyArn === VPC_POLICY)
  const base = { vpcs, roleName, roleOk, dbs, vpcId }
  if (!vpcId || !(vc.SubnetIds || []).length) return base
  const byVpc = [{ Name: 'vpc-id', Values: [vpcId] }]
  const [subnets, tables, endpoints, nats, groups] = await Promise.all([
    aws('ec2', 'DescribeSubnets', { Filters: byVpc }).then((x) => x.Subnets || []),
    aws('ec2', 'DescribeRouteTables', { Filters: byVpc }).then((x) => x.RouteTables || []),
    aws('ec2', 'DescribeVpcEndpoints', { Filters: byVpc }).then((x) => x.VpcEndpoints || []).catch(() => []),
    aws('ec2', 'DescribeNatGateways', { Filter: byVpc }).then((x) => x.NatGateways || []).catch(() => []),
    aws('ec2', 'DescribeSecurityGroups', { Filters: byVpc }).then((x) => x.SecurityGroups || [])
  ])
  return { ...base, subnets, tables, endpoints, nats, groups }
}

// ---------- the reachability rules ----------
function internetPath(subnet, n) {
  const table = tableFor(subnet, n.tables)
  const def = (table?.Routes || []).find((r) => r.DestinationCidrBlock === '0.0.0.0/0' && r.State !== 'blackhole')
  if (def?.NatGatewayId) {
    const nat = n.nats.find((x) => x.NatGatewayId === def.NatGatewayId)
    if (!nat || /deleted|deleting|failed/.test(nat.State)) return { ok: false, why: `Route ${table.RouteTableId} points at NAT gateway ${def.NatGatewayId}, which no longer exists (blackhole).`, fix: 'nat', table }
    if (nat.ConnectivityType === 'private') return { ok: false, why: `${nat.NatGatewayId} is a private NAT gateway: it cannot reach the internet.`, fix: 'nat', table }
    if (nat.AvailabilityMode !== 'regional') {
      const natSubnet = n.subnets.find((s) => s.SubnetId === nat.SubnetId)
      if (natSubnet && explain(natSubnet, n.tables).kind !== 'Public') return { ok: false, why: `NAT gateway ${nat.NatGatewayId} sits in ${nat.SubnetId}, which has no route to an internet gateway. A NAT gateway must be in a public subnet.`, fix: 'natsubnet', table }
    }
    return { ok: true, why: `${table.RouteTableId}: 0.0.0.0/0 → ${nat.NatGatewayId} (in a public subnet) → internet gateway.`, via: 'nat', table }
  }
  if (def?.GatewayId?.startsWith('igw-')) return { ok: false, why: `${table.RouteTableId} routes 0.0.0.0/0 to ${def.GatewayId}, but Lambda's network interfaces never get a public IP, so an internet gateway alone does nothing. Put the function in private subnets that route to a NAT gateway.`, fix: 'nat', table }
  return { ok: false, why: `${table?.RouteTableId || 'The route table'} has no 0.0.0.0/0 route, so the call waits until the function times out.`, fix: 'nat', table }
}

function awsServicePath(svc, subnet, n, sgs, lambdaCidrs) {
  const table = tableFor(subnet, n.tables)
  const live = (e) => !/deleted|deleting|failed|rejected/i.test(e.State || '')
  const gw = n.endpoints.find((e) => live(e) && e.VpcEndpointType === 'Gateway' && e.ServiceName?.endsWith(`.${svc}`) && (e.RouteTableIds || []).includes(table?.RouteTableId))
  if (gw) {
    const prefix = (table.Routes || []).find((r) => r.GatewayId === gw.VpcEndpointId)?.DestinationPrefixListId
    if (!egressOk(sgs, 443, { prefix })) return { ok: false, why: `Gateway endpoint ${gw.VpcEndpointId} is there, but the function's security group does not allow HTTPS (443) out.`, fix: 'egress' }
    return { ok: true, why: `${table.RouteTableId} → gateway endpoint ${gw.VpcEndpointId} (free, stays on the AWS network).`, via: 'gateway' }
  }
  const ifc = n.endpoints.find((e) => live(e) && e.VpcEndpointType === 'Interface' && e.ServiceName?.endsWith(`.${svc}`))
  if (ifc) {
    const epSgs = n.groups.filter((g) => (ifc.Groups || []).some((x) => x.GroupId === g.GroupId))
    if (!ingressOk(epSgs, 443, sgs.map((g) => g.GroupId), lambdaCidrs)) return { ok: false, why: `Interface endpoint ${ifc.VpcEndpointId} exists, but its security group does not allow HTTPS (443) from the function.`, fix: 'endpointsg', sg: epSgs[0]?.GroupId }
    if (!ifc.PrivateDnsEnabled) return { ok: false, why: `Interface endpoint ${ifc.VpcEndpointId} has private DNS off: the SDK still resolves the public name. Turn private DNS on (or call the endpoint's own DNS name).`, fix: 'endpoint' }
    if (!egressOk(sgs, 443)) return { ok: false, why: 'The function\'s security group does not allow HTTPS (443) out.', fix: 'egress' }
    return { ok: true, why: `Interface endpoint ${ifc.VpcEndpointId} (PrivateLink, about $0.01 per hour per AZ).`, via: 'interface' }
  }
  const net = internetPath(subnet, n)
  if (net.ok) return egressOk(sgs, 443) ? { ok: true, why: `No endpoint, so it goes out through the NAT gateway (works, but you pay NAT data processing per GB). ${net.why}`, via: 'nat', fix: ['s3', 'dynamodb'].includes(svc) ? 'gateway' : undefined } : { ok: false, why: 'The function\'s security group does not allow HTTPS (443) out.', fix: 'egress' }
  return { ok: false, why: `No ${['s3', 'dynamodb'].includes(svc) ? 'gateway or interface' : 'interface'} endpoint for ${svc}, and no NAT route. ${net.why}`, fix: ['s3', 'dynamodb'].includes(svc) ? 'gateway' : 'endpoint' }
}

function dbPath(db, n, sgs, lambdaCidrs) {
  const port = db.Endpoint?.Port || (db.Engine?.includes('postgres') ? 5432 : 3306)
  const dbVpc = db.DBSubnetGroup?.VpcId
  if (dbVpc && dbVpc !== n.vpcId) return { ok: false, why: `${db.DBInstanceIdentifier} is in ${dbVpc}, a different VPC. It needs VPC peering or a transit gateway (and routes), or the function in that VPC.` }
  const dbSgs = n.groups.filter((g) => (db.VpcSecurityGroups || []).some((x) => x.VpcSecurityGroupId === g.GroupId))
  if (!egressOk(sgs, port, { groupIds: dbSgs.map((g) => g.GroupId) })) return { ok: false, why: `The function's security group does not allow TCP ${port} out.`, fix: 'egress' }
  if (!ingressOk(dbSgs, port, sgs.map((g) => g.GroupId), lambdaCidrs)) return { ok: false, why: `Security group ${dbSgs.map((g) => g.GroupName).join(', ') || '(none)'} on the database does not allow TCP ${port} from the function's security group or subnets. Best practice: allow it from the function's security group.`, fix: 'dbsg', sg: dbSgs[0]?.GroupId }
  return { ok: true, why: `Same VPC; TCP ${port} allowed from the function's security group by ${dbSgs.map((g) => g.GroupName).join(', ')}.` }
}

export function runChecks(fn, n) {
  const vc = fn.VpcConfig || {}
  const lambdaSubnets = n.subnets.filter((s) => (vc.SubnetIds || []).includes(s.SubnetId))
  const sgs = n.groups.filter((g) => (vc.SecurityGroupIds || []).includes(g.GroupId))
  const cidrs = lambdaSubnets.map((s) => s.CidrBlock)
  // A result per destination: OK only if every subnet the function uses can reach it.
  const combine = (id, dest, perSubnet) => {
    const bad = perSubnet.find((x) => !x.res.ok)
    const res = bad ? bad.res : perSubnet[0]?.res || { ok: false, why: 'No subnets.' }
    const note = perSubnet.length > 1 ? (bad ? ` (from ${bad.subnet.SubnetId}; ${perSubnet.filter((x) => x.res.ok).length} of ${perSubnet.length} subnets OK)` : ` (all ${perSubnet.length} subnets)`) : ''
    return { id, dest, ...res, why: res.why + note, subnet: bad?.subnet || perSubnet[0]?.subnet }
  }
  const each = (f) => lambdaSubnets.map((s) => ({ subnet: s, res: f(s) }))
  const rows = [
    combine('internet', 'Internet (public APIs, HTTPS)', each((s) => { const p = internetPath(s, n); return p.ok && !egressOk(sgs, 443) ? { ok: false, why: 'The function\'s security group does not allow HTTPS (443) out.', fix: 'egress' } : p })),
    combine('dynamodb', 'DynamoDB', each((s) => awsServicePath('dynamodb', s, n, sgs, cidrs))),
    combine('s3', 'S3', each((s) => awsServicePath('s3', s, n, sgs, cidrs))),
    combine('sqs', 'SQS', each((s) => awsServicePath('sqs', s, n, sgs, cidrs))),
    combine('secretsmanager', 'Secrets Manager', each((s) => awsServicePath('secretsmanager', s, n, sgs, cidrs)))
  ]
  const here = n.dbs.filter((db) => !db.DBSubnetGroup?.VpcId || db.DBSubnetGroup.VpcId === n.vpcId)
  const elsewhere = n.dbs.filter((db) => !here.includes(db))
  for (const db of here) rows.push({ id: `rds-${db.DBInstanceIdentifier}`, dest: `RDS ${db.DBInstanceIdentifier} (${db.Engine})`, ...dbPath(db, n, sgs, cidrs) })
  if (elsewhere.length) rows.push({ id: 'rds-other', dest: `RDS in other VPCs (${elsewhere.length})`, ok: false, why: `${elsewhere.map((d) => d.DBInstanceIdentifier).join(', ')}: a function only reaches databases in its own VPC, unless you add VPC peering or a transit gateway with routes and security-group rules.` })
  return { rows, lambdaSubnets, sgs }
}
