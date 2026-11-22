// New business sign-up on the shop (/signup): the form's fields, checked
// and cleaned before an account is made (index.js registerBusiness).
const {LOC} = require('./countries.js');

const normalizePhone = (phone) => LOC.phone(phone);
const BUSINESS_TYPES = [
  'Restaurant',
  'Cafe',
  'Grocery / mini market',
  'Hotel',
  'Caterer',
  'Wholesaler',
  'Other',
];
const text = (v, max) =>
  String(v == null ? '' : v)
    .replace(/[\u0000-\u001f]/g, ' ')
    .trim()
    .slice(0, max);
function cleanSignup(d) {
  const s = {
    company: text(d.company, 120),
    regNo: text(d.regNo, 40),
    taxNo: text(d.taxNo, 40),
    businessType: BUSINESS_TYPES.includes(d.businessType) ? d.businessType : '',
    contact: text(d.contact, 80),
    phone: normalizePhone(d.phone),
    email: text(d.email, 120).toLowerCase(),
    address: text(d.address, 200),
    city: text(d.city, 60),
    state: text(d.state, 60),
    postcode: text(d.postcode, 12),
    note: text(d.note, 500),
  };
  const missing = [
    ['company', 'company name'],
    ['regNo', 'registration number'],
    ['businessType', 'business type'],
    ['contact', 'contact person'],
    ['address', 'address'],
    ['city', 'city'],
    ['state', 'state'],
    ['postcode', 'postcode'],
  ].filter(([k]) => !s[k]);
  if (missing.length) return {error: `Fill in the ${missing.map(([, l]) => l).join(', ')}.`};
  if (!s.phone) return {error: `Enter a mobile number, e.g. ${LOC.mobileHint}.`};
  if (s.email && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(s.email))
    return {error: 'Check the email address.'};
  return {signup: s};
}
module.exports = {cleanSignup, BUSINESS_TYPES};
