// What the shop's own words say that depends on the company's country: the
// name of the national QR payment, whether online banking through Billplz
// (FPX, Malaysia only) is offered, and the laws named in the terms.
// The country comes from countries.js (saas/rebrand.js sets it per company);
// a Malaysian shop reads exactly as before, so its translations still match.
import {LOC} from './country';

const code: string = LOC.code;

// The QR every bank app in the country can pay.
const QR: Record<string, string> = {
  MY: 'DuitNow QR',
  SG: 'PayNow QR',
  TH: 'PromptPay QR',
  IN: 'UPI QR',
  BD: 'Bangla QR',
  NP: 'Fonepay QR',
  PK: 'Raast QR',
};
export const QR_NAME = QR[code] || 'QR payment';

/** Billplz (FPX online banking) works only for Malaysian businesses. */
export const ONLINE_BANKING = code === 'MY';

const PRIVACY: Record<string, string> = {
  MY: 'the Personal Data Protection Act 2010 (Malaysia)',
  SG: 'the Personal Data Protection Act 2012 (Singapore)',
  IN: 'the Digital Personal Data Protection Act 2023 (India)',
  TH: 'the Personal Data Protection Act B.E. 2562 (2019) (Thailand)',
  NP: 'the Individual Privacy Act 2018 (Nepal)',
};
const NAME: string = LOC.name || '';
const ADJ: string = LOC.adj || '';

/** "in line with …" in the privacy notice. */
export const PRIVACY_LAW =
  PRIVACY[code] ||
  (NAME ? `the data protection laws of ${NAME}` : 'the data protection laws that apply to us');
/** "your rights under … consumer law". */
export const CONSUMER_LAW = ADJ ? `${ADJ} consumer law` : 'the consumer law that applies to you';
/** "governed by the laws of …". */
export const LAW_OF = NAME || 'the country where we are registered';
/** "store data outside …". */
export const COUNTRY_NAME = NAME || 'our country';
/** The sales-tax registration, for the sign-up form ("SST" in Malaysia). */
export const TAX_LABEL = code === 'MY' ? 'Tax / SST number' : `Tax / ${LOC.tax.regLabel}`;
/** The company registration number ("SSM / ROC" in Malaysia). */
export const REG_LABEL =
  code === 'MY' ? 'Registration number (e.g. SSM / ROC)' : 'Company registration number';
