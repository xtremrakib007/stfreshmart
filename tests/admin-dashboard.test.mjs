import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the admin home is a grid of every section, opened by the address', () => {
  const dash = read('src/app/admin/dashboard.tsx');
  const page = read('src/app/admin/page.tsx');
  const keys = [...dash.matchAll(/key: '([A-Za-z]+)'/g)].map((m) => m[1]);
  // Every section the page can show has a tile, and every tile a section.
  for (const k of keys) assert.match(page, new RegExp(`shown === '${k}'`), k);
  for (const m of page.matchAll(/shown === '([A-Za-z]+)'/g)) assert.ok(keys.includes(m[1]), m[1]);
  // Staff only get the tiles of their job role.
  assert.match(page, /SECTIONS\.filter\(\(s\) => TABS\.includes\(s\.key\)\)/);
  // The phone's back button returns to the grid.
  assert.match(dash, /hashchange/);
  // Sales figures are for admins only.
  assert.match(page, /showSales=\{role === 'admin'\}/);
});
