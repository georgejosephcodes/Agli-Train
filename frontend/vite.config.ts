import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `npm run dev` expects the API from `python3 local_server.py` on port 8000.
const api = "http://127.0.0.1:8000";
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/pairs": api, "/trips": api, "/health": api } },
  build: { chunkSizeWarningLimit: 1400 }, // three.js, loaded after the page works
});
