// "Order again" from the account page: the quick order page reads the link's
// ?lines= exactly (src/lib/quick-order.ts readReorder) and fills the order in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const I = require('../src/lib/i18n.js');
for (const c of ['ms', 'bn', 'hi', 'ur', 'ne', 'th']) require(`../src/lib/i18n/${c}.js`);
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('the quick order page fills in an order from the account page link', () => {
  const q = read('src/lib/quick-order.ts');
  assert.match(
    q,
    /export function readReorder\(lines: string, products: Product\[\]\): ParsedLine\[\]/,
  );
  assert.match(
    q,
    /const \[code = '', q = '', u = ''\] = line\.split\('\\t'\)/,
    'exact form: code, quantity, unit',
  );
  assert.match(q, /p\.id\.toLowerCase\(\) === c\.toLowerCase\(\)/, 'the product id first');
  const page = read('src/app/quick-order/page.tsx');
  assert.match(page, /new URLSearchParams\(window\.location\.search\)/);
  assert.match(page, /const parsed = readReorder\(lines, products\);/);
  assert.match(page, /reorderDone\.current = true;/, 'only once');
  assert.match(
    page,
    /addItems\(rowItems\(\), 'your order'\)/,
    'the customer still checks and adds it',
  );
});

test('the message reads in each language', () => {
  assert.equal(
    I.translate('Your order ORD-AB12 is below: check it, then add it to your cart.', 'ms'),
    'Pesanan anda ORD-AB12 ada di bawah: semak, kemudian tambah ke troli.',
  );
  assert.equal(
    I.translate('Your order is below: check it, then add it to your cart.', 'th'),
    'คำสั่งซื้อของคุณอยู่ด้านล่าง: ตรวจสอบ แล้วเพิ่มลงในรถเข็น',
  );
});
