# Practice Console

A free **AWS-style practice console** that runs on your own laptop, on top of the
**local AWS Emulator**. Click through the same kinds of pages, wizards and tables as the real
AWS Management Console, for about 40 services, with **no AWS account, no card and no bill**.

Built with [Cloudscape](https://cloudscape.design/), the open-source design system AWS uses.
It is a personal learning project for the **AWS Solutions Architect – Associate (SAA-C03)** exam.
It is **not made or endorsed by AWS** and never talks to a real AWS account.

![Practice Console home page, with the service menu and the "Local emulator, not real AWS" banner](docs/screenshot.jpg)

> Why: many students (in Nepal and elsewhere) can't open an AWS account without an
> international card, or are scared of a surprise bill. This lets them practise anyway.

## What's inside

| Area | What you can do |
|---|---|
| **EC2** | Dashboard, instances (start, stop, terminate, detail tabs), launch wizard that also shows the matching AWS CLI command, key pairs (.pem/.ppk), AMIs, EBS volumes and snapshots, Elastic IPs, launch templates, settings |
| **VPC** | Create VPC wizard (public/private subnets in 1–2 AZs, internet gateway, route tables, NAT gateway, S3 gateway endpoint), route tables, security groups with a rule editor, network ACLs, endpoints, peering |
| **Load balancing and Auto Scaling** | ALB, NLB, target groups, listeners; Auto Scaling groups with launch templates and scaling policies |
| **Databases** | RDS (subnet groups, Multi-AZ, read replicas, snapshots), DynamoDB (tables, items, indexes, TTL, streams) |
| **S3** | Buckets, versions, storage classes, bucket policy editor, lifecycle, replication, encryption, static website, presigned URLs |
| **Serverless and messaging** | Lambda (code editor, test, triggers, versions, VPC), API Gateway, EventBridge, Step Functions, SQS (standard, FIFO, DLQ), SNS |
| **Security** | IAM (users, groups, roles, policies, MFA, permission boundaries, password policy), KMS, Secrets Manager, Parameter Store, WAF, GuardDuty, CloudTrail |
| **Operations and more** | CloudWatch (metrics, alarms, dashboards, logs), Route 53, CloudFront, EFS, ECS/ECR, Kinesis, Organizations, Backup, CloudFormation, ACM, Config, CodeBuild, CodePipeline |
| **Learning extras** | SAA-C03 exam notes in a side panel, an **Emulator logs** page, and a full business scenario ([Yeti Treks](docs/SCENARIO.md)) that uses every service |

Progress per service, with the gaps found in testing: [docs/ROADMAP.md](docs/ROADMAP.md).

## Quick start (about 10 minutes)

You need **Node.js 20+** and the **AWS Emulator** (AWS's free local emulator).

1. **Install and start the AWS Emulator.** Follow AWS's guide for
   [Linux](https://docs.aws.amazon.com/emulator/latest/userguide/getting-started-linux.html) or
   [Docker](https://docs.aws.amazon.com/emulator/latest/userguide/getting-started-docker.html).
   It should answer on `https://127.0.0.1:9297` and write its keys to `~/.aws/emulator/9297/`.
2. **Get the console and its packages:**
   ```bash
   git clone https://github.com/yashrajshrestha/aws-practice-console.git ~/aws-practice-console
   cd ~/aws-practice-console
   npm install
   ```
3. **Start it:**
   ```bash
   npm run dev
   ```
   Then open **http://127.0.0.1:5180**.

(`start.sh` does steps 1 and 3 together if you keep an emulator start script at `~/aws-emu/start.sh`.)

### Optional: real machines for EC2 (Linux or WSL only)

The emulator only *stores* EC2 settings; nothing really boots. The **EC2 runner** starts a small
real Linux machine (an LXD container) for each instance you tag, so you can SSH in, run user data,
use the metadata service (IMDSv2) and see **security group rules actually block traffic**.
Setup and limits: [docs/EC2-RUNNER.md](docs/EC2-RUNNER.md).

## How it works

```
Browser (Cloudscape + React)  ->  /api (server/api.js, AWS SDK)  ->  AWS Emulator https://127.0.0.1:9297
```

The browser can't call the emulator directly (private certificate, signed requests, keys that
change on every start), so `server/api.js` reads the emulator's own keys and forwards the calls.

## Safety

- Listens on **127.0.0.1 only**, so other people on your Wi-Fi can't reach it.
- The endpoint is fixed to the local emulator; keys come only from `~/.aws/emulator/<port>/`.
- **Refuses to work** unless the account is the emulator's fake `000000000000`.
- Only the AWS SDK clients listed in `server/api.js` are allowed, and every call needs the
  console's own header.

## Honest limits

An emulator isn't AWS. Things to know before you trust what you see:

- **No real servers without the EC2 runner.** Instances are records, and user data never runs.
- **IAM isn't evaluated the way AWS does it.** A policy can "work" here and still be denied on real AWS.
  Check permissions questions against the
  [IAM policy evaluation logic](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic.html).
- Some APIs aren't implemented yet (for example `CreateImage`, some VPC peering calls,
  Organizations policies). The console shows the emulator's real error instead of faking success.
- **Restarting the emulator clears everything.**
- No real costs, metrics or time passing (lifecycle rules and scaling policies don't fire by themselves).

The full list per service is in [docs/ROADMAP.md](docs/ROADMAP.md) and
[docs/EC2-CHECKLIST.md](docs/EC2-CHECKLIST.md).

## Feedback

This is work in progress. Ideas, bugs and "the emulator lied to me here" reports are welcome as
[GitHub issues](https://github.com/yashrajshrestha/aws-practice-console/issues), or in the comments of the
[Builder Center article](https://builder.aws.com/content/3MmwvHvX2kAVa6xBmN5TQUjK6eN/im-building-a-free-aws-practice-console-for-people-who-cant-open-an-aws-account-what-should-it-do-next).

## License

[Apache License 2.0](LICENSE). Not affiliated with Amazon Web Services. "AWS" and service names are
used only to describe what the console practises.
