// STSB Sales App → shop auto-login. The app opens the shop with
// #sso=<one-time ticket>; it is removed from the address at once and
// swapped for a staff login by the redeemSsoTicket function.
import {signInWithCustomToken} from 'firebase/auth';
import {httpsCallable} from 'firebase/functions';
import {auth, fns} from './firebase';

export function takeSsoTicket(): string | null {
  if (typeof window === 'undefined') return null;
  const m = window.location.hash.match(/(?:^#|&)sso=([a-f0-9]{64})(?:&|$)/);
  if (!m) return null;
  history.replaceState(null, '', window.location.pathname + window.location.search);
  return m[1];
}

export async function redeemSso(ticket: string): Promise<void> {
  const r = await httpsCallable<{ticket: string}, {token: string}>(
    fns,
    'redeemSsoTicket',
  )({ticket});
  await signInWithCustomToken(auth, r.data.token);
}
