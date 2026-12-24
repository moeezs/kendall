import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "./",
  // The app's dev server uses the default cache, and sharing it breaks both when they run together.
  cacheDir: "../node_modules/.vite-landing",
  server: { port: 1430, strictPort: true },
  build: { outDir: "dist", emptyOutDir: true },
});
