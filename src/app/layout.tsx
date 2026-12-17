import './globals.css';
import {Bricolage_Grotesque} from 'next/font/google';
import {Providers} from '@/lib/store';
import {FavouritesProvider} from '@/lib/favourites';
import {Nav} from './nav';
import {ChatButton} from './chat';
import {Analytics} from './analytics';
import {Footer} from './footer';
import {ADDRESS, MAP_URL} from '@/lib/company';
import {SITE} from '@/lib/site';
const f = Bricolage_Grotesque({subsets: ['latin'], variable: '--font'});
export const metadata = {
  metadataBase: new URL(SITE),
  title: {
    default: 'Sairah Trading Sdn Bhd | Wholesale Ordering',
    template: '%s | Sairah Trading Sdn Bhd',
  },
  description: 'Wholesale meat, fish, poultry and drinks in Perak',
  alternates: {canonical: '/'},
  manifest: '/manifest.webmanifest',
  applicationName: 'Sairah Trading Sdn Bhd',
  appleWebApp: {capable: true, title: 'Sairah', statusBarStyle: 'default'},
  icons: {icon: '/icon-192.png', apple: '/apple-touch-icon.png'},
  openGraph: {
    type: 'website',
    siteName: 'Sairah Trading Sdn Bhd',
    title: 'Sairah Trading Sdn Bhd | Wholesale Ordering',
    description: 'Wholesale meat, fish, poultry and drinks in Perak',
    url: SITE,
    images: ['/logo.png'],
  },
};
export const viewport = {themeColor: '#1F5C63'};
// The business for Google (address and map link: src/lib/company.ts).
const BUSINESS = {
  '@context': 'https://schema.org',
  '@type': 'WholesaleStore',
  name: 'Sairah Trading Sdn Bhd',
  url: SITE,
  logo: `${SITE}/logo.png`,
  image: `${SITE}/logo.png`,
  ...(ADDRESS ? {address: ADDRESS} : {}),
  ...(MAP_URL ? {hasMap: MAP_URL} : {}),
};

export default function Root({children}: {children: React.ReactNode}) {
  return (
    <html lang="en">
      <body className={f.variable + ' font-sans'}>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{__html: JSON.stringify(BUSINESS)}}
        />
        <Providers>
          <FavouritesProvider>
            <Nav />
            <main className="mx-auto max-w-7xl px-4 pb-16 pt-5">{children}</main>
            <Footer />
            <ChatButton />
            <Analytics />
          </FavouritesProvider>
        </Providers>
      </body>
    </html>
  );
}
