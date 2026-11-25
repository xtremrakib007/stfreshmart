// Errors the shopper sees, and the record kept of them (PRD: docs/product/
// ST-FRESHMART-WEBSITE-PRD.md §5, master PRD §5.1). Messages written by our
// own server (createOrder, registerBusiness …) are already plain words and
// are shown as they are. Bare Firebase / network messages ("internal",
// "Failed to fetch", "Missing or insufficient permissions.") are replaced
// by words a customer understands, plus a reference (E-XXXXXX) that is also
// in clientErrors, so staff can find what happened.

export type ErrorKind = 'permission' | 'offline' | 'server' | 'auth' | 'other';

const codeOf = (e: unknown) =>
  String((e && typeof e === 'object' && 'code' in e && (e as {code?: unknown}).code) || '')
    .replace(/^(functions|firestore|auth)\//, '')
    .toLowerCase();
const messageOf = (e: unknown) =>
  e && typeof e === 'object' && 'message' in e
    ? String((e as {message?: unknown}).message || '')
    : String(e || '');

/** What went wrong, from a Firebase / network error. */
export function errorKind(e: unknown): ErrorKind {
  const code = codeOf(e);
  const msg = messageOf(e);
  if (code === 'permission-denied' || /insufficient permissions/i.test(msg)) return 'permission';
  if (code === 'unauthenticated') return 'auth';
  if (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    /failed to fetch|network|offline|timed? ?out/i.test(msg)
  )
    return 'offline';
  if (code === 'internal' || code === 'not-found' || code === 'unknown') return 'server';
  return 'other';
}

/** A message from our own server, already meant for the shopper. */
function isOwnMessage(e: unknown): boolean {
  const code = codeOf(e);
  const msg = messageOf(e).trim();
  if (!msg || /^(internal|not[ -]found|unknown|unavailable|deadline[- ]exceeded)$/i.test(msg))
    return false;
  if (/insufficient permissions|failed to fetch|^firebase:/i.test(msg)) return false;
  return [
    'invalid-argument',
    'failed-precondition',
    'already-exists',
    'resource-exhausted',
    'permission-denied',
    'out-of-range',
    'aborted',
  ].includes(code);
}

const WORDS: Record<ErrorKind, string> = {
  permission: 'You are not allowed to do this. Log in again, or contact the shop.',
  auth: 'Your login has ended. Please log in again.',
  offline: 'Could not reach the shop. Check your internet connection and try again.',
  server:
    'The shop could not finish this just now. Please try again in a minute; if it keeps happening, call or WhatsApp us.',
  other: 'Something went wrong. Please try again; if it keeps happening, call or WhatsApp us.',
};

// No 0/O/1/I, so a reference read out over the phone is not mistaken.
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newRef(rand: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += ALPHA[Math.floor(rand() * ALPHA.length) % ALPHA.length];
  return 'E-' + s;
}

// The reference given to an error, so the message and the record match.
const refs = new WeakMap<object, string>();
function refFor(e: unknown): string {
  if (e && typeof e === 'object') {
    let r = refs.get(e);
    if (!r) refs.set(e, (r = newRef()));
    return r;
  }
  return newRef();
}

/**
 * What to tell the shopper: our server's own words when it gave some,
 * otherwise plain words for the problem and a reference.
 */
export function errorMessage(error: unknown, fallback: string): string {
  if (error == null) return fallback;
  if (isOwnMessage(error)) return messageOf(error);
  const kind = errorKind(error);
  const words = kind === 'other' && fallback ? fallback : WORDS[kind];
  return `${words} (Ref ${refFor(error)})`;
}

/**
 * Records an error the shopper was told about (or that is safe to continue
 * past): the browser console always; for a logged-in shopper also
 * clientErrors (firestore.rules: own entries only, staff read them).
 */
export function reportError(context: string, error: unknown): void {
  const ref = refFor(error);
  console.error(`[${context}] ${ref}`, error);
  if (typeof window === 'undefined') return;
  void (async () => {
    try {
      const [{auth, db}, fs] = await Promise.all([
        import('./firebase'),
        import('firebase/firestore'),
      ]);
      const u = auth && auth.currentUser;
      if (!u || !db) return;
      await fs.addDoc(fs.collection(db, 'clientErrors'), {
        ref,
        uid: u.uid,
        context: String(context).slice(0, 60),
        kind: errorKind(error),
        code: codeOf(error).slice(0, 60),
        message: messageOf(error).slice(0, 500),
        page: window.location.pathname.slice(0, 120),
        at: fs.serverTimestamp(),
      });
    } catch {
      /* the record must never cause another error */
    }
  })();
}
