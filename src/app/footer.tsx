'use client';
import Link from 'next/link';
import {useStore} from '@/lib/store';
import {ADDRESS, CAREERS_URL, MAP_URL} from '@/lib/company';

export function Footer() {
  const {settings, user} = useStore();
  const wa = String(settings.whatsappNumber || '').replace(/\D/g, '');
  // Settings first; the built-in address when Settings has none.
  const address = settings.address || ADDRESS;
  const mapUrl = settings.mapUrl || MAP_URL;
  return (
    <footer className="mt-8 border-t border-line bg-white">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <img src={settings.logoUrl || '/logo.png'} alt="" className="h-8 object-contain" />
            <p className="font-extrabold" translate="no">
              {settings.companyName}
            </p>
          </div>
          <p className="text-ink/60">Wholesale ordering, made easy</p>
          {address && (
            <p className="whitespace-pre-line text-ink/70">
              📍 <span translate="no">{address}</span>
            </p>
          )}
          {/^https:\/\//.test(mapUrl) && (
            <a
              href={mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block rounded-lg border border-line px-3 py-1.5 font-semibold text-brine hover:bg-frost"
            >
              🗺️ Get directions
            </a>
          )}
        </div>
        <div className="space-y-2">
          <p className="font-bold">Shop</p>
          <ul className="space-y-1.5 text-ink/70">
            <li>
              <Link href="/" className="hover:text-brine">
                Browse products
              </Link>
            </li>
            <li>
              <Link href="/cart" className="hover:text-brine">
                Cart
              </Link>
            </li>
            {!user && (
              <li>
                <Link href="/signup" className="hover:text-brine">
                  Sign up your business
                </Link>
              </li>
            )}
            <li>
              <Link href={user ? '/account' : '/login'} className="hover:text-brine">
                {user ? 'My account' : 'Log in'}
              </Link>
            </li>
          </ul>
        </div>
        <div className="space-y-2">
          <p className="font-bold">Company</p>
          <ul className="space-y-1.5 text-ink/70">
            {(
              [
                ['/about', 'About us'],
                ['/delivery', 'Delivery & FAQ'],
                ['/reviews', 'Reviews'],
                ['/contact', 'Contact'],
                ['/terms', 'Terms & Privacy'],
              ] as const
            ).map(([href, label]) => (
              <li key={href}>
                <Link href={href} className="hover:text-brine">
                  {label}
                </Link>
              </li>
            ))}
            {CAREERS_URL && (
              <li>
                <a
                  href={CAREERS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-brine"
                >
                  Careers ↗
                </a>
              </li>
            )}
          </ul>
        </div>
        <div className="space-y-2">
          <p className="font-bold">Contact</p>
          <ul className="space-y-1.5 text-ink/70">
            {wa && (
              <li>
                <a
                  href={`https://wa.me/${wa}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-brine"
                >
                  💬 WhatsApp <span translate="no">+{wa}</span>
                </a>
              </li>
            )}
            {settings.supportPhone && (
              <li>
                <a href={`tel:${settings.supportPhone}`} className="hover:text-brine">
                  📞 <span translate="no">{settings.supportPhone}</span>
                </a>
              </li>
            )}
            {settings.supportEmail && (
              <li>
                <a href={`mailto:${settings.supportEmail}`} className="hover:text-brine">
                  ✉️ <span translate="no">{settings.supportEmail}</span>
                </a>
              </li>
            )}
          </ul>
        </div>
      </div>
      <p className="border-t border-line py-4 text-center text-xs text-ink/50">
        © {new Date().getFullYear()} Sairah Trading Sdn Bhd, Perak, Malaysia
      </p>
    </footer>
  );
}
