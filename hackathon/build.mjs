import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const at = p => fileURLToPath(new URL(p, import.meta.url));
await build({ entryPoints: ['app', 'verify', 'prover-worker'].map(n => at(`ui/${n}.js`)), outdir: at('public/private'), bundle: true, minify: true, format: 'esm', target: 'es2022', external: ['/private/prover.js'], legalComments: 'none', logLevel: 'warning' });
