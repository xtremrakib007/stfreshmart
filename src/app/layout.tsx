import './globals.css';
import {Bricolage_Grotesque} from 'next/font/google';
import {Providers} from '@/lib/store';
import {Nav} from './nav';
import {ChatButton} from './chat';
import {Footer} from './footer';
const f = Bricolage_Grotesque({subsets: ['latin'], variable: '--font'});
export const metadata = {
  title: 'Sairah Trading Sdn Bhd | Wholesale Ordering',
  description: 'Wholesale meat, fish, poultry and drinks in Perak',
};
export default function Root({children}: {children: React.ReactNode}) {
  return (
    <html lang="en">
      <body className={f.variable + ' font-sans'}>
        <Providers>
          <Nav />
          <main className="mx-auto max-w-7xl px-4 pb-16 pt-5">{children}</main>
          <Footer />
          <ChatButton />
        </Providers>
      </body>
    </html>
  );
}
