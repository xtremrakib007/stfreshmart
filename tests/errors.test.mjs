// What shoppers are told when something fails (src/lib/errors.ts; PRD §5):
// our server's own words stay, bare Firebase / network errors become plain
// words with a reference, and logged-in errors are kept in clientErrors.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const E = await import('../src/lib/errors.ts');
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('bare Firebase errors become plain words with a reference', () => {
  const internal = E.errorMessage(
    {code: 'functions/internal', message: 'internal'},
    'Could not sign you up.',
  );
  assert.match(internal, /^The shop could not finish this just now\. .* \(Ref E-[A-Z2-9]{6}\)$/);
  assert.doesNotMatch(internal, /internal/);
  assert.match(E.errorMessage(new TypeError('Failed to fetch'), 'x'), /^Could not reach the shop/);
  assert.match(
    E.errorMessage(
      {code: 'permission-denied', message: 'Missing or insufficient permissions.'},
      'x',
    ),
    /^You are not allowed/,
  );
  assert.match(
    E.errorMessage({code: 'weird', message: 'boom'}, 'Could not save.'),
    /^Could not save\. \(Ref E-/,
  );
  assert.equal(E.errorMessage(null, 'fallback'), 'fallback');
});

test("our server's own messages are shown as they are", () => {
  for (const code of [
    'functions/already-exists',
    'functions/invalid-argument',
    'functions/failed-precondition',
    'functions/resource-exhausted',
  ]) {
    assert.equal(
      E.errorMessage({code, message: 'This mobile number already has a shop account.'}, 'x'),
      'This mobile number already has a shop account.',
      code,
    );
  }
});

test('the same error keeps the same reference', () => {
  const err = {code: 'functions/internal', message: 'internal'};
  const a = E.errorMessage(err, 'x').match(/E-[A-Z2-9]{6}/)[0];
  assert.equal(E.errorMessage(err, 'x').match(/E-[A-Z2-9]{6}/)[0], a);
  assert.equal(E.errorKind({code: 'unavailable'}), 'offline');
  assert.equal(E.errorKind({code: 'unauthenticated'}), 'auth');
});

test('errors are recorded for staff; only their own, never changed', () => {
  const rules = read('firestore.rules');
  assert.match(rules, /match \/clientErrors\/\{id\} \{/);
  assert.match(rules, /request\.resource\.data\.uid == request\.auth\.uid/);
  const src = read('src/lib/errors.ts');
  assert.match(src, /fs\.addDoc\(fs\.collection\(db, 'clientErrors'\)/);
});
