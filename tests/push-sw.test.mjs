// The service worker shows pushes from functions/push.js and opens only
// pages of the shop when one is tapped.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function worker() {
  const handlers = {};
  const shown = [];
  const opened = [];
  const windows = [];
  const self = {
    location: {origin: 'https://shop.example'},
    addEventListener: (t, f) => (handlers[t] = f),
    skipWaiting() {},
    registration: {showNotification: async (title, opts) => shown.push({title, opts})},
    clients: {
      claim: async () => {},
      matchAll: async () => windows,
      openWindow: async (u) => opened.push(u),
    },
  };
  vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), {
    self,
    caches: {},
    fetch() {},
    URL,
    console,
  });
  const fire = async (type, e) => {
    let wait;
    handlers[type]({...e, waitUntil: (p) => (wait = p)});
    await wait;
  };
  return {fire, shown, opened, windows};
}

const pushEvent = (j) => ({data: {json: () => j, text: () => JSON.stringify(j)}});

test('a data push is shown with its page', async () => {
  const w = worker();
  await w.fire(
    'push',
    pushEvent({
      data: {title: '🚚 On the way', body: 'Order WEB-1', url: '/track?ref=WEB-1', tag: 'order-1'},
    }),
  );
  assert.equal(w.shown.length, 1);
  assert.equal(w.shown[0].title, '🚚 On the way');
  assert.equal(w.shown[0].opts.body, 'Order WEB-1');
  assert.equal(w.shown[0].opts.tag, 'order-1');
  assert.equal(w.shown[0].opts.data.url, '/track?ref=WEB-1');
});

test('links to other sites and non-https pictures are dropped', async () => {
  const w = worker();
  await w.fire(
    'push',
    pushEvent({data: {title: 'x', url: 'https://evil.example/a', image: 'http://a/b.jpg'}}),
  );
  assert.equal(w.shown[0].opts.data.url, '/');
  assert.equal(w.shown[0].opts.image, undefined);
  await w.fire('push', {
    data: {
      json: () => {
        throw new Error('no json');
      },
      text: () => 'hi',
    },
  });
  assert.equal(w.shown[1].title, 'New message');
  assert.equal(w.shown[1].opts.body, 'hi');
});

test('a tap opens the page, in an open shop window if there is one', async () => {
  const w = worker();
  const note = (url) => ({notification: {close() {}, data: {url}}});
  await w.fire('notificationclick', note('/promotions'));
  assert.deepEqual(w.opened, ['/promotions']);
  await w.fire('notificationclick', note('//evil.example/x'));
  assert.deepEqual(w.opened, ['/promotions', '/']);
  const went = [];
  const win = {
    url: 'https://shop.example/cart',
    focus: async () => win,
    navigate: async (u) => went.push(u),
  };
  w.windows.push(win);
  await w.fire('notificationclick', note('/?chat=1'));
  assert.deepEqual(went, ['/?chat=1']);
  assert.equal(w.opened.length, 2);
});
