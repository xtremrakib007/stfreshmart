'use client';
// Loads Google Analytics 4 and the Meta Pixel when their IDs are set in
// Admin → Settings → Marketing, and records each page view. Not on the
// staff pages.
import {useEffect} from 'react';
import {usePathname} from 'next/navigation';
import Script from 'next/script';
import {useStore} from '@/lib/store';
import {GA_RE, PIXEL_RE} from '@/lib/analytics';

type W = Window & {gtag?: (...a: unknown[]) => void; fbq?: (...a: unknown[]) => void};

export function Analytics() {
  const {settings} = useStore();
  const path = usePathname() || '/';
  const ga = GA_RE.test(settings.gaId || '') ? settings.gaId! : '';
  const pixel = PIXEL_RE.test(settings.metaPixelId || '') ? settings.metaPixelId! : '';
  const admin = path.startsWith('/admin');

  // Later pages (the first one is sent by the scripts when they load).
  useEffect(() => {
    if (admin) return;
    const w = window as W;
    w.gtag?.('event', 'page_view', {page_path: path});
    w.fbq?.('track', 'PageView');
  }, [path, admin]);

  if (admin || (!ga && !pixel)) return null;
  return (
    <>
      {ga && (
        <>
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${ga}`}
            strategy="afterInteractive"
          />
          <Script id="ga4" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());gtag('config','${ga}');`}
          </Script>
        </>
      )}
      {pixel && (
        <Script id="meta-pixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${pixel}');fbq('track','PageView');`}
        </Script>
      )}
    </>
  );
}
