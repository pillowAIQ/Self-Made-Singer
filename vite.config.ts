/// <reference types="vitest" />
import { defineConfig } from 'vite';
import mkcert from 'vite-plugin-mkcert';

// Vite config for Self-Made-Singer.
// - host: true exposes the dev server on the LAN so phones can reach it for
//   real-device getUserMedia testing (D-04 / plan 02 Task 4 real-device checklist).
// - mkcert: mints a trusted local CA so https://<lan-ip>:<port>/ works without
//   browser warnings; getUserMedia refuses non-localhost non-HTTPS origins.
//   NOTE: the mkcert *binary* must be installed at the system level
//   (choco install mkcert / brew install mkcert). If it is missing, the plugin
//   surfaces a clear error at first `npm run dev`; the user installs it then.
export default defineConfig({
  plugins: [mkcert()],
  server: {
    host: true,
  },
});
