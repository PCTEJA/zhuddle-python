import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import assistantDev from './server/dev-assistant.mjs';

export default defineConfig({
  site: "https://zhuddle.com",
  output: "static",
  security: {
    csp: {
      directives: ["default-src 'self'", "base-uri 'none'", "object-src 'none'", "form-action 'none'", "frame-src 'none'"],
    },
  },
  integrations: [react()],
  vite: { plugins: [assistantDev()] },
  devToolbar: { enabled: false },
});
