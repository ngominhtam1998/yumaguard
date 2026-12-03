import { mkdirSync, copyFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = resolve(root, 'src');
const outDir = resolve(root, 'docs', 'lib');

mkdirSync(outDir, { recursive: true });
for (const file of ['scale.mjs', 'rpc.mjs', 'yuma.mjs']) {
  copyFileSync(resolve(srcDir, file), resolve(outDir, file));
}
console.log('Synced src/{scale,rpc,yuma}.mjs -> docs/lib/');
