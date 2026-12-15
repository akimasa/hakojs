import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: "static",
  build: {
    outDir: "dist/web",
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "vendor-react",
              test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/,
              priority: 40,
            },
            {
              name: "index",
              tags: ["$initial"],
              priority: 30,
            },
            {
              name: "en",
              test: /src[\\/]i18n[\\/]locales[\\/]en\.ts$/,
              priority: 25,
            },
            {
              name: "island",
              test: /src[\\/]web[\\/]pages[\\/](LoginPage|IslandPage)\.tsx$/,
              priority: 20,
            },
            {
              name: "pages",
              test: /src[\\/]web[\\/]pages[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3000",
        changeOrigin: true,
      },
    },
  },
});
