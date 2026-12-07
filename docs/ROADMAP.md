# Roadmap

One service per run, following `docs/GOAL_PROMPT.md`. Tick a service only when it is built,
tested in Chrome against the emulator, and committed.

Emulator probe (2026-12-02): every service below answers its list/describe call. "Not set yet"
errors (password policy, lifecycle) are normal.

Shared framework: `src/lib/kit.jsx` (ResourceTable, DetailPage, CreateForm, ConfirmDelete) and
`src/services/` (one module per service, registered in `src/services/index.js`).

- [x] 1. VPC (complete): route tables, internet gateways, NAT gateways, security groups, NACLs, VPC endpoints, peering
- [x] 2. EC2 extras: security groups, key pairs, AMIs, EBS volumes and snapshots, Elastic IPs, launch templates
- [x] 3. Elastic Load Balancing: ALB, NLB, target groups, listeners
- [x] 4. Auto Scaling: groups, launch templates, scaling policies
- [x] 5. RDS: subnet groups, DB instances, Multi-AZ, read replicas, snapshots
- [x] 6. DynamoDB: tables, items, indexes, capacity modes, TTL, streams
- [x] 7. S3 (complete): bucket policy editor, lifecycle rules, replication, encryption, static website, presigned URLs
- [x] 8. Lambda: functions, triggers, environment variables, execution role
- [x] 9. SQS and SNS: queues (standard and FIFO, DLQ), topics and subscriptions
- [x] 10. CloudWatch: metrics, alarms, log groups
- [x] 11. Route 53: hosted zones, records, routing policies, health checks
- [x] 12. CloudFront: distributions, origins (S3 with OAC), behaviours
- [x] 13. KMS and Secrets Manager: keys, key policies, secrets, rotation
- [x] 14. IAM (complete): users, groups, MFA, permission boundaries, password policy
- [x] 15. API Gateway, EventBridge, Step Functions
- [x] 16. EFS, ECS/ECR, Kinesis, CloudTrail, AWS Organizations (SCPs), Backup

## Notes per service

### 1. VPC (done 2026-12-02)
- Built: route tables (routes, subnet associations), internet gateways (attach/detach), NAT gateways (zonal public/private, 2025 Regional option), security groups (rule editor, related resources), network ACLs (numbered allow/deny, subnet moves), endpoints (gateway and interface with private DNS), peering.
- Emulator gaps: ReplaceRoute, AcceptVpcPeeringConnection, DeleteVpcPeeringConnection and Regional NAT gateways are not implemented; the UI shows the real error. Interface endpoints need DNS support and hostnames on the VPC (turned on by the form, like real AWS).
- Next ideas: Transit Gateway, egress-only IGW, flow logs, VPC Encryption Controls.

### 2. EC2 extras (done 2026-12-02)
- Built: key pairs (create with .pem/.ppk download, import with private-key guard), AMI catalog (Amazon / owned, launch from AMI into the wizard), EBS volumes (all types, gp3 IOPS/throughput, attach in same AZ, Elastic Volumes grow-only, snapshot), snapshots (encrypted copy, restore to volume), Elastic IPs (allocate, associate, disassociate, release), launch templates (versions, default version, IMDSv2, user data, launch from template), placement groups (cluster/spread/partition), instance types browser (all 1,437, current generation first).
- Emulator gaps: CreateImage not implemented (real error shown); CreateVolume from a snapshot reports the snapshot as missing.
- Next ideas: Spot requests, Savings Plans explainer, Allowed AMIs, Recycle Bin.

### 3. Elastic Load Balancing (done 2026-12-02)
- Built: type chooser (ALB, NLB, GWLB shown as not practised), create ALB/NLB (scheme, 2+ AZ mappings, security groups, first listener), detail with listeners and priority rules (path/host/method/source-ip; forward, redirect to HTTPS, fixed response), network mapping, security, attributes (deletion protection, idle timeout, HTTP/2, cross-zone for NLB); target groups (instance/ip/lambda/alb types, health checks, register/deregister with VPC check, stickiness, deregistration delay).
- The emulator really serves ALBs on 127.0.0.1:<port>: rules answer (fixed 503 tested), forwards return 502 because targets have no web server. Target health goes unused -> healthy once a listener uses the group. Deletion protection blocks deletes.
- Next ideas: NLB listener rules and weighted target groups (2025-26), HTTPS with ACM page, ALB access logs to CloudWatch Logs.

### 4. Auto Scaling (done 2026-12-02)
- Built: group list; create form (launch template + version, VPC and multi-AZ subnets, mixed instances with On-Demand base and Spot, target groups, ELB health checks and grace period, min/desired/max, target tracking incl. ALB request count); detail with capacity update, activity history, dynamic policies (target tracking, step, simple; alarms shown), lifecycle hooks, warm pool, instance refresh, force delete.
- Emulator: launches real instance records spread across AZs, registers them in target groups, target tracking creates AlarmHigh/AlarmLow. Not implemented: scheduled actions, standby, DescribeAutoScalingInstances.
- Next ideas: predictive scaling explainer, termination policy editor.

### 5. RDS (done 2026-12-02)
- Built: databases list (instances + Aurora clusters, roles), Standard create (Aurora MySQL/PostgreSQL, MySQL, PostgreSQL, MariaDB; versions from the emulator incl. PostgreSQL 18 and MySQL 8.4; templates; Single-AZ / Multi-AZ instance / Multi-AZ cluster; Secrets Manager or self-managed password; gp3/io2 with storage autoscaling; subnet group, public access, security groups; backups, encryption, deletion protection), detail (endpoint, real-port note, security groups, master secret, configuration, backups and snapshots), actions (read replica, promote, snapshot, modify, stop/start, reboot, reboot with failover, point-in-time restore), Aurora cluster page (writer/reader endpoints, add reader), snapshots (restore to new DB, encrypted copy), subnet groups, parameter groups, delete with final snapshot.
- Emulator: databases really listen on 127.0.0.1:<port> (MySQL 8.4.4 handshake verified); managed master secrets; Blue/Green exists via API. Not implemented: RestoreDBInstanceToPointInTime (real error shown).
- Next ideas: RDS Proxy page, Blue/Green deployments page, Multi-AZ DB cluster details.

### 6. DynamoDB (done 2026-12-02)
- Built: tables list; create table (partition/sort keys with types, on-demand or provisioned RCU/WCU, Standard / Standard-IA, optional GSI, stream, deletion protection); table page with item explorer (scan or query on table or index, sort-key operators, create/edit/delete items as plain JSON), indexes (create/delete GSI, LSI note), backups (on-demand, restore to new table, export to S3), global tables (add replica Region; waits for ACTIVE), additional settings (switch capacity mode, TTL, PITR, deletion protection, stream); PartiQL editor.
- Emulator: async CREATING/UPDATING states, reserved-word validation, GSI queries, PartiQL, TTL, PITR, backups, streams, replicas (ACTIVE), warm throughput all work.
- Next ideas: DAX explainer, MRSC (multi-Region strong consistency) option, auto scaling for provisioned capacity.

### 7. S3 (done 2026-12-02)
- Built: buckets list with access column; Create bucket with 2026 defaults (ACLs disabled, Block Public Access on, SSE-S3 / SSE-KMS / DSSE-KMS + Bucket Key, versioning, Object Lock); bucket page with Objects (upload with storage class, show versions, delete markers and permanent version delete, text preview, presigned URL, change storage class, Glacier restore), Properties (versioning enable/suspend, default encryption, static website, transfer acceleration, Object Lock retention, tags), Permissions (Block Public Access four settings, bucket policy editor with examples: HTTPS-only, CloudFront OAC, cross-account, public read, VPC endpoint only; CORS), Management (lifecycle rules, replication rules with versioning and role checks); Empty and delete bucket. Old Buckets/BucketObjects pages removed.
- Emulator: enforces Block Public Access on public policies (AccessDenied), delete markers, Glacier InvalidObjectState + restore, conditional writes, presigned URLs (via a new /api/presign bridge route). Replication rules are stored but objects are not copied; access points are not reachable.
- Next ideas: S3 Tables / Vectors overviews, Storage Lens, inventory, event notifications to SQS/Lambda.

### 8. Lambda (done 2026-12-02)
- Built: functions list (deprecated runtime badge); create function (2026 runtimes: Python 3.12-3.14, Node.js 22/24, Node.js 20 marked deprecated, Ruby 3.4; arm64/x86_64; new basic execution role or existing Lambda-trusting role; memory, timeout, env var); function page with Code (editor, Deploy via a zip built in the browser), Test (sync / async / dry run, response, tail logs, duration), Monitor (CloudWatch log streams and events), Configuration (memory/timeout, environment variables, execution role, resource-based policy + allow S3, function URL IAM/NONE, reserved concurrency, triggers from SQS and DynamoDB streams), Aliases and versions (publish, alias).
- Emulator really executes Python and Node code (log START/END/REPORT lines), validates role trust (role must trust lambda.amazonaws.com), checks SQS trigger permissions, rejects SnapStart on Node.js. Code is not downloadable from the emulator, so the editor keeps the last code deployed from this browser.
- Next ideas: layers page, weighted aliases (canary), destinations / DLQ, container images.

### 9. SQS and SNS (done 2026-12-02)
- Built: SQS queues list (type, counts, encryption, DLQ), create queue (standard/FIFO with .fifo check, visibility timeout, retention, delay, long polling, 1 MiB max size, SSE-SQS/SSE-KMS, DLQ + max receives, content-based dedupe), queue page (send with attributes / group ID, poll and delete messages, DLQ redrive, access policy, subscribe to SNS with auto access policy, purge); SNS topics (standard/FIFO, display name, encryption), topic page (subscriptions for SQS with auto queue policy, Lambda with invoke permission, email/HTTPS/SMS pending confirmation, filter policy editor, publish with attributes), all subscriptions.
- Emulator: DLQ after maxReceiveCount, FIFO deduplication, FIFO naming rule, SNS delivery to SQS only with a queue access policy (like AWS), filter policies applied.
- Next ideas: delivery status logging, raw message delivery toggle, SNS DLQ per subscription.

### 10. CloudWatch (done 2026-12-02)
- Built: All metrics (namespace filter, search, line chart with statistic and time range, publish custom metric, create alarm from metric), alarms (list with state, M-of-N conditions, create with statistic/percentile, period, operator, datapoints, missing data treatment, SNS actions; detail with graph + threshold line and history; set state to test), dashboards (create from metrics, render widgets from the JSON body, source view), log groups (create with retention and log class, streams and events, write test event, filter pattern search, metric filters, retention), Logs Insights (sample queries incl. Lambda REPORT lines).
- Emulator: service metrics appear automatically; alarms evaluate for real (OK / ALARM with AWS reason text) and fire SNS actions; Logs Insights returns results. Bridge now converts StartTime/EndTime/Timestamp strings to dates.
- Next ideas: composite alarm form, anomaly detection, CloudWatch agent explainer, Log Analytics (2026).

### 11. Route 53 (done 2026-12-02)
- Built: hosted zones (public / private with VPC), zone page with records table (routing policy, differentiator, alias, value, TTL, health check, delete), create record (A/AAAA/CNAME/MX/TXT/CAA; alias to load balancers and CloudFront; simple, weighted, latency, failover, geolocation, multivalue; health check), Test record (TestDNSAnswer); health checks list/create with live status.
- Emulator: enforces no CNAME at the zone apex, answers TestDNSAnswer, health checks really connect.

### 12. CloudFront (done 2026-12-02)
- Built: distributions list; create distribution (S3 origin with automatic OAC and bucket policy, ALB or custom origin; viewer protocol policy, allowed methods, managed cache policies, price class, root object; 2026 flat-rate plans note); distribution page (domain with local open link, origins, behaviors, invalidations, JSON), enable/disable, delete only when disabled.
- Emulator serves distributions on 127.0.0.1:<port>: OAC + bucket policy returned index.html (200), redirect-to-https returns 301 over HTTP, errors are cached until invalidated.
- Next ideas: additional behaviors (path patterns), signed URLs, geo restriction, CloudFront Functions editor, flat-rate plan selector.

### 13. KMS and Secrets Manager (done 2026-12-02)
- Built: KMS customer managed / AWS managed keys, create key (symmetric/asymmetric, multi-Region, alias, rotation), key page (encrypt/decrypt playground with encryption context, envelope encryption data key, key policy editor, rotation toggle + rotate now, aliases, disable/enable, schedule/cancel deletion); Secrets Manager (store database or key/value secret with generated password and optional customer key, retrieve, save new version, versions with staging labels, rotation with Lambda incl. automatic invoke permission, replication, resource policy, delete with recovery window and restore); Systems Manager Parameter Store (String/StringList/SecureString, decrypt, history).
- Emulator: encryption context enforced, disabled keys refuse use, PendingDeletion dates, rotation needs secretsmanager.amazonaws.com on the function, replicas block deletion.
- Next ideas: grants, key policy simulator, CloudHSM explainer, ACM certificates.

### 14. IAM complete (done 2026-12-02)
- Built: IAM dashboard (resource counts, root recommendations, credential report table), users (create with groups or direct policies, permissions boundary, console access with a generated one-time password), user page (attached/inline policies, boundary set/remove with action simulation, groups, console access, virtual MFA with seed and practice TOTP fill, access keys create/deactivate/delete with the 2-key limit), user groups (create with members and policies, detail), account settings (password policy). IAM side menu now groups Dashboard, User groups, Users, Roles, Policies, Account settings.
- Emulator: 2 access keys per user, MFA codes validated (expired codes rejected), boundaries evaluated in SimulatePrincipalPolicy, credential report. ListMFADevices is not implemented (falls back to ListVirtualMFADevices).
- Next ideas: IAM Identity Center explainer, Access Analyzer, root access management.

### 15. API Gateway, EventBridge, Step Functions (done 2026-12-02)
- Built: API Gateway REST APIs (Regional/Edge/Private), resources, methods with Lambda proxy (invoke permission added) or Mock, Test method (TestInvokeMethod), deploy to stages with invoke URLs; EventBridge rules (event pattern with content filter, or schedule), targets SQS/Lambda/SNS with permissions added, enable/disable, Send events page; Step Functions (Hello world and Invoke-Lambda templates with retry + Choice, Standard/Express, role created with or without lambda:InvokeFunction), start executions, live event history, failure cause, definition view.
- Emulator: deployed stages answer on https://<api>.execute-api.localhost.localstack.cloud:9297/<stage>; undeployed stages return 403; EventBridge numeric filters work; Step Functions really invokes Lambda and reports AccessDenied when the role lacks permission.
- Next ideas: HTTP APIs (v2), usage plans and API keys page, EventBridge Scheduler and archives, Map/Parallel states.


### 16. EFS, ECS/ECR, Kinesis, CloudTrail, Organizations, Backup (done 2026-12-02)
- Built: EFS (Regional/One Zone, Elastic throughput, IA + Archive lifecycle, mount targets per subnet, access points, mount commands); ECR (immutable tags, scan on push, lifecycle policy, push commands); ECS (Fargate/Fargate Spot clusters, register task definition + create service, tasks); Kinesis (on-demand/provisioned, producer and TRIM_HORIZON consumer); CloudTrail (event history lookup, trails with automatic bucket policy, start/stop logging); Organizations (org, root, OUs, SCP editor tested with the IAM simulator plus FullAWSAccess); Backup (vaults, vault lock, plans with tag selections, on-demand jobs with a role that trusts backup.amazonaws.com).
- Emulator gaps: Organizations CreatePolicy, AttachPolicy, CreateAccount, ListAccounts and EnablePolicyType; Backup ListBackupPlans (the console remembers plan IDs it created and reads them with GetBackupPlan). Locked vaults cannot be deleted, as on AWS.
- Next ideas: EKS, App Runner, Firehose delivery to S3, CloudTrail Lake, Control Tower landing zone, RCPs and declarative policies.

### 17. DevOps services: CloudFormation, ACM, Config, CodeBuild, CodePipeline, WAF, GuardDuty (done 2026-12-04)
- Built: CloudFormation (3 starter templates, parameters, events, resources, outputs, change sets with Add/Modify/Replace preview and execute, drift detection); ACM (request, DNS validation records created in Route 53 with one click, ISSUED); Config (one-click recorder + delivery bucket policy + role, 8 managed rules, compliance per resource, re-evaluate); CodeBuild (projects with buildspec, service role, builds and phases); CodePipeline (S3 source with a sample source.zip → CodeBuild, own artifact bucket, stage status, release change); WAF (rate limit, IP set, geo block, AWS managed groups, ALB association); GuardDuty (enable, sample findings by severity, archive). New nav section: Developer tools.
- Emulator behaviour: CloudFormation really creates and deletes resources; ACM issues ~20 s after the CNAME exists; Config needs a bucket policy for config.amazonaws.com and really evaluates; CodeBuild builds are simulated (1 s, no logs); CodePipeline fails if the artifact bucket hits the emulator's 1,000-object cap; Cost Explorer is not implemented.
- Checklist of what is real per service: docs/lab-reality-checklist.html.

### 18. Lambda VPC lab (done 2026-12-07)
- Built: Lambda function page → **VPC** tab: choose VPC, subnets (tagged public/private) and security groups; detach; role check with the IAM simulator and one-click "Add VPC access to role" (AWSLambdaVPCAccessExecutionRole); **network path check** for Internet, DynamoDB, S3, SQS, Secrets Manager and RDS, worked out from route tables, NAT gateways (state, public subnet, private NAT), gateway and interface endpoints (route tables, private DNS, endpoint security group) and security groups (egress, database ingress); fix buttons (add gateway endpoint) and links (NAT, route table, security group). Guided lab steps in the tab.
- Why a check: the emulator runs VPC functions without network isolation, so the tab shows what AWS would do (reachable or time-out). Rules live in src/lib/lambdaPaths.js (plain JS) with route helpers in src/lib/routes.js.
- Tested against the emulator: attach refused without the VPC role (InvalidParameterValueException); private subnets → all time out; + DynamoDB gateway endpoint → DynamoDB OK; + NAT in public subnet and route → internet, S3, SQS, Secrets Manager OK via NAT; function in a public subnet → internet times out (no public IP). Also clicked through in Chrome on 2026-12-07 (create VPC wizard → function → refused save → Add VPC access to role → 0/6 → gateway endpoint → NAT + route → 5/6 → public-subnet trap). RDS in the same VPC not yet tested.
