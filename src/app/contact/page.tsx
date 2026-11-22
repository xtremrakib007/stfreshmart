'use client';
import {Card, PageHead, useContact} from '../info';

export default function Contact() {
  const c = useContact();
  const mapEmbed = c.address
    ? `https://www.google.com/maps?q=${encodeURIComponent(c.address)}&output=embed`
    : '';
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHead
        title="Contact"
        sub="Questions about products, prices or your order? We are here to help."
      />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-4">
          {c.wa && (
            <Card title="WhatsApp">
              <p>The quickest way to reach us.</p>
              <a
                href={`https://wa.me/${c.wa}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex rounded-lg bg-green-600 px-4 py-2 font-semibold text-white"
              >
                💬 WhatsApp{' '}
                <span translate="no" className="ml-1">
                  +{c.wa}
                </span>
              </a>
            </Card>
          )}
          {(c.phone || c.email) && (
            <Card title="Phone and email">
              {c.phone && (
                <p>
                  📞{' '}
                  <a
                    href={`tel:${c.phone}`}
                    className="font-semibold hover:text-brine"
                    translate="no"
                  >
                    {c.phone}
                  </a>
                </p>
              )}
              {c.email && (
                <p>
                  ✉️{' '}
                  <a
                    href={`mailto:${c.email}`}
                    className="font-semibold hover:text-brine"
                    translate="no"
                  >
                    {c.email}
                  </a>
                </p>
              )}
            </Card>
          )}
          <Card title="Address">
            <p className="whitespace-pre-line" translate="no">
              📍 {c.address}
            </p>
            {c.hours && (
              <p>
                🕘 <span translate="no">{c.hours}</span>
              </p>
            )}
            {/^https:\/\//.test(c.mapUrl) && (
              <a
                href={c.mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-alt inline-flex"
              >
                🗺️ Get directions
              </a>
            )}
          </Card>
          <Card title="Chat with us">
            <p>
              Use the “Chat with us” button at the bottom of any page to send us a message here on
              the website.
            </p>
          </Card>
        </div>
        {mapEmbed && (
          <iframe
            title="Map"
            src={mapEmbed}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            className="h-80 w-full rounded-xl border border-line md:h-full md:min-h-[480px]"
          />
        )}
      </div>
    </div>
  );
}
