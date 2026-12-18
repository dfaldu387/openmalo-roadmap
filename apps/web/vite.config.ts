import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The API runs on its own port in development. Proxying /api keeps the browser
// on one origin, so the session cookie is same-origin and never shared cross-site.
export default defineConfig({
  plugins: [react()],
  server: {
    // 5173 is often taken by other local apps. Fail loudly rather than drift.
    port: 5174,
    strictPort: true,
    proxy: {
      "/api": {
        target: process.env.VITE_API_BASE_URL ?? "http://localhost:4000",
        changeOrigin: false,
      },
    },
  },
});
