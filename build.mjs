import { build } from 'esbuild';
import fs from 'fs';
import { fileURLToPath } from 'url';
const R = fileURLToPath(new URL('.', import.meta.url));
fs.mkdirSync(R + 'dist', { recursive: true });
await build({ entryPoints: [R + 'shared/ui.js'], bundle: true, minify: true, format: 'iife', target: 'es2020', outfile: R + 'dist/ui.js.txt', platform: 'browser', legalComments: 'none' });
await build({ entryPoints: [R + 'zecroute/worker.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', outfile: R + 'dist/zecroute.js', loader: { '.txt': 'text', '.json': 'json' }, platform: 'neutral' });
console.log('Built dist/zecroute.js', fs.statSync(R + 'dist/zecroute.js').size, 'bytes');
