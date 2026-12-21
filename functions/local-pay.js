// The country's QR payment name, and whether online banking (Billplz, FPX:
// Malaysian businesses only) is offered. Same list as src/lib/local.ts
// (checked by tests/country-shop.test.mjs).
'use strict';
const QR = {
  MY: 'DuitNow QR',
  SG: 'PayNow QR',
  TH: 'PromptPay QR',
  IN: 'UPI QR',
  BD: 'Bangla QR',
  NP: 'Fonepay QR',
  PK: 'Raast QR',
};
const qrName = (code) => QR[code] || 'QR payment';
const onlineBanking = (code) => code === 'MY';
module.exports = {QR, qrName, onlineBanking};
