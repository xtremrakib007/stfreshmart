// Tells the STSB ERP something new is waiting on the shop (a chat message),
// so it fetches it in seconds instead of on its 2-minute pull. Fire and
// forget: the reply is not needed (no-cors), and a failure only means the
// pull picks it up.
const LOGIN_CODE_URL =
  process.env.NEXT_PUBLIC_STSB_LOGIN_CODE_URL || 'https://stfm-sales.web.app/api/shop-login-code';
const PING_URL = LOGIN_CODE_URL.replace(/\/api\/shop-login-code$/, '/api/shop-order-ping');

export function pingErp() {
  try {
    fetch(PING_URL, {method: 'POST', mode: 'no-cors', keepalive: true}).catch(() => {});
  } catch {}
}
