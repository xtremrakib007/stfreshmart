// A shop in another country: its own QR payment name, no Malaysian online
// banking (Billplz / FPX), and its own laws in the terms. A Malaysian shop
// reads exactly as before, so its translations still match.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const local = read('src/lib/local.ts');
const pay = require('../functions/local-pay.js');

test('the shop and the server name the same QR for each country', () => {
  const block = local.slice(
    local.indexOf('const QR'),
    local.indexOf('};', local.indexOf('const QR')),
  );
  const shop = Object.fromEntries(
    [...block.matchAll(/(\w{2}): '([^']+)'/g)].map((m) => [m[1], m[2]]),
  );
  assert.deepEqual(shop, pay.QR);
  assert.equal(pay.qrName('MY'), 'DuitNow QR');
  assert.equal(pay.qrName('BD'), 'Bangla QR');
  assert.equal(pay.qrName('XX'), 'QR payment');
  assert.equal(pay.onlineBanking('MY'), true);
  assert.equal(pay.onlineBanking('SG'), false);
  assert.match(local, /export const ONLINE_BANKING = code === 'MY';/);
});

test('no Malaysian payment names or laws written into the pages', () => {
  for (const f of [
    'checkout/page.tsx',
    'admin/settings.tsx',
    'admin/orders.tsx',
    'delivery/page.tsx',
    'about/page.tsx',
    'track/page.tsx',
    'terms/page.tsx',
  ]) {
    const s = read('src/app/' + f);
    assert.doesNotMatch(
      s
        .split('\n')
        .filter((l) => !/^\s*\/\//.test(l))
        .join('\n'),
      /DuitNow/,
      f,
    );
  }
  const terms = read('src/app/terms/page.tsx');
  assert.doesNotMatch(terms, /Malaysia/);
  for (const k of ['QR_NAME', 'CONSUMER_LAW', 'LAW_OF', 'PRIVACY_LAW', 'COUNTRY_NAME'])
    assert.match(terms, new RegExp('\\$\\{' + k + '\\}'), k);
  const signup = read('src/app/signup/page.tsx');
  assert.doesNotMatch(signup, /SST|SSM/);
  assert.match(signup, /field\('taxNo', TAX_LABEL/);
  assert.match(local, /regLabel/, 'the country list’s own tax label');
});

test('online banking is offered only in Malaysia', () => {
  const checkout = read('src/app/checkout/page.tsx');
  assert.match(checkout, /const onlinePay = !!settings\.onlinePay && ONLINE_BANKING;/);
  assert.doesNotMatch(checkout, /\(settings\.onlinePay \?/);
  assert.match(read('src/app/admin/settings.tsx'), /\{ONLINE_BANKING && <OnlinePay \/>\}/);
  const fn = read('functions/index.js');
  assert.match(fn, /if \(!localPay\.onlineBanking\(LOC\.code\)\)/, 'the server refuses it too');
  assert.match(fn, /`Payment: \$\{QR_NAME\}, ref/);
});

test('a Malaysian shop keeps its translated wording', () => {
  const ms = read('src/lib/i18n/ms.js');
  const qr = 'DuitNow QR';
  for (const s of [
    `Cash on delivery or ${qr}.`,
    `Pay cash on delivery or by ${qr}`,
    `Cash on delivery (or when you collect), or by ${qr} when you place the order.`,
    `Paid by ${qr}`,
    `Paid by ${qr} (we are checking it)`,
  ])
    assert.ok(ms.includes(`'${s}'`), s);
  // Each changed sentence is one piece of text (translations match whole text pieces).
  assert.match(read('src/app/delivery/page.tsx'), /\{`Cash on delivery or \$\{QR_NAME\}\.`\}/);
  assert.match(read('src/app/about/page.tsx'), /\{`Pay cash on delivery or by \$\{QR_NAME\}`\}/);
});
