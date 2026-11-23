// robots.txt: search engines may read the shop, not the private pages.
export const dynamic = 'force-static';

export default function robots() {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/account', '/checkout', '/cart', '/login', '/pay'],
    },
    sitemap: 'https://www.stfreshmart.my/sitemap.xml',
  };
}
