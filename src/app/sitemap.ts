// sitemap.xml: the shop's public pages, for search engines.
export const dynamic = 'force-static';

const SITE = 'https://www.stfreshmart.my';
const PAGES = [
  '',
  '/quick-order',
  '/promotions',
  '/new',
  '/best-sellers',
  '/track',
  '/reviews',
  '/delivery',
  '/about',
  '/contact',
  '/signup',
  '/terms',
];

export default function sitemap() {
  return PAGES.map((p) => ({
    url: SITE + p,
    changeFrequency: p ? 'weekly' : 'daily',
    priority: p ? 0.7 : 1,
  }));
}
