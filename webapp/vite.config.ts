import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  base: process.env.GITHUB_ACTIONS ? "/Sales-Data-Dashboard/" : "/",
  build: {
    rollupOptions: {
      output: {
        manualChunks: (id) =>
          /node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id) ? "vendor" : /node_modules\/(recharts|d3-)/.test(id) ? "charts" : undefined,
      },
    },
  },
});
