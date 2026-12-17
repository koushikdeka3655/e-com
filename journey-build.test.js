// Build the real storefront with isolated emulator endpoints for the journey test.
import { build } from 'vite';
import { readFileSync } from 'node:fs';

await build({
  configFile:false, publicDir:false, logLevel:'error',
  build:{outDir:'node_modules/.vite-journey-build',emptyOutDir:false,minify:false,rollupOptions:{output:{manualChunks(id){if(id.includes('/@firebase/firestore/')) return 'firestore';if(id.includes('/@firebase/')) return 'firebase';}}}},
  plugins:[
    {
      name:'journey-emulators', enforce:'pre',
      transform(source,file) {
        if (!file.endsWith('/firebase.js')) return;
        return source.replace(/const firebaseConfig = \{[^}]+\};/,
          'const firebaseConfig = { projectId: "demo-velora", apiKey: "demo-only" };')
          .replace('const signInWithPopup =', `import {connectAuthEmulator} from "firebase/auth";
            connectAuthEmulator(auth, "http://127.0.0.1:9099", {disableWarnings:true});
            const signInWithPopup =`)
          .replace('const db = getFirestore(app);', `import {connectFirestoreEmulator} from "firebase/firestore";
            const db = getFirestore(app);
            connectFirestoreEmulator(db, "127.0.0.1", 8180);`);
      }
    },
    {
      name:'journey-assets',
      generateBundle() {
        for (const fileName of ['favicon.svg','placeholder.svg','store.jpg','cormorant-garamond-license.txt',
          'inter-license.txt','campaign.webp','atelier.webp','portrait.webp','editorial.webp',
          'season-arcade.webp','season-arcade-mobile.webp'])
          this.emitFile({type:'asset',fileName,source:readFileSync(fileName)});
      }
    }
  ]
});
