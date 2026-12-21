// Shop languages: every list has the same entries, all filled in, and the
// pages read in each language (src/lib/i18n.js + src/lib/i18n/<lang>.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const I = require('../src/lib/i18n.js');
const CODES = ['ms', 'bn', 'hi', 'ur', 'ne', 'th'];
for (const c of CODES) require(`../src/lib/i18n/${c}.js`);
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const entries = (code) =>
  [
    ...read(`src/lib/i18n/${code}.js`).matchAll(
      /^ {4}'((?:[^'\\]|\\.)+)':\s*'((?:[^'\\]|\\.)*)',$/gm,
    ),
  ].map((m) => [m[1], m[2]]);

test('every language has the same entries, all filled in, keeping {parts}', () => {
  const base = entries('ms').map(([k]) => k);
  assert.ok(base.length > 100);
  for (const code of CODES) {
    const list = entries(code);
    assert.deepEqual(
      list.map(([k]) => k),
      base,
      `${code}: same entries as Malay`,
    );
    const parts = (s) => (s.match(/\{[a-z0-9_]+\}/gi) || []).sort().join();
    for (const [k, v] of list) {
      assert.ok(v.trim(), `${code}: "${k}" is empty`);
      assert.equal(parts(v), parts(k), `${code}: "${k}" keeps its {parts}`);
      for (const keep of ['SKU', 'WhatsApp', 'Sales App'])
        if (k.includes(keep)) assert.ok(v.includes(keep), `${code}: "${k}" keeps ${keep}`);
    }
  }
});

test('the shop pages read in each language', () => {
  const tr = (x, c) => I.translate(x, c);
  assert.equal(tr('Add to cart', 'ms'), 'Tambah ke troli');
  assert.equal(tr('Cart (3)', 'bn'), 'কার্ট (3)');
  assert.equal(
    tr('Only 4 PCS in stock (6 PCS in your cart).', 'hi'),
    'स्टॉक में केवल 4 PCS है (आपके कार्ट में 6 PCS)।',
  );
  assert.equal(tr('Bulk from RM12.50', 'th'), 'ซื้อมากเริ่ม RM12.50');
  assert.equal(tr('Save RM1.20 (10% off)', 'ur'), 'RM1.20 بچائیں (10% رعایت)');
  assert.equal(tr('📂 All Categories (12)', 'ne'), '📂 सबै वर्ग (12)');
  assert.equal(tr('Delivery method *', 'ms'), 'Kaedah penghantaran *');
  assert.equal(tr('Send again in 30s', 'th'), 'ส่งอีกครั้งใน 30 วินาที');
  assert.equal(I.LANGS.ur.dir, 'rtl', 'Urdu reads right to left');
});

test('the picker: languages load after the page starts; admins turn them on', () => {
  const nav = read('src/app/language-picker.tsx');
  assert.match(
    nav,
    /useEffect\(\(\) => \{\s*loadLanguages\(\)/,
    'loaded after the page has started',
  );
  assert.match(nav, /pickerLanguages\(i18n, turnedOn, role === 'admin'\)/);
  assert.match(
    nav,
    /turnedOn\.length > 0 \|\| i18n\.lang !== 'en'/,
    'no picker until a language is turned on',
  );
  assert.match(read('src/app/footer.tsx'), /<LanguagePicker \/>/, 'at the bottom of every page');
  assert.doesNotMatch(read('src/app/nav.tsx'), /Language|pickerLanguages/, 'not in the header');
  assert.match(read('src/app/admin/settings.tsx'), /Languages customers can choose/);
  assert.match(read('src/app/admin/settings.tsx'), /Review the shop in a language/);
  assert.match(read('src/lib/types.ts'), /languages\?: string\[\];/);
  // The shop never imports the engine up front (it would change the page before React takes over)
  for (const f of ['src/app/layout.tsx', 'src/lib/store.tsx', 'src/app/page.tsx'])
    assert.doesNotMatch(read(f), /i18n/);
});
