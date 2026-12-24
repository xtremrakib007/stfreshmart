// Order by photo or voice note: a customer sends photos of a handwritten list
// or a voice note (listOrders/{id}); staff turn it into products and
// quantities; the customer gets a link to Quick order with them filled in,
// checks them and checks out as usual.
//
//   lists/{file}            the photos and voice notes (storage.rules: customers add, staff read)
//   listOrders/{id} = {uid, name, phone, ref, files: [{path, url, type}], note,
//                      status: new | ready | closed, lines, reply, path}

const MAX_FILES = 5;
const MAX_OPEN = 5;
const str = (v) => (v == null ? '' : String(v));

/** A file uploaded for a list: lists/<random>.<photo or audio type>. */
const filePathOk = (p) =>
  /^lists\/[A-Za-z0-9_-]{10,60}\.(jpg|jpeg|png|webp|heic|heif|m4a|mp3|aac|ogg|webm|wav|mp4)$/.test(
    str(p),
  );

/** A photo or a voice note, by its stored content type. */
const kindOf = (contentType) =>
  /^image\//.test(str(contentType)) ? 'photo' : /^audio\//.test(str(contentType)) ? 'voice' : '';

/** What the customer sent: up to 5 files, and a note. */
function checkSend(d) {
  const paths = Array.isArray(d && d.paths) ? d.paths.map(str) : [];
  const note = str(d && d.note)
    .trim()
    .slice(0, 500);
  if (!paths.length && !note) return {error: 'Add a photo of your list or a voice note.'};
  if (paths.length > MAX_FILES) return {error: `Up to ${MAX_FILES} photos or voice notes.`};
  if (new Set(paths).size !== paths.length || !paths.every(filePathOk))
    return {error: 'A file did not upload. Try again.'};
  return {paths, note};
}

/** The lines staff made: known products, whole quantities, cartons or pieces. */
function cleanLines(lines, known) {
  const out = [];
  for (const l of Array.isArray(lines) ? lines.slice(0, 80) : []) {
    const sku = str(l && l.sku).slice(0, 100);
    const qty = Math.floor(Number(l && l.qty));
    if (!sku || !(qty > 0) || qty > 99999 || (known && !known.has(sku))) continue;
    out.push({sku, qty, unit: l.unit === 'CTN' ? 'CTN' : 'PCS'});
  }
  return out;
}

/** The Quick order link with the lines filled in (src/lib/quick-order.ts readReorder). */
function listPath(lines, ref) {
  const text = (lines || [])
    .map((l) => `${l.sku}\t${l.qty}\t${l.unit === 'CTN' ? 'c' : 'p'}`)
    .join('\n');
  return `/quick-order?lines=${encodeURIComponent(text)}${ref ? `&from=${encodeURIComponent(str(ref).slice(0, 40))}` : ''}`;
}

/** A short reference the customer and staff can say: L-7K3Q9A. */
const listRef = (id) =>
  'L-' +
  str(id)
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 6)
    .toUpperCase();

const staffPush = (name, ref) => ({
  title: '📸 New order list',
  body: `${str(name).slice(0, 60) || 'A customer'} sent ${ref}: turn it into an order.`,
  url: '/admin',
  tag: 'order-list',
});

const readyPush = (ref, path) => ({
  title: '🧾 Your order list is ready',
  body: `We turned ${ref} into an order. Tap to check it and add it to your cart.`,
  url: path,
  tag: `order-list-${ref}`,
});

const closedPush = (ref, reply) => ({
  title: `About your list ${ref}`,
  body: str(reply).slice(0, 140) || 'We could not turn it into an order. Please chat with us.',
  url: '/send-list',
  tag: `order-list-${ref}`,
});

module.exports = {
  MAX_FILES,
  MAX_OPEN,
  filePathOk,
  kindOf,
  checkSend,
  cleanLines,
  listPath,
  listRef,
  staffPush,
  readyPush,
  closedPush,
};
