// Copies the barcode reader (zxing-wasm) into public/ so the shop serves it
// itself: the camera scanner works on iPhone/iPad Safari and Firefox, which
// have no built-in BarcodeDetector. Runs before `next dev` and `next build`.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const from = require.resolve('zxing-wasm/reader/zxing_reader.wasm');
const to = path.join(process.cwd(), 'public/scanner/zxing_reader.wasm');
fs.mkdirSync(path.dirname(to), {recursive: true});
fs.copyFileSync(from, to);
console.log('Barcode reader copied to public/scanner/');
