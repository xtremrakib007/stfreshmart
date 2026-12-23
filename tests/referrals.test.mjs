// Refer a business (functions/referrals.js): codes, who may refer, and the
// wiring in registerBusiness, orderLoyalty, myReferral and cancelReferral.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const R = require('../functions/referrals.js');

test('codes: 6 easy-to-read characters; typed codes are cleaned', () => {
  let i = 0;
  const seq = [0, 0.5, 0.99, 0.1, 0.2, 0.3];
  const code = R.newCode(() => seq[i++]);
  assert.match(code, /^[A-Z2-9]{6}$/);
  assert.doesNotMatch(R.ALPHABET, /[01OIL]/);
  assert.equal(R.cleanCode(' ab3-k7m '), 'AB3K7M');
  assert.equal(R.cleanCode('AB0K7M'), '', 'no zero');
  assert.equal(R.cleanCode('ABC'), '');
  assert.equal(R.cleanCode(null), '');
});

test('only an approved, active customer refers, and never itself', () => {
  const ok = {role: 'customer', active: true};
  assert.equal(R.canRefer(ok, 'm1', 'm2'), true);
  assert.equal(R.canRefer(ok, 'm1', 'm1'), false);
  assert.equal(R.canRefer({...ok, signupPending: true}, 'm1', 'm2'), false);
  assert.equal(R.canRefer({...ok, active: false}, 'm1', 'm2'), false);
  assert.equal(R.canRefer({role: 'staff', active: true}, 's1', 'm2'), false);
  assert.equal(R.canRefer(null, 'm1', 'm2'), false);
  assert.match(R.shareText('ST Freshmart', 'https://x/signup?ref=AB'), /ST Freshmart.*\?ref=AB/);
});

test('wiring: sign-up remembers the referrer; first delivery rewards both once', () => {
  const src = fs.readFileSync(new URL('../functions/index.js', import.meta.url), 'utf8');
  assert.match(src, /const refCode = referrals\.cleanCode\(req\.data\.ref\);/);
  assert.match(src, /referrals\.canRefer\(r\.data\(\), rUid, uid\)/);
  assert.match(src, /status: 'signed_up',/);
  assert.match(src, /await referralReward\(uid, cfg, event\.params\.id\);/);
  assert.match(src, /if \(!r\.exists \|\| r\.data\(\)\.status !== 'signed_up'\) return;/, 'once');
  assert.match(src, /tx\.update\(refRef, \{status: 'rewarded'/);
  assert.match(
    src,
    /exports\.cancelReferral = onCall\(opt, async \(req\) => \{\n  await guard\(req\);/,
  );
  assert.match(src, /exports\.myReferral = onCall\(opt/);
  const rules = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.match(
    rules,
    /match \/referrals\/\{id\} \{[^}]*resource\.data\.referrer == request\.auth\.uid\);\n      allow write: if false;/,
  );
  assert.doesNotMatch(rules, /match \/referralCodes/, 'codes are for functions only');
});
