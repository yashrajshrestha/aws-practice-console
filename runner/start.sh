#!/bin/bash
# Start the EC2 runner (needs LXD: sudo snap install lxd && sudo lxd init --minimal).
# Options: RUNNER_MAX=4 (instances running at once), RUNNER_MEM_MIB=1024 (memory cap each).
cd "$(dirname "$0")/.." || exit 1
export PATH=/snap/bin:$PATH
if id -nG | grep -qw lxd; then exec node runner/ec2-runner.js; fi
exec sg lxd -c "node runner/ec2-runner.js"
