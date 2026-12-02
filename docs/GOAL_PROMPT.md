# Goal prompt: AWS console emulator (one service per run)

Paste everything below the line into Claude Code, opened in `~/aws-practice-console`.
Run it again for the next service. Progress lives in `docs/ROADMAP.md`.

---

## Goal

Grow `~/aws-practice-console` into a practice AWS console for the SAA-C03 exam. Use the same page
layouts, wizards and tables as today's AWS Management Console, built with Cloudscape
(`@cloudscape-design/components`, the open-source design system AWS uses), and connected to the
local AWS Emulator (https://127.0.0.1:9297, fake account 000000000000).

**This run: build exactly one service**, the first unchecked one in `docs/ROADMAP.md`. If the file
does not exist, create it from the service list below, then build the first service.

## What is already there (read before changing anything)

- `server/api.js`: Vite middleware bridge. It reads emulator keys from `~/.aws/emulator/9297/`,
  refuses any account other than 000000000000, serves only 127.0.0.1, needs the
  `x-practice-console: 1` header, and allows only the SDK clients listed in `SERVICES`. To add a
  service, install its `@aws-sdk/client-*` package and add it to `SERVICES`. Keep every guard.
- `src/api.js`: `aws(service, command, input)`.
- `src/App.jsx`: hash router, side navigation, `useNotify`, `useHelp` (the "Exam notes" panel),
  recently visited.
- Pages to copy patterns from: `Instances.jsx` / `InstanceDetail.jsx` (list → detail with tabs),
  `LaunchInstance.jsx` / `CreateRole.jsx` (wizards), `PolicyEditor.jsx` (editor + live test),
  `InstanceTerminal.jsx` + `awscli.js` (terminal; `aws` commands checked against the instance role).
- `Home.jsx`: Console Home widgets. Register each new service in its `SERVICES` map and in
  "Build a solution".

## Steps for the service

1. **Probe the emulator first.** Write a script in the scratchpad that sources `~/aws-emu/env.sh`,
   stops unless the account is 000000000000, then calls each API the console pages will need, and
   cleans up after itself. Record in `docs/ROADMAP.md` what works, what returns "not implemented",
   and what behaves differently from real AWS.
2. **Map the real console.** Write down the real console's pages for this service: service landing
   or dashboard, resource list, detail page tabs, create wizard steps, the Actions menu, and the
   delete confirmation. Match its names, order and wording. Keep it short.
3. **Build the pages** under `src/pages/<service>/`, using the Cloudscape patterns:
   - List: full-page `Table` with a text or property filter, counter, refresh, Actions dropdown,
     primary Create button, empty state.
   - Detail: breadcrumbs, summary `KeyValuePairs`, then `Tabs`.
   - Create: `Wizard` or `Form` with real validation, a review step, and a "CLI equivalent" block.
   - Delete: a modal where you type the resource name, like AWS. Clean up dependent resources the
     way the real console does, or explain why it is blocked.
   - Errors: show the emulator's real error in a Flashbar. Never fake success.
   - Features the emulator lacks: show the control disabled, with "Not available in the emulator"
     and the exam point it would teach.
4. **Exam notes.** Each page sets `useHelp(...)` with short SAA notes for that page: limits, cost,
   high availability, security, and "which service when". Use the question bank in
   `~/aws-emu/saa-study/` to choose what matters.
5. **Connect it up.** Add side-nav entries, routes, recently visited titles, a Console Home "Build a
   solution" task, links from related pages (for example, an RDS subnet group links to its VPC
   subnets), and terminal support in `awscli.js` if the service has CLI commands worth practising.
6. **Test in Claude in Chrome** (not the built-in browser) at http://127.0.0.1:5180:
   create → view → change → delete, plus one error case. Check the console has no errors. If the
   emulator or dev server is down, start them: `~/aws-emu/start.sh`, then `npm run dev`.
7. **Finish:** tick the service in `docs/ROADMAP.md` with a 3-line note (done, emulator gaps, next
   ideas), commit with a clear message, and do not push unless asked.

## Service order (SAA weight first)

1. VPC (complete it): route tables, internet gateways, NAT gateways, security groups, NACLs, VPC endpoints, peering
2. EC2 extras: security groups, key pairs, AMIs, EBS volumes and snapshots, Elastic IPs, launch templates
3. Elastic Load Balancing: ALB, NLB, target groups, listeners
4. Auto Scaling: groups, launch templates, scaling policies
5. RDS: subnet groups, DB instances, Multi-AZ, read replicas, snapshots
6. DynamoDB: tables, items, indexes, capacity modes, TTL, streams
7. S3 (complete it): bucket policy editor, lifecycle rules, replication, encryption, static website, presigned URLs
8. Lambda: functions, triggers, environment variables, execution role
9. SQS and SNS: queues (standard and FIFO, DLQ), topics and subscriptions
10. CloudWatch: metrics, alarms, log groups
11. Route 53: hosted zones, records, routing policies, health checks
12. CloudFront: distributions, origins (S3 with OAC), behaviours
13. KMS and Secrets Manager: keys, key policies, secrets, rotation
14. IAM (complete it): users, groups, MFA, permission boundaries, password policy
15. API Gateway, EventBridge, Step Functions
16. EFS, ECS/ECR, Kinesis, CloudTrail, AWS Organizations (SCPs), Backup

## Rules (do not break)

- Only ever talk to the emulator. Check for account 000000000000 before any script. Never use the
  default WSL AWS profile (it is a work account).
- No AWS logos, product icons or trademarks in the UI. The top bar keeps "Practice Console" and
  "Local emulator, not real AWS". Cloudscape components are fine (Apache 2.0).
- Public npm only (the project `.npmrc`). No work or company packages, design systems or registries.
- Do not put the word "Claude" or any Jira ticket number in source files (a git hook blocks it).
- One dev server and the emulator only. No Docker, no second emulator. The laptop has 13 GB and no GPU.
- Keep files small: one folder per service, shared helpers in `src/lib/`.
- Plain, short UI text and exam notes, in simple English.

## Done means

- [ ] Every page of the service works end to end against the emulator, tested in Chrome
- [ ] Emulator gaps are shown honestly in the UI and recorded in `docs/ROADMAP.md`
- [ ] Exam notes on every page; the service is in the side nav, Console Home and recently visited
- [ ] No console errors; `npm run build` passes
- [ ] One commit for the service, not pushed
- [ ] A 5-line summary at the end: what was built, what the emulator could not do, next service
