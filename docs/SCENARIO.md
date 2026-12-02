# Business scenario: Yeti Treks (every service, built in the console UI)

**Yeti Treks** sells guided treks in Nepal online. Customers browse treks, book and pay, upload permit documents, and get a confirmation. Staff need audit trails, backups and alarms. Everything below is built by clicking in the practice console (http://127.0.0.1:5180) against the local emulator. Watch **Management and governance → Emulator → Emulator logs** while you click.

| # | Need | Service | What to build (name) |
|---|------|---------|----------------------|
| 1 | Separate prod from sandbox, lock to one Region | Organizations | OU `YetiProd`; test the "Deny all Regions except us-east-1" SCP |
| 2 | Staff sign-in with MFA, least privilege | IAM | Group `yeti-devs`, user `anita` in it |
| 3 | Encrypt customer data with our own key | KMS | Key `yeti-data` |
| 4 | DB password and app config out of code | Secrets Manager, Parameter Store | Secret `yeti/db`, parameter `/yeti/currency` = NPR |
| 5 | Private network across 2 AZs | VPC | `yeti` VPC (public + private subnets) via Create VPC |
| 6 | Web tier that heals and scales | EC2, ALB, Auto Scaling | Key pair `yeti-key`, launch template `yeti-web`, target group `yeti-tg`, ALB `yeti-alb`, ASG `yeti-asg` (min 2) |
| 7 | Bookings database | RDS (MySQL) | `yeti-bookings` |
| 8 | Live trek availability, millisecond reads | DynamoDB | Table `TrekAvailability` (pk `trekId`), add an item |
| 9 | Website files and permit uploads | S3 | Buckets `yeti-site-2026`, `yeti-permits-2026` |
| 10 | Fast global website on our domain | CloudFront, Route 53 | Distribution in front of `yeti-site-2026`; zone `yetitreks.test` + `www` record |
| 11 | Booking logic without servers | Lambda | Function `book-trek` (Node.js), test it |
| 12 | Public booking API | API Gateway | REST API `yeti-api`, `POST /bookings` → `book-trek` |
| 13 | Absorb booking spikes, notify staff | SQS, SNS | Queue `bookings` (+ DLQ), topic `booking-confirmed` subscribed to the queue |
| 14 | Route VIP bookings (> $1000) | EventBridge | Rule `vip-bookings` → queue |
| 15 | Multi-step booking workflow | Step Functions | State machine `booking-flow` calling `book-trek` |
| 16 | Clickstream of trek pages | Kinesis | Stream `yeti-clicks`, put and read records |
| 17 | Permit-check microservice in containers | ECR, ECS (Fargate) | Repo `yeti/permits`, cluster `yeti`, service `permits` |
| 18 | Shared guide photos for all web servers | EFS | File system `yeti-photos` with mount targets |
| 19 | Nightly backups, ransomware-safe | AWS Backup | Vault `yeti-vault` (locked), plan `yeti-nightly`, on-demand backup of `TrekAvailability` |
| 20 | Alarm when bookings pile up; one dashboard | CloudWatch | Alarm on `bookings` queue depth, dashboard `yeti-ops` |
| 21 | Who changed what | CloudTrail | Trail `yeti-audit`; Event history lookup |
| 22 | Prove it all happened | Emulator logs | Filter the log by operation |
