// Customer accounts are made by the ERP link from each outlet's mobile
// number (stfm-sales functions/shop-sync.js uses the same rules).
export const CUSTOMER_EMAIL_DOMAIN = 'customer.stfreshmart.my';

/** Malaysian mobile number as 60XXXXXXXXX digits, or '' when it is not one. */
export function normalizePhone(phone: string) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '6' + d;
  else if (d.startsWith('1')) d = '60' + d;
  return /^601\d{8,9}$/.test(d) ? d : '';
}

/** The e-mail to sign in with: as typed, or the one made from a mobile number. */
export function loginEmail(input: string) {
  const v = input.trim();
  if (v.includes('@')) return v;
  const d = normalizePhone(v);
  return d ? `${d}@${CUSTOMER_EMAIL_DOMAIN}` : '';
}
