import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// /api/* is proxied to FastAPI, so no CORS trouble in dev. Set VITE_API_PROXY if the backend is elsewhere.
const target = process.env.VITE_API_PROXY ?? "http://localhost:8000";
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": { target, changeOrigin: true, ws: true, rewrite: (p) => p.replace(/^\/api/, "") } },
  },
});
