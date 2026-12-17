// Closing a customer's shop account: from the app or website (deleteMyAccount),
// or by an admin from a request left on /delete-account
// (deleteCustomerAccount). App stores require both.
//
// Removed: the login, the profile, saved lists, "buy again", the business
// sign-up, chats with their messages and files, and the devices that get
// notifications. Orders stay, because the law requires us to keep business
// and tax records (Privacy Notice, "How long we keep it"); they are only
// unlinked from the account. deletedAccounts/{uid} records the closure so
// the ERP link (Sales App backend, _registerShopCustomer) does not make the
// login again from the outlet's mobile number.
'use strict';

const CUSTOMER_UID = /^m\d{6,20}$/;
// Recent sign-in needed to delete from the app: a phone left logged in
// must not be enough.
const RECENT_LOGIN_SECONDS = 10 * 60;

/** Whether this profile may be closed as a customer account (not staff or admin). */
function isCustomerProfile(profile) {
  return !profile || !profile.role || profile.role === 'customer';
}

/** Whether the ID token's sign-in is recent enough to delete the account. */
function signedInRecently(token, nowSeconds) {
  const at = Number(token && token.auth_time);
  return Number.isFinite(at) && at > 0 && nowSeconds - at <= RECENT_LOGIN_SECONDS;
}

/** The shop login of a mobile number ('m' + digits), or '' when it is not one. */
function uidForPhone(digits) {
  const uid = 'm' + String(digits || '');
  return CUSTOMER_UID.test(uid) ? uid : '';
}

async function deleteQuery(db, q) {
  for (;;) {
    const s = await q.limit(200).get();
    if (s.empty) return;
    for (const d of s.docs) await db.recursiveDelete(d.ref);
    if (s.size < 200) return;
  }
}

/**
 * Removes the account's data (see the top of this file). `by` is 'self' or
 * the admin's uid. Returns how many chats and orders it touched.
 */
async function closeAccount({db, auth, bucket, FieldValue}, uid, by) {
  const chats = await db.collection('chats').where('uid', '==', uid).get();
  for (const c of chats.docs) {
    if (bucket) {
      try {
        await bucket.deleteFiles({prefix: `chatFiles/${c.id}/`});
      } catch (e) {
        if (e.code !== 404) console.error('[closeAccount] chat files', c.id, e.message);
      }
    }
    await db.recursiveDelete(c.ref);
  }
  await deleteQuery(db, db.collection('pushDevices').where('uid', '==', uid));
  let orders = 0;
  for (;;) {
    const s = await db.collection('orders').where('customerUid', '==', uid).limit(400).get();
    if (s.empty) break;
    const b = db.batch();
    s.docs.forEach((d) => b.update(d.ref, {customerUid: FieldValue.delete()}));
    await b.commit();
    orders += s.size;
    if (s.size < 400) break;
  }
  await Promise.all(
    ['savedLists', 'buyAgain', 'favourites', 'standingOrders', 'carts', 'signups', 'users'].map(
      (c) => db.doc(`${c}/${uid}`).delete(),
    ),
  );
  await db.doc(`deletedAccounts/${uid}`).set({deletedAt: FieldValue.serverTimestamp(), by});
  try {
    await auth.deleteUser(uid);
  } catch (e) {
    if (e.code !== 'auth/user-not-found') throw e;
  }
  return {chats: chats.size, orders};
}

module.exports = {
  RECENT_LOGIN_SECONDS,
  isCustomerProfile,
  signedInRecently,
  uidForPhone,
  closeAccount,
};
