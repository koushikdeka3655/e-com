import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  plugins: [
    {
      name: "store-assets",
      apply: "build",
      // The storefront and existing catalog entries use these stable URLs.
      generateBundle() {
        const files = [
          "favicon.svg",
          "placeholder.svg",
          "store.jpg",
          "cormorant-garamond-license.txt",
          "inter-license.txt",
          "campaign.webp",
          "atelier.webp",
          "portrait.webp",
          "editorial.webp",
          "season-arcade.webp",
          "season-arcade-mobile.webp",
        ];
        for (const fileName of files) {
          this.emitFile({ type: "asset", fileName, source: readFileSync(fileName) });
        }
      },
    },
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/@firebase/firestore/")) return "firestore";
          if (id.includes("/@firebase/")) return "firebase";
        },
      },
    },
  },
});
