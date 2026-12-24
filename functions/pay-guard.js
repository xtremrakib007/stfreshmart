// Cash on delivery (pay later) only while the customer's ERP account allows
// it: no bills past the credit term, within the credit limit, supply not
// stopped. The ERP works it out (sts functions/shop-credit.js accountStatus)
// and puts it in customerCredit/{outletId}.account; otherwise the ERP would
// hold the order for approval after it was placed. Paying now (online, QR or
// account credit) is always allowed.

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

/**
 * @param {object|null} account customerCredit/{outletId}.account
 * @param {number} amount what is left to pay on delivery
 * @param {string} currency
 * @return {{ok: boolean, reason: string, message: string}}
 */
function codAllowed(account, amount, currency = '') {
  if (!account || typeof account !== 'object') return {ok: true, reason: '', message: ''};
  const money = (v) => `${currency}${r2(v).toFixed(2)}`;
  const tail = 'Please pay this order now, online or by QR.';
  if (account.payLater === false) {
    const why = {
      overdue:
        account.overdueAmount > 0
          ? `You have bills past their due date: ${money(account.overdueAmount)}${account.oldest ? ` (oldest from ${account.oldest})` : ''}. Cash on delivery comes back once they are paid.`
          : 'You have bills past their due date. Cash on delivery comes back once they are paid.',
      stopped: 'Orders on your account need approval from our accounts team.',
      not_approved: 'Your credit account is not approved yet.',
      promises: 'Your account needs attention from our accounts team.',
      slipping: 'Your account needs attention from our accounts team.',
    };
    return {
      ok: false,
      reason: String(account.reason || 'hold'),
      message: `${why[account.reason] || 'Your account needs attention from our accounts team.'} ${tail}`,
    };
  }
  if (account.room != null && r2(amount) > r2(account.room))
    return {
      ok: false,
      reason: 'limit',
      message: `This order would take your account past its credit limit (${money(account.room)} left). ${tail}`,
    };
  return {ok: true, reason: '', message: ''};
}

module.exports = {codAllowed};
