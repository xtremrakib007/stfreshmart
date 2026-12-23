// Barcode scanning works on every browser: the built-in reader where there
// is one, else a reader the shop serves itself (never a CDN).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('falls back to the bundled reader, served by the shop itself', () => {
  const scan = read('src/app/scan.tsx');
  assert.match(scan, /await import\('barcode-detector\/ponyfill'\)/);
  assert.match(
    scan,
    /file\.endsWith\('\.wasm'\) \? '\/scanner\/zxing_reader\.wasm' : prefix \+ file/,
  );
  // Uses the built-in reader only when it reads the shop's barcode types.
  assert.match(scan, /getSupportedFormats/);
  // No longer gives up on browsers without a built-in reader (iPhone, iPad).
  assert.doesNotMatch(scan, /This browser cannot scan barcodes/);
  // A re-render does not restart the camera.
  assert.match(scan, /done\.current\(code\)/);
});

test('the reader is copied into the site before every build', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts.prebuild, 'node scripts/copy-scanner.mjs');
  assert.ok(pkg.dependencies['barcode-detector']);
  assert.match(read('scripts/copy-scanner.mjs'), /zxing-wasm\/reader\/zxing_reader\.wasm/);
  assert.match(read('.gitignore'), /^public\/scanner\/$/m);
});

test('the scanner opens over the whole page and the video starts on iPhone', () => {
  const scan = read('src/app/scan.tsx');
  // Not inside the header: its backdrop blur would trap the window in it.
  assert.match(scan, /createPortal\(\s*<Scanner/);
  assert.match(scan, /document\.body,/);
  // Safari needs real attributes, and a tap when it won't start by itself.
  for (const a of ["'muted'", "'playsinline'", "'autoplay'"])
    assert.ok(scan.includes(`v.setAttribute(${a}, '')`), a);
  assert.match(scan, /Tap to start the camera/);
  // Reads from a still of each frame.
  assert.match(scan, /ctx\.drawImage\(v, 0, 0, canvas\.width, canvas\.height\)/);
  assert.match(scan, /det\.detect\(canvas\)/);
});
