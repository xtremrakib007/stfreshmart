// Title of this page; it is the shopper's own list, so search engines skip it.
export const metadata = {
  title: 'My favourites',
  robots: {index: false, follow: false},
};

export default function Layout({children}: {children: React.ReactNode}) {
  return children;
}
