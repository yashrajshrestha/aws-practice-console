# EC2 in the emulator: checklist

Checked 2026-12-03 against aws-emulator 1.0.385 (38 API checks). Every EC2 API answers except one, but **no instance really runs** (no VM process starts).

## Part A: EC2 APIs in the emulator (practise these now)

### Instances
- [x] Run, describe, stop, start, reboot, terminate
- [x] Instance status, detailed monitoring
- [x] Change instance type while stopped
- [x] Metadata options (IMDSv2 required)
- [x] User data stored *(never runs)*
- [x] Console output and screenshot *(fake)*
- [x] AMIs, instance types, Regions, Availability Zones listed
- [ ] Create an AMI from an instance (`CreateImage`): **not supported**

### Storage (EBS)
- [x] Create, attach, detach, resize volumes
- [x] Snapshots, copy to another Region
- [x] Encryption by default, fast snapshot restore

### Networking
- [x] Elastic IPs and association
- [x] Network interfaces (ENIs)
- [x] NAT gateways, network ACLs, VPC peering, Transit Gateway
- [x] VPC endpoints, prefix lists, flow logs
- [x] EC2 Instance Connect endpoint
- [x] Key pair import (checks the key format)

### Buying options and placement
- [x] Spot requests and Spot price history
- [x] EC2 Fleet
- [x] Placement groups
- [x] Capacity reservations
- [x] Dedicated Hosts

## Part B: a fully real EC2 (first slice built: the EC2 runner, see docs/EC2-RUNNER.md)

### 1. Compute
- [x] Real machine per instance: an LXD system container (runner/ec2-runner.js)
- [x] Instance types mapped to real vCPU and memory (memory capped at 1 GiB each)
- [ ] Real Amazon Linux / Ubuntu disk images behind the AMIs
- [x] Stop, start, terminate act on the real machine (reboot not yet)
- [ ] Create an AMI from a running VM

### 2. Boot and access
- [x] User data runs at boot (cloud-init)
- [x] Metadata service at 169.254.169.254 (IMDSv1/v2, HttpTokens; role credentials built but not yet tested)
- [x] Key pair injected so SSH works (ubuntu, or ec2-user for Amazon Linux AMIs)
- [ ] Real console output and Session Manager

### 3. Storage
- [ ] EBS volumes as real disk files, attached live
- [ ] Snapshots that really copy and restore the disk
- [ ] Volume resize seen by the VM's OS

### 4. Networking
- [ ] Each subnet a real Linux bridge
- [x] Security groups enforced as nftables rules inside each machine, live (network ACLs not yet)
- [ ] Route tables, internet gateway, NAT really route traffic
- [ ] Elastic IP, public IP and private DNS reach the VM

### 5. Wiring to other services
- [ ] Auto Scaling launches and replaces real VMs
- [ ] Load balancer health checks and traffic hit the VMs
- [x] CloudWatch metrics (CPU, network) from the machines, namespace Runner/EC2
- [ ] Systems Manager agent

### 6. Laptop limits
- [ ] 13 GB RAM fits only 4–6 small VMs, not alongside other heavy jobs
- [ ] Spot interruptions, Nitro, GPUs and placement stay simulation only

## Where it stands

Part A is done: every EC2 configuration the SAA exam covers can be practised in the console today. Part B is a separate project of several weeks. For real running instances, a small personal AWS sandbox account (with a budget alarm, never the work account) is the cheaper route.
