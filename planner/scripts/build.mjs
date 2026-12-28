// The page itself needs no build. This copies in the converter that opens iPhone
// HEIC photos in browsers that can't; the page loads it only when one turns up.
import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
await mkdir(`${root}public/vendor`, { recursive: true });
await copyFile(fileURLToPath(import.meta.resolve('heic-to')), `${root}public/vendor/heic-to.js`);
console.log('Copied public/vendor/heic-to.js');
