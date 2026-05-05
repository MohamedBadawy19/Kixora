import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    basicSsl(), // Enables HTTPS — required for Web Bluetooth on mobile Chrome
  ],
  server: {
    host: true,   // expose on all network interfaces (LAN)
    port: 5173,
    https: true,  // self-signed cert — phone will warn once, then works
  },
})
