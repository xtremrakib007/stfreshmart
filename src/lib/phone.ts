// Customer accounts are made by the ERP link from each outlet's mobile
// number (stfm-sales functions/shop-sync.js uses the same rules).
import {LOC} from './country';

export const CUSTOMER_EMAIL_DOMAIN = 'customer.stfreshmart.my';

/** A mobile number in international digits (Malaysia 60XXXXXXXXX), or '' when it is not one. */
export function normalizePhone(phone: string): string {
  return LOC.phone(phone);
}

/** The e-mail to sign in with: as typed, or the one made from a mobile number. */
export function loginEmail(input: string) {
  const v = input.trim();
  if (v.includes('@')) return v;
  const d = normalizePhone(v);
  return d ? `${d}@${CUSTOMER_EMAIL_DOMAIN}` : '';
}
