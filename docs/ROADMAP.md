# Roadmap

One service per run, following `docs/GOAL_PROMPT.md`. Tick a service only when it is built,
tested in Chrome against the emulator, and committed.

Emulator probe (2026-12-02): every service below answers its list/describe call. "Not set yet"
errors (password policy, lifecycle) are normal.

Shared framework: `src/lib/kit.jsx` (ResourceTable, DetailPage, CreateForm, ConfirmDelete) and
`src/services/` (one module per service, registered in `src/services/index.js`).

- [x] 1. VPC (complete): route tables, internet gateways, NAT gateways, security groups, NACLs, VPC endpoints, peering
- [x] 2. EC2 extras: security groups, key pairs, AMIs, EBS volumes and snapshots, Elastic IPs, launch templates
- [ ] 3. Elastic Load Balancing: ALB, NLB, target groups, listeners
- [ ] 4. Auto Scaling: groups, launch templates, scaling policies
- [ ] 5. RDS: subnet groups, DB instances, Multi-AZ, read replicas, snapshots
- [ ] 6. DynamoDB: tables, items, indexes, capacity modes, TTL, streams
- [ ] 7. S3 (complete): bucket policy editor, lifecycle rules, replication, encryption, static website, presigned URLs
- [ ] 8. Lambda: functions, triggers, environment variables, execution role
- [ ] 9. SQS and SNS: queues (standard and FIFO, DLQ), topics and subscriptions
- [ ] 10. CloudWatch: metrics, alarms, log groups
- [ ] 11. Route 53: hosted zones, records, routing policies, health checks
- [ ] 12. CloudFront: distributions, origins (S3 with OAC), behaviours
- [ ] 13. KMS and Secrets Manager: keys, key policies, secrets, rotation
- [ ] 14. IAM (complete): users, groups, MFA, permission boundaries, password policy
- [ ] 15. API Gateway, EventBridge, Step Functions
- [ ] 16. EFS, ECS/ECR, Kinesis, CloudTrail, AWS Organizations (SCPs), Backup

## Notes per service

### 1. VPC (done 2026-12-02)
- Built: route tables (routes, subnet associations), internet gateways (attach/detach), NAT gateways (zonal public/private, 2025 Regional option), security groups (rule editor, related resources), network ACLs (numbered allow/deny, subnet moves), endpoints (gateway and interface with private DNS), peering.
- Emulator gaps: ReplaceRoute, AcceptVpcPeeringConnection, DeleteVpcPeeringConnection and Regional NAT gateways are not implemented; the UI shows the real error. Interface endpoints need DNS support and hostnames on the VPC (turned on by the form, like real AWS).
- Next ideas: Transit Gateway, egress-only IGW, flow logs, VPC Encryption Controls.

### 2. EC2 extras (done 2026-12-02)
- Built: key pairs (create with .pem/.ppk download, import with private-key guard), AMI catalog (Amazon / owned, launch from AMI into the wizard), EBS volumes (all types, gp3 IOPS/throughput, attach in same AZ, Elastic Volumes grow-only, snapshot), snapshots (encrypted copy, restore to volume), Elastic IPs (allocate, associate, disassociate, release), launch templates (versions, default version, IMDSv2, user data, launch from template), placement groups (cluster/spread/partition), instance types browser (all 1,437, current generation first).
- Emulator gaps: CreateImage not implemented (real error shown); CreateVolume from a snapshot reports the snapshot as missing.
- Next ideas: Spot requests, Savings Plans explainer, Allowed AMIs, Recycle Bin.

