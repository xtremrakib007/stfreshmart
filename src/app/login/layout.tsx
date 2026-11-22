// Title and description of this page for search engines and link previews.
export const metadata = {
  title: 'Log in',
  description: 'Log in to your account.',
  alternates: {canonical: '/login'},
  robots: {index: false, follow: false},
};

export default function Layout({children}: {children: React.ReactNode}) {
  return children;
}
