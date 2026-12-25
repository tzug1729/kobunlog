import './globals.css';
import type { Metadata, Viewport } from 'next';
export const metadata: Metadata = {
  title: '古文録',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon-192.png', apple: '/icon-180.png' },
};
export const viewport: Viewport = { themeColor: '#fbfaf5', colorScheme: 'light' };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" data-framework="next">
      <body>{children}</body>
    </html>
  );
}
