// Push notifications on this device (functions/push.js sends them, the
// service worker public/sw.js shows them). The shopper turns them on with a
// tap; after that new chats and orders on this device are followed quietly.
import {deleteToken, getMessaging, getToken, isSupported} from 'firebase/messaging';
import {httpsCallable} from 'firebase/functions';
import {getApp} from 'firebase/app';
import {fns} from './firebase';
import {reportError} from './errors';

export type PushState = 'unsupported' | 'needs-install' | 'ask' | 'on' | 'blocked';
export type PushLink = {chatId?: string; orderId?: string; promos?: boolean};

const KEY = 'fh-push';
const VAPID = process.env.NEXT_PUBLIC_FB_VAPID_KEY || undefined;

const ios = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & {standalone?: boolean}).standalone === true;

type Saved = {token: string; promos: boolean};
function saved(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    return s && typeof s.token === 'string' ? {token: s.token, promos: s.promos === true} : null;
  } catch {
    return null;
  }
}
function save(s: Saved | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {}
}

/** Whether this device can get notifications, and whether it does. */
export async function pushState(): Promise<PushState> {
  if (typeof window === 'undefined') return 'unsupported';
  // iPhone and iPad: only the shop added to the Home Screen (iOS 16.4+).
  if (ios() && !standalone()) return 'needs-install';
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return 'unsupported';
  if (!(await isSupported().catch(() => false))) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission === 'granted' && saved()) return 'on';
  return 'ask';
}

/** Whether this device wants promotion messages (as last saved here). */
export function wantsPromos() {
  return saved()?.promos === true;
}

async function token(): Promise<string> {
  const reg =
    (await navigator.serviceWorker.getRegistration('/')) ||
    (await navigator.serviceWorker.register('/sw.js'));
  await navigator.serviceWorker.ready;
  return getToken(getMessaging(getApp()), {vapidKey: VAPID, serviceWorkerRegistration: reg});
}

async function register(t: string, link: PushLink) {
  const res = await httpsCallable(fns, 'pushRegister')({token: t, ...link});
  const promos = (res.data as {promos?: boolean}).promos === true;
  save({token: t, promos});
  return promos;
}

/**
 * Asks for permission (call it from a tap) and turns notifications on for
 * this device, following `link`. Returns the new state.
 */
export async function enablePush(link: PushLink = {}): Promise<PushState> {
  const state = await pushState();
  if (state === 'unsupported' || state === 'needs-install' || state === 'blocked') return state;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'blocked' : 'ask';
  try {
    await register(await token(), link);
    return 'on';
  } catch (e) {
    reportError('push:enable', e);
    throw e;
  }
}

/**
 * When notifications are already on here, follows a new chat or order (or
 * saves the promotions choice) without asking. Never throws.
 */
export async function linkPush(link: PushLink) {
  try {
    if ((await pushState()) !== 'on') return;
    await register(await token(), link);
  } catch (e) {
    reportError('push:link', e);
  }
}

/** Turns notifications off on this device. */
export async function disablePush() {
  const s = saved();
  save(null);
  try {
    if (s) await httpsCallable(fns, 'pushUnregister')({token: s.token});
    await deleteToken(getMessaging(getApp()));
  } catch (e) {
    reportError('push:disable', e);
  }
}
