# Practice Console

A free practice console for the local AWS Emulator, built with Cloudscape (the open-source
design system the real AWS console uses). It is not AWS and is not connected to any real account.

## Run

```bash
~/aws-practice-console/start.sh     # starts the emulator, then the console
```

Open http://127.0.0.1:5180

## What it does

- **EC2**: list instances, start / stop / terminate, and a 5-step **Launch instance** wizard
  (image, type, network, IAM role, review) that also shows the equal CLI command.
- **S3**: create and delete buckets, versioning, upload and delete objects.
- **VPC**: VPCs and subnets, with a Public / Private label that explains the deciding route.
- **Create VPC**: one form builds the VPC, public and private subnets in 1 or 2 zones, the internet
  gateway, route tables, an optional NAT gateway and an S3 gateway endpoint, with a live preview.
- **Exam notes**: a side panel on every page with the SAA-C03 reasoning.

## How it works

```
Browser (Cloudscape + React)  ->  /api (server/api.js, AWS SDK)  ->  AWS Emulator https://127.0.0.1:9297
```

The browser cannot call the emulator directly (private certificate, signed requests, keys that
change on every start), so `server/api.js` reads the emulator's own keys and forwards the calls.

## Safety

- Listens on 127.0.0.1 only.
- The endpoint is fixed to the local emulator; keys come only from `~/.aws/emulator/<port>/`.
- Refuses to work unless the account is the emulator's fake `000000000000`.

## Limits

- Instances are records in the emulator. You cannot log in to them.
- Restarting the emulator clears everything.
- Only EC2, S3, IAM, SSM and STS are wired up. Add a service in `server/api.js` and a page in `src/pages/`.
