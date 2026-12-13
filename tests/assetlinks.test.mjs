// The website's Digital Asset Links for the Android app (scripts/assetlinks.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {assetLinks, parseFingerprints, write} from '../scripts/assetlinks.mjs';

const A = 'AB:'.repeat(31) + 'CD';
const B = '01'.repeat(32);

test('fingerprints: with or without colons, any case, no repeats; others refused', () => {
  assert.deepEqual(parseFingerprints(`${A.toLowerCase()}, ${B}\n${A}`), [
    A,
    B.match(/../g).join(':'),
  ]);
  assert.deepEqual(parseFingerprints(''), []);
  assert.throws(() => parseFingerprints('AB:CD'), /Not a SHA-256 fingerprint/);
});

test('statements name the app package and its keys', () => {
  const s = assetLinks('com.sairahtrading.shop', [A]);
  assert.equal(s[0].relation[0], 'delegate_permission/common.handle_all_urls');
  assert.deepEqual(s[0].target, {
    namespace: 'android_app',
    package_name: 'com.sairahtrading.shop',
    sha256_cert_fingerprints: [A],
  });
  assert.throws(() => assetLinks('not a package', [A]), /package name/);
});

test('written into the built site only when fingerprints are set', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assetlinks-'));
  assert.equal(write(dir, {}), null);
  const f = write(dir, {TWA_SHA256_FINGERPRINTS: A});
  assert.equal(f, path.join(dir, '.well-known', 'assetlinks.json'));
  assert.equal(
    JSON.parse(fs.readFileSync(f, 'utf8'))[0].target.package_name,
    'com.sairahtrading.shop',
  );
});

test('the app and the website agree: package, address and link handling', () => {
  const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const props = Object.fromEntries(
    read('android-twa/twa.properties')
      .split('\n')
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => l.split('=')),
  );
  assert.equal(props.packageId, 'com.sairahtrading.shop');
  assert.equal(`https://${props.host}`, /SITE = '([^']+)'/.exec(read('src/lib/site.ts'))[1]);
  const manifest = read('android-twa/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:autoVerify="true"/);
  assert.match(manifest, /asset_statements/);
  assert.match(read('.github/workflows/deploy.yml'), /node scripts\/assetlinks\.mjs out/);
});
