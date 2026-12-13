const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const p = require('./push.js');

const TOKEN = 'dGVzdA:APA91bH' + 'x'.repeat(140);

test('tokens and ids are checked', () => {
  assert.equal(p.cleanToken(TOKEN), TOKEN);
  assert.equal(p.cleanToken('short'), '');
  assert.equal(p.cleanToken('bad token with spaces and more letters'), '');
  assert.equal(p.cleanToken(42), '');
  assert.equal(p.tokenId(TOKEN).length, 40);
  assert.equal(p.tokenId(TOKEN), p.tokenId(TOKEN));
  assert.notEqual(p.tokenId(TOKEN), p.tokenId(TOKEN + 'y'));
  assert.equal(p.cleanDocId('a'.repeat(28)), 'a'.repeat(28));
  assert.equal(p.cleanDocId('abc'), '');
  assert.equal(p.cleanDocId('../' + 'a'.repeat(25)), '');
});

test('a device follows the newest chats and orders, no repeats', () => {
  assert.deepEqual(p.follow(['a', 'b'], 'a', 5), ['b', 'a']);
  assert.deepEqual(p.follow(undefined, 'x', 5), ['x']);
  assert.deepEqual(p.follow(['a', 'b', 'c'], 'd', 3), ['b', 'c', 'd']);
  assert.deepEqual(p.follow(['a'], '', 3), ['a']);
});

test('promotion messages are checked', () => {
  assert.deepEqual(p.cleanCampaign({title: ' Sale ', body: 'Milo 20% off'}), {
    title: 'Sale',
    body: 'Milo 20% off',
    url: '/promotions',
    image: '',
  });
  assert.match(p.cleanCampaign({body: 'x'}).error, /title/);
  assert.match(p.cleanCampaign({title: 'x'}).error, /message/);
  assert.match(p.cleanCampaign({title: 'x'.repeat(61), body: 'y'}).error, /60/);
  assert.match(p.cleanCampaign({title: 'x', body: 'y'.repeat(181)}).error, /180/);
  for (const url of ['https://evil.example', '//evil.example', 'javascript:alert(1)', '/a b'])
    assert.match(p.cleanCampaign({title: 'x', body: 'y', url}).error, /page of this shop/, url);
  assert.equal(
    p.cleanCampaign({title: 'x', body: 'y', url: '/product?id=MILO'}).url,
    '/product?id=MILO',
  );
  assert.match(p.cleanCampaign({title: 'x', body: 'y', image: 'http://a/b.jpg'}).error, /https/);
  assert.equal(
    p.cleanCampaign({title: 'x', body: 'y', image: 'https://a/b.jpg'}).image,
    'https://a/b.jpg',
  );
});

test('order and chat notifications', () => {
  const id = 'abcdefghijKLMNOPQRST';
  const n = p.orderPush(id, 'Out For Delivery');
  assert.equal(n.title, '🚚 On the way');
  assert.match(n.body, /WEB-ABCDEFGHIJ/);
  assert.equal(n.url, '/track?ref=WEB-ABCDEFGHIJ');
  assert.equal(n.tag, 'order-' + id);
  for (const s of ['Accepted', 'Preparing', 'Ready', 'Delivered', 'Cancelled'])
    assert.ok(p.orderPush(id, s), s);
  assert.equal(p.orderPush(id, 'Pending'), null);
  const c = p.chatPush('c1', '📷 Photo', 'Sairah Trading');
  assert.equal(c.title, '💬 Sairah Trading replied');
  assert.equal(c.body, '📷 Photo');
  assert.equal(c.url, '/?chat=1');
  assert.equal(p.chatPush('c1', '', '').title, '💬 The shop replied');
});

test('the FCM message is data only, with string values', () => {
  const m = p.message(['t1', 't2'], {
    title: 'T',
    body: 'B',
    url: '/x',
    tag: 'g',
    image: 'https://i',
  });
  assert.deepEqual(m.tokens, ['t1', 't2']);
  assert.equal(m.notification, undefined);
  for (const v of Object.values(m.data)) assert.equal(typeof v, 'string');
  assert.equal(m.data.image, 'https://i');
  assert.equal(m.webpush.headers.TTL, '86400');
  assert.ok(p.deadToken({code: 'messaging/registration-token-not-registered'}));
  assert.ok(!p.deadToken({code: 'messaging/internal-error'}));
});

test('order reference matches checkout', () => {
  const page = fs.readFileSync(__dirname + '/../src/app/checkout/page.tsx', 'utf8');
  assert.match(page, /'WEB-' \+ String\(verified\.orderId\)\.slice\(0, 10\)\.toUpperCase\(\)/);
  assert.equal(p.orderRef('abcdefghijklm'), 'WEB-ABCDEFGHIJ');
});
