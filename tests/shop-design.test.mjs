// Shop design: search in the header on every page, plain section titles,
// photo category tiles, one discount badge, and the cart and checkout
// summaries.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('the header has the search box, on phones and computers', () => {
  const nav = read('src/app/nav.tsx');
  assert.match(nav, /<HeaderSearch className="hidden max-w-xl flex-1 md:block" \/>/);
  assert.match(nav, /<div className="px-4 pb-2\.5 md:hidden">\s*<HeaderSearch \/>/);
  const hs = read('src/app/header-search.tsx');
  assert.match(hs, /role="search"/);
  assert.match(hs, /router\.push\(text \? `\/\?q=\$\{encodeURIComponent\(text\)\}` : '\/'\)/);
  // The catalogue tells the header when it changes the address.
  assert.match(read('src/app/page.tsx'), /window\.dispatchEvent\(new Event\(URL_EVENT\)\)/);
});

test('home: plain titles, photo category tiles, "1 product"', () => {
  const home = read('src/app/page.tsx');
  assert.doesNotMatch(home, /CAT_EMOJIS|emojiFor|title="🔥|title="⭐|title="🔁/);
  assert.match(home, /src=\{c\.image\}/);
  assert.match(home, /n === 1 \? '1 product' : `\$\{n\} products`/);
});

test('cards: one discount badge, clear Add buttons', () => {
  const card = read('src/app/product-card.tsx');
  assert.equal((card.match(/bg-label/g) || []).length, 1);
  assert.match(card, /addLabel=\{cartons \? `Add \$\{p\.unit \|\| 'PCS'\}` : 'Add'\}/);
  assert.match(card, /addLabel=\{pieces \? 'Add CTN' : 'Add'\}/);
});

test('cart and checkout show an order summary', () => {
  const cart = read('src/app/cart/page.tsx');
  assert.match(cart, /Order summary/);
  assert.match(cart, /Your cart is empty/);
  assert.match(cart, /onSale \? 'Sale price' : 'Bulk price'/);
  const co = read('src/app/checkout/page.tsx');
  for (const t of ['Your details', 'Delivery', 'If an item is out of stock', 'Payment'])
    assert.ok(co.includes(t), t);
  assert.match(
    co,
    /<aside className="panel space-y-3 lg:sticky lg:top-24">\s*<h2 className="panel-title mb-1">Order summary<\/h2>/,
  );
  assert.match(read('src/app/globals.css'), /\.panel \{/);
});
