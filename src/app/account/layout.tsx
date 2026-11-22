// Title and description of this page for search engines and link previews.
export const metadata = {
  title: 'My account',
  description: 'Your orders, deliveries and balance.',
  alternates: {canonical: '/account'},
  robots: {index: false, follow: false},
};

export default function Layout({children}: {children: React.ReactNode}) {
  return children;
}
