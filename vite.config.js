import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  plugins: [{
    name: "store-assets",
    apply: "build",
    // The storefront and existing catalog entries use these stable URLs.
    generateBundle() {
      const files = [
        "favicon.svg", "placeholder.svg", "store.jpg",
        "cormorant-garamond-license.txt", "plus-jakarta-sans-license.txt"
      ];
      for (const fileName of files) {
        this.emitFile({ type: "asset", fileName, source: readFileSync(fileName) });
      }
    }
  }],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/@firebase/firestore/")) return "firestore";
          if (id.includes("/@firebase/")) return "firebase";
        }
      }
    }
  }
});
