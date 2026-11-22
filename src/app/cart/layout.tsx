// Title and description of this page for search engines and link previews.
export const metadata = {
  title: 'Cart',
  description: 'Your cart.',
  alternates: {canonical: '/cart'},
  robots: {index: false, follow: false},
};

export default function Layout({children}: {children: React.ReactNode}) {
  return children;
}
