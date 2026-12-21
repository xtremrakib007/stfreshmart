'use client';
// Terms & Conditions and Privacy Notice. Customers agree to them when they
// sign up and when they order; the server stores the version agreed to
// (functions/index.js TERMS_VERSION). When the wording changes, change
// TERMS_DATE in ../terms-check.tsx and TERMS_VERSION there and in functions.
import Link from 'next/link';
import {Card, PageHead, useContact} from '../info';
import {TERMS_DATE} from '../terms-check';
import {CONSUMER_LAW, COUNTRY_NAME, LAW_OF, PRIVACY_LAW, QR_NAME} from '@/lib/local';

function Section({id, title, children}: {id?: string; title: string; children: React.ReactNode}) {
  return (
    <section id={id} className="space-y-2">
      <h2 className="text-lg font-bold">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-ink/80">{children}</div>
    </section>
  );
}

export default function Terms() {
  const {name, phone, email, address} = useContact();
  const contact = [email, phone].filter(Boolean).join(' · ');
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHead
        title="Terms & Privacy"
        sub={`Terms & Conditions and Privacy Notice · Last updated ${TERMS_DATE}`}
      />
      <Card>
        <p className="text-sm text-ink/80">
          These terms apply when you use this website or app to browse, sign up, chat with us, write
          a review or place an order with <strong translate="no">{name}</strong> (“we”, “us”). By
          ticking “I agree” you accept them. If you do not agree, please do not use the shop.{' '}
          <a href="#privacy" className="font-semibold text-brine underline">
            Go to the Privacy Notice
          </a>
        </p>
      </Card>

      <Card>
        <div className="space-y-6">
          <Section title="1. Orders">
            <p>
              An order is a request to buy. It is confirmed when we accept it and prepare it for
              delivery or pickup. We may decline or change an order, for example when stock runs out
              or a price was shown wrongly, and we will tell you before you pay or receive it.
            </p>
            <p>
              Prices are in the shop’s currency and may change at any time; the price on your
              confirmed order applies. Customer and wholesale prices are given only to businesses we
              have approved.
            </p>
          </Section>
          <Section title="2. Delivery and pickup">
            <p>
              We deliver on our delivery days to the address you give, or you collect from our
              warehouse at the time you choose. Delivery dates are our best estimate. Please check
              your goods when you receive them.
            </p>
          </Section>
          <Section title="3. Payment">
            <p>
              {`You pay cash on delivery (or when you collect), or by ${QR_NAME} or bank transfer when you order. A QR or transfer payment is confirmed once we have checked it. For businesses with credit terms, the agreed terms apply.`}
            </p>
          </Section>
          <Section title="4. Problems with an order">
            <p>
              Tell us as soon as possible, and within 24 hours of delivery, about goods that are
              missing, damaged or not as ordered, with your order number and a photo. Chilled and
              frozen goods must be kept cold after delivery. We will replace, refund or credit where
              the problem is ours.
            </p>
          </Section>
          <Section title="5. Your account">
            <p>
              Keep your login details private; you are responsible for orders placed with your
              account. Give true and complete company details. We may suspend accounts that are
              misused.
            </p>
          </Section>
          <Section title="6. Reviews and chats">
            <p>
              Reviews must be honest and polite. We check them before they appear and may remove
              any. Do not send anything unlawful, offensive or private about others in reviews or
              chats.
            </p>
          </Section>
          <Section title="7. Our liability">
            <p>
              We take care to show correct product details and photos, but packaging may differ. To
              the extent the law allows, our liability for an order is limited to the value of that
              order. {`Nothing here limits your rights under ${CONSUMER_LAW}.`}
            </p>
          </Section>
          <Section title="8. Changes and law">
            <p>
              We may update these terms; the date above shows the latest version, and we will ask
              you to agree again at your next sign-up or order.{' '}
              {`These terms are governed by the laws of ${LAW_OF}.`}
            </p>
          </Section>
        </div>
      </Card>

      <Card>
        <div className="space-y-6">
          <Section id="privacy" title="Privacy Notice">
            <p>
              This notice explains how <span translate="no">{name}</span> collects and uses your
              personal data, {`in line with ${PRIVACY_LAW}.`}
            </p>
          </Section>
          <Section title="What we collect">
            <ul className="list-disc space-y-1 pl-5">
              <li>Your name, mobile number and email address.</li>
              <li>
                Your company details: company name, registration and tax numbers, business type and
                address.
              </li>
              <li>Delivery addresses, order history and what you add to your cart.</li>
              <li>Payment references and receipt photos you send for QR or bank payments.</li>
              <li>Messages you send in chat or on WhatsApp, and reviews you write.</li>
              <li>
                Technical data such as your device and browser type, and settings saved on your
                device (cart, language, saved details). If we switch on Google Analytics or the Meta
                Pixel, they record visits and purchases with cookies to measure our advertising.
              </li>
            </ul>
          </Section>
          <Section title="Why we use it">
            <ul className="list-disc space-y-1 pl-5">
              <li>To process, deliver and support your orders, and to collect payment.</li>
              <li>To set up and check your business account and give you the right prices.</li>
              <li>To answer your messages and send you order updates and login codes.</li>
              <li>To keep our records and meet our legal and tax duties.</li>
              <li>
                To improve the shop and, if you agree, tell you about offers. You can ask us to stop
                at any time.
              </li>
            </ul>
          </Section>
          <Section title="Who we share it with">
            <p>
              Only as needed to run our business: our staff and sales team, delivery drivers, our
              order and accounts system, and service providers that host the shop and send messages
              (such as Google Firebase and WhatsApp).{' '}
              {`They may store data outside ${COUNTRY_NAME} with suitable protection.`} We do not
              sell your personal data. We may share it when the law requires.
            </p>
          </Section>
          <Section title="How long we keep it">
            <p>
              For as long as your account is active and as long as the law requires us to keep
              business and tax records (usually 7 years). After that we delete or anonymise it.
            </p>
          </Section>
          <Section title="Your choices and rights">
            <p>
              You may ask to see or correct your personal data, to stop marketing, or to close your
              account, by contacting us below. You can also delete your account yourself at any time
              on the <Link href="/delete-account">Delete your account</Link> page. Some details are
              needed to take orders; without them we may not be able to serve you.
            </p>
          </Section>
          <Section title="Security">
            <p>
              We protect your data with access controls and encrypted connections. Receipt photos
              and account details can only be seen by our staff.
            </p>
          </Section>
          <Section title="Contact us">
            <p>
              <span translate="no">{name}</span>
              {address ? (
                <>
                  <br />
                  <span translate="no">{address}</span>
                </>
              ) : null}
              {contact ? (
                <>
                  <br />
                  <span translate="no">{contact}</span>
                </>
              ) : null}
            </p>
            <p>
              <Link href="/contact" className="font-semibold text-brine underline">
                Contact page
              </Link>
            </p>
          </Section>
        </div>
      </Card>
    </div>
  );
}
