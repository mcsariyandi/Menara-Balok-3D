import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // path relatif: jalan di Vercel, di subfolder, dan di WebView APK (assets/www)
  base: "./",
  plugins: [react(), tailwindcss()],
  build: { chunkSizeWarningLimit: 3000, assetsInlineLimit: 0 },
});
