# AWS console and API changes, mid-2025 to Dec 2026

Collected 2026-12-02 from AWS What's New, the AWS News Blog and AWS docs (search summaries; items
marked UNVERIFIED are leads only). Used to keep the practice console current.

## VPC
- Regional NAT gateway (2025-11-19): availability mode "Regional", VPC-scoped, automatic or manual EIPs, up to 32 IPs per AZ. Private NAT stays zonal. https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateways-regional.html
- Security groups: "Related resources" tab in the EC2/VPC consoles (2026-02-04).
- VPC Encryption Controls (2025-11), declarative controls via Organizations (2026-07-06).
- VPC Route Server in more Regions (2026-01-14).

## EC2 / EBS
- AMIs can list compatible instance types (2026-09).
- Launch wizard: single page; key pair is the only field without a default.
- UNVERIFIED: EBS default changes; Allowed AMIs declarative policy (2024-12); gp3 as wizard default.

## ELB
- NLB listener rules (2026-07-22); NLB weighted target groups (2025-11).
- ALB/NLB RFC 9151 (CNSA) TLS policies (2026-08-04).
- ALB access logs to CloudWatch Logs (2026-07-23).
- GWLB TCP reset (2026-09-03).

## Auto Scaling
- No EC2 ASG changes found (UNVERIFIED). ECS service auto scaling uses 20-second metrics (2026-06-18).

## RDS
- Blue/Green supports RDS Proxy (2026-04-09).
- Engines: PostgreSQL 18.4 / 17.10 / 16.14 / 15.18 / 14.23 (2026-05-14); MySQL 8.0.46 / 8.4.9 (2026-05-08).

## DynamoDB
- Global tables multi-Region strong consistency (MRSC) GA (2025-06-30); chosen at creation; default MREC; no transactions/TTL with MRSC.
- On-demand default max read throughput 40,000 per table (adjustable).

## S3
- SSE-C disabled by default on new buckets (from 2026-04-06).
- Block Public Access organization-level enforcement (2025-11). New buckets: BPA on, ACLs disabled (since 2023).
- S3 Vectors GA; S3 Tables replication and Intelligent-Tiering; S3 Files (2026-04-07); conditional delete/copy (2025-10).

## Lambda
- Node.js 20 deprecated 2026-04-30; Node.js 22 deprecates 2027-04-30; Node.js 24 2028-04-30; Python 3.14 2029-06-30. Amazon Linux 2 EOL 2026-06-30.
- Lambda Managed Instances and durable functions (re:Invent 2025).

## SQS / SNS / EventBridge / Step Functions
- Max payload 1 MB (was 256 KB) for SQS, Lambda async and EventBridge (early 2026). SNS UNVERIFIED.
- Step Functions enhanced TestState API.

## CloudWatch
- Visual agent configuration in the EC2 console (2026-04-29); new Log Analytics console with 23 new Logs Insights commands (2026-06).

## Route 53
- Route 53 Global Resolver GA (2026-03).

## CloudFront
- Flat-rate pricing plans (2025-11-18): Free $0, Pro $15, Business $200, Premium $1,000 per month, no overages, WAF/DDoS/Route 53/logs bundled. API/CLI support 2026-09-03.

## IAM
- Root MFA required on all account types (register within 35 days); passkeys for root.
- Centralized root access management through Organizations.

## Organizations
- Policy types: SCP, RCP, declarative, backup. Declarative policies are enforced in the service control plane.

## ECS
- Express Mode, ECS Managed Instances, NLB linear/canary deployments (2026).

Gaps (nothing found): KMS, Secrets Manager, CloudTrail, Backup, EFS, ECR, API Gateway, Kinesis, SQS FIFO, SnapStart.
