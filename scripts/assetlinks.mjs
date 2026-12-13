// Writes out/.well-known/assetlinks.json, which tells Android that the shop's
// app (android-twa/) belongs to this website, so the app opens the shop full
// screen with no address bar. Run after `npm run build` (the deploy workflow
// does). Settings (repository variables, Settings → Secrets and variables →
// Actions → Variables):
//   TWA_SHA256_FINGERPRINTS  the app's SHA-256 certificate fingerprints,
//                            comma-separated: the upload key's (printed by the
//                            Android app workflow) and the app signing key's
//                            (Play Console → Test and release → App integrity)
//   TWA_PACKAGE              optional, default com.sairahtrading.shop
// With no fingerprints nothing is written (the website works the same; the
// app would show an address bar).
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const DEFAULT_PACKAGE = 'com.sairahtrading.shop';
const FP = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const PKG = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i;

/** Fingerprints from the setting: 'AA:BB…' (or without colons), upper case, no repeats. */
export function parseFingerprints(text) {
  const out = [];
  for (const raw of String(text || '').split(/[\s,;]+/)) {
    if (!raw) continue;
    let v = raw.trim().toUpperCase();
    if (/^[0-9A-F]{64}$/.test(v)) v = v.match(/../g).join(':');
    if (!FP.test(v)) throw new Error(`Not a SHA-256 fingerprint: ${raw}`);
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

/** The assetlinks.json statements for the app. */
export function assetLinks(pkg, fingerprints) {
  if (!PKG.test(pkg)) throw new Error(`Not an Android package name: ${pkg}`);
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: fingerprints},
    },
  ];
}

export function write(outDir, env = process.env) {
  const fps = parseFingerprints(env.TWA_SHA256_FINGERPRINTS);
  if (!fps.length) return null;
  const file = path.join(outDir, '.well-known', 'assetlinks.json');
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(
    file,
    JSON.stringify(assetLinks(env.TWA_PACKAGE || DEFAULT_PACKAGE, fps), null, 2) + '\n',
  );
  return file;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = write(process.argv[2] || 'out');
  console.log(
    file
      ? `Wrote ${file}`
      : 'No TWA_SHA256_FINGERPRINTS set: no assetlinks.json (the Android app shows an address bar).',
  );
}
