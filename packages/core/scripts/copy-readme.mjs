// The README on npm is the same one shown on the GitHub front page. The root
// README.md is the real one; this copies it into the package before packing,
// so the two can never drift apart.
import { copyFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = path.join(here, '../../../README.md');
const target = path.join(here, '../README.md');

if (existsSync(source)) {
    copyFileSync(source, target);
    console.log('Copied the root README.md into the package.');
}