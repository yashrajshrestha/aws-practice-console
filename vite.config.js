import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { apiHandler } from './server/api.js'

// One command runs both the page and the local bridge to the emulator.
const emulatorBridge = () => ({
  name: 'emulator-bridge',
  configureServer(server) {
    server.middlewares.use('/api', apiHandler)
  }
})

export default defineConfig({
  plugins: [react(), emulatorBridge()],
  // Listen on this machine only, never on the network.
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: true,
    // Edits saved from Windows into WSL do not raise file events, so poll for changes.
    watch: { usePolling: true, interval: 500 }
  }
})
