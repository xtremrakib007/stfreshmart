# ST Freshmart Website — Product Requirements Document

**Version:** 1.0 | **Date:** 25 November 2026 | **Status:** Proposed; validate against current implementation.

## 1. Goal

Deliver a secure, professional wholesale customer website connected to STS ERP and the existing STS Sales App customer master. The website must not create a parallel customer database or duplicate registration/approval process.

## 2. Users

Existing wholesale customers; authorized sales/support staff; administrators. Customer access and data scope must be derived from verified STS identity and server-side authorization.

## 3. Core requirements

### Customer identity

- Reuse existing STS customer IDs and records.
- Optional website signup must verify/match an existing customer; unmatched submissions go to controlled review and must not create duplicate customer masters.
- Define account recovery, session expiry, account suspension and staff-assisted access procedures.

### Catalogue and ordering

- Responsive product catalogue with categories, search, product details, pack/unit information and availability messaging.
- Show customer-specific price only after authorization; do not trust client-submitted prices.
- Cart supports quantity/unit validation, minimum order rules where configured, and clear totals.
- Server validates product status, price, customer eligibility, stock/order rules and final totals.
- Idempotent order submission; show confirmation only after server acknowledgement.
- Order history, status timeline, cancellation/request-change rules and delivery tracking.

### Integration

- Document API contracts between website, STS ERP and Sales App.
- ERP remains authoritative for order processing and operational status.
- Synchronize order changes with retry, deduplication, monitoring and reconciliation.
- Define behavior for unavailable APIs and stale catalogue/stock data.

## 4. Security and privacy

- Server-side authorization on every customer-specific request.
- Enforce customer isolation; test attempts to access another customer's orders/prices.
- Secure session cookies/tokens, CSRF protections where applicable, XSS-safe rendering, input validation, rate limiting and secure headers.
- Protect uploads and exports; never expose service credentials or internal data to browser code.
- Log security-relevant events without logging secrets or unnecessary personal data.
- Publish privacy, terms, support and account-help information.

## 5. UX requirements

- Premium, consistent visual design; mobile-first and desktop-ready.
- Clear navigation, search, category filters, readable product cards and accessible forms.
- Explicit loading, empty, error, offline, unavailable and success states.
- Checkout review before submit; clear validation and recoverable errors.
- Keyboard access, focus management, contrast and WCAG 2.2 AA target.

## 6. Admin/support requirements

- Authorized staff can diagnose account/order issues without unrestricted customer-data access.
- Customer matching/review queue only if signup is enabled.
- Audit account linking, price overrides, order adjustments and privileged access.

## 7. Acceptance criteria

- Existing STS customer can sign in and see only their authorized catalogue/prices/orders.
- Website does not create duplicate customer master records.
- Tampering with price, customer ID, quantity or order total is rejected server-side.
- Repeated order submit does not create duplicate orders.
- ERP status changes appear within an agreed synchronization target; failures are observable and recoverable.
- All primary flows work on mobile and desktop and have complete error/empty/loading states.
- Automated tests cover authorization, customer isolation, checkout validation and integration failure.

## 8. Delivery sequence

P0: inspect current auth/data flow, security rules, API integration and production errors.  
P1: fix reliability and customer isolation; implement catalogue and order flow gaps.  
P2: improve responsive UI, order tracking and support tooling.  
P3: optional signup matching, analytics and notification automation after policy/business approval.

## 9. Discovery checklist

Map current routes/components, Firebase configuration, collections/functions, customer identity source, order schema, pricing logic, hosting/security headers, tests and deployment pipeline. Classify each requirement as Implemented, Partial, Missing, Broken or Needs decision with code evidence.
