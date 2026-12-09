'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/', label: 'Головна' },
  { href: '/review', label: 'Повторення' },
  { href: '/goal', label: 'Змінити ціль' },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Головна навігація">
      {LINKS.map((l) => {
        const active = l.href === '/' ? path === '/' || path.startsWith('/topics') : path.startsWith(l.href);
        return (
          <Link key={l.href} href={l.href} aria-current={active ? 'page' : undefined}>
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
