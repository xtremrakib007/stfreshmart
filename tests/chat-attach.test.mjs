// Chat photos, files and product cards (src/lib/chat-attach.ts, functions/chat-summary.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import * as A from '../src/lib/chat-attach.ts';

const require = createRequire(import.meta.url);
const {chatSummary} = require('../functions/chat-summary.js');
const LINK =
  'https://firebasestorage.googleapis.com/v0/b/shop.appspot.com/o/chatFiles%2Fabc?alt=media&token=t';

test('file types: allowed list, guessed from the name, and the kind', () => {
  assert.equal(A.typeOf('photo.JPG', ''), 'image/jpeg');
  assert.equal(
    A.typeOf('a.docx', 'application/octet-stream'),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  assert.equal(A.kindOf('video/mp4'), 'video');
  assert.equal(A.kindOf('application/pdf'), 'doc');
  assert.equal(A.fileProblem({name: 'a.pdf', type: 'application/pdf', size: 10}), '');
  assert.match(A.fileProblem({name: 'a.html', type: 'text/html', size: 10}), /can't be sent/);
  assert.match(A.fileProblem({name: 'a.exe', type: '', size: 10}), /can't be sent/);
  assert.match(
    A.fileProblem({name: 'a.pdf', type: 'application/pdf', size: A.MAX_FILE + 1}),
    /The most is 20\.0 MB|The most is 20 MB/,
  );
  assert.match(A.fileProblem({name: 'a.pdf', type: 'application/pdf', size: 0}), /empty/);
});

test('a stored file must be a Storage download link of an allowed type and size', () => {
  const f = A.fileOf({url: LINK, name: 'Invoice <1>.pdf', type: 'application/pdf', size: 1200});
  assert.deepEqual(f, {
    url: LINK,
    name: 'Invoice 1.pdf',
    type: 'application/pdf',
    size: 1200,
    kind: 'doc',
  });
  assert.equal(
    A.fileOf({url: 'https://evil.example/x.pdf', name: 'x.pdf', type: 'application/pdf', size: 1}),
    null,
  );
  assert.equal(
    A.fileOf({url: 'javascript:alert(1)', name: 'x.pdf', type: 'application/pdf', size: 1}),
    null,
  );
  assert.equal(A.fileOf({url: LINK, name: 'x.html', type: 'text/html', size: 1}), null);
  assert.equal(
    A.fileOf({url: LINK, name: 'x.pdf', type: 'application/pdf', size: A.MAX_FILE + 1}),
    null,
  );
});

test('product and Promotions cards', () => {
  assert.deepEqual(A.productCard({id: 'MILO-1KG', name: 'Milo 1kg', imageUrl: 'https://x/y.png'}), {
    type: 'product',
    id: 'MILO-1KG',
    name: 'Milo 1kg',
    imageUrl: 'https://x/y.png',
  });
  assert.equal(A.cardOf({type: 'product', id: '../x', name: 'X'}), null);
  assert.equal(A.cardOf({type: 'product', id: 'A', name: ''}), null);
  assert.equal(A.cardOf({type: 'product', id: 'A', name: 'A', imageUrl: 'http://x'}).imageUrl, '');
  assert.deepEqual(A.cardOf({type: 'promotions', extra: 1}), {type: 'promotions'});
});

test("the chat list's line is the same in the page and in the shop's function", () => {
  const cases = [
    {text: ' Hello '},
    {text: '', file: {url: LINK, name: 'p.jpg', type: 'image/jpeg', size: 9, kind: 'image'}},
    {text: '', file: {url: LINK, name: 'v.mp4', type: 'video/mp4', size: 9, kind: 'video'}},
    {text: '', file: {url: LINK, name: 'x.pdf', type: 'application/pdf', size: 9, kind: 'doc'}},
    {text: '', card: {type: 'product', id: 'A', name: 'Milo', imageUrl: ''}},
    {text: '', card: {type: 'promotions'}},
  ];
  for (const m of cases) assert.equal(A.summary(m), chatSummary(m), JSON.stringify(m));
  assert.equal(A.summary(cases[1]), '📷 Photo');
  assert.equal(A.summary(cases[3]), '📄 x.pdf');
  assert.equal(A.summary(cases[4]), '🛒 Milo');
});

test('the rules allow the same file types', () => {
  const list = A.FILE_TYPES.source
    .replace(/^\^\(|\)\$$/g, '')
    .replace(/\\\//g, '/')
    .replace(/\\\./g, '[.]');
  assert.ok(
    fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8').includes(list),
    'firestore.rules',
  );
  assert.ok(
    fs.readFileSync(new URL('../storage.rules', import.meta.url), 'utf8').includes(list),
    'storage.rules',
  );
});
