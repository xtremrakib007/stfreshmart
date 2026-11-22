// Title and description of this page for search engines and link previews.
export const metadata = {
  title: 'Admin',
  description: 'Shop administration.',
  alternates: {canonical: '/admin'},
  robots: {index: false, follow: false},
};

export default function Layout({children}: {children: React.ReactNode}) {
  return children;
}
