import type { Metadata } from 'next';
import Link from 'next/link';
import { Nav } from '../components/nav';
import './globals.css';

export const metadata: Metadata = {
  title: 'learn — самостійне навчання',
  description: 'Локальна навчальна платформа: роудмапа, теорія, задачі в браузері та картки повторення.',
};

const MARK = ['fundamentals', 'frontend', 'backend', 'database', 'devops', 'architecture'];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uk">
      <body>
        <header className="header">
          <div className="header-inner">
            <Link href="/" className="brand">
              <span className="brand-mark" aria-hidden="true">
                {MARK.map((a) => (
                  <i key={a} style={{ background: `var(--line-${a})` }} />
                ))}
              </span>
              learn
            </Link>
            <Nav />
          </div>
        </header>
        <main className="main">{children}</main>
      </body>
    </html>
  );
}
