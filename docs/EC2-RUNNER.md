# EC2 runner: real machines for emulator instances

The emulator only stores EC2 settings. The **EC2 runner** (`runner/ec2-runner.js`) reads them and boots a real Linux machine on this laptop for each opted-in instance, using **LXD system containers** (about 150 MB RAM each).

## One-time setup

```bash
sudo snap install lxd
sudo usermod -aG lxd "$USER"
sudo lxd init --minimal
```

## Run it

```bash
~/aws-practice-console/runner/start.sh
```

Options: `RUNNER_MAX=4` (machines running at once), `RUNNER_MEM_MIB=1024` (memory cap each), `RUNNER_SCOPE=tagged|all`.

Only instances tagged **`ec2-runner = on`** run for real. The launch wizard adds the tag (toggle **Run on this laptop**), and the instance page has the same toggle under **Real machine (EC2 runner)**.

## What is real

| EC2 feature | How |
|---|---|
| Instance | LXD container named after the instance ID, Ubuntu 24.04 image |
| Instance type | `limits.cpu` and `limits.memory` from DescribeInstanceTypes (memory capped) |
| Run, stop, start, terminate | Follows the emulator state every 5 s |
| User data | cloud-init runs it once at first boot, as root |
| Key pair | Public key installed for `ubuntu` (and `ec2-user` for Amazon Linux AMIs) |
| Metadata service | `169.254.169.254` is redirected to a service on the bridge (port 8169). IMDSv2 tokens, `HttpTokens=required` and `HttpEndpoint=disabled` are honoured |
| Security groups | Turned into nftables rules inside each machine (default deny, stateful). Rules referencing another security group use that group's machine IPs. Changes apply within 5 s |
| CloudWatch | CPUUtilization, NetworkIn and NetworkOut every 60 s, namespace `Runner/EC2` (the emulator, like AWS, refuses custom metrics in `AWS/` namespaces) |

## Not yet

Reboot, real Amazon Linux images, EBS volumes as disks, subnet bridges and routing (internet gateway, NAT), Elastic IP forwarding, load balancer traffic, network ACLs. See `docs/EC2-CHECKLIST.md`.

## Notes

- Root inside a machine can flush its own firewall rules; on AWS it cannot. Fine for practice.
- SSH uses the machine IP on the LXD bridge (10.202.99.x), reachable from WSL.
- Stopping the runner (Ctrl-C) stops all its machines to free memory. After an emulator restart, machines for instances that no longer exist are deleted.
- Status is written to `~/ec2-runner/state.json`, which the console reads through `/api/ec2-runner`.

## Tested 2026-12-04

SSH with an imported key pair; user data wrote a file and started a web server; IMDSv1 refused with 401 when tokens were required, IMDSv2 answered; the default security group blocked SSH until a port 22 rule was added, then allowed it within 8 s; stop, start and terminate followed the emulator; CPU metrics arrived in CloudWatch.
