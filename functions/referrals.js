// Refer a business: a customer shares their link (/signup?ref=CODE); when the
// business that signed up with it has its first order delivered, both get
// loyalty points (settings/main.loyalty.referralPoints, functions/loyalty.js).
//
//   referralCodes/{code} = {uid}          the code's owner (no rule: functions only)
//   users/{uid}.referralCode               the customer's own code
//   users/{uid}.referredBy                 who referred them (set at sign-up)
//   referrals/{newUid} = {referrer, referrerName, company, status, ...}
//     status: signed_up → rewarded (both got points) or cancelled (by an admin)

// No 0/O, 1/I/L: easy to read out and type.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** A new random code (6 characters). */
function newCode(random = Math.random) {
  let s = '';
  for (let i = 0; i < 6; i++) s += ALPHABET[Math.floor(random() * ALPHABET.length)];
  return s;
}

/** The code as typed (spaces and case ignored), or '' when it cannot be one. */
function cleanCode(v) {
  const s = String(v == null ? '' : v)
    .toUpperCase()
    .replace(/[\s-]/g, '');
  return new RegExp(`^[${ALPHABET}]{6}$`).test(s) ? s : '';
}

/**
 * Whether a sign-up may count as referred by this customer: an active,
 * approved customer, and not the business itself.
 */
function canRefer(referrer, referrerUid, newUid) {
  return (
    !!referrer &&
    referrerUid !== newUid &&
    referrer.role === 'customer' &&
    referrer.active === true &&
    referrer.signupPending !== true
  );
}

/** The WhatsApp message with the link. */
function shareText(shopName, link) {
  return `Order wholesale from ${shopName || 'our supplier'}: sign up with my link ${link}`;
}

module.exports = {ALPHABET, newCode, cleanCode, canRefer, shareText};
