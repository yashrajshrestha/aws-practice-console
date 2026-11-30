#!/bin/bash
# Start the emulator (if needed) and the practice console at http://127.0.0.1:5180
~/aws-emu/start.sh
cd "$(dirname "$0")" && npm run dev
