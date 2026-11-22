// Title and description of this page for search engines and link previews.
export const metadata = {
  title: 'Checkout',
  description: 'Place your order.',
  alternates: {canonical: '/checkout'},
  robots: {index: false, follow: false},
};

export default function Layout({children}: {children: React.ReactNode}) {
  return children;
}
