import { statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The size of the unzipped DuckDB engine, so the SQL page can show how much of it has arrived.
  define: { __ENGINE_BYTES__: statSync(fileURLToPath(new URL("node_modules/@duckdb/duckdb-wasm/dist/duckdb-eh.wasm", import.meta.url))).size },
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
