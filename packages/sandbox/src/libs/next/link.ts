/** 'next/link': звичайне посилання <a href>, клік записується в змодельований роутер. */
import { createElement, type AnchorHTMLAttributes, type ReactNode } from 'react';
import { nextState } from './state.js';

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href: string | { pathname: string; query?: Record<string, string> }; children?: ReactNode; prefetch?: boolean; replace?: boolean };

export default function Link({ href, children, prefetch: _p, replace: _r, onClick, ...rest }: Props) {
  const url = typeof href === 'string' ? href : `${href.pathname}${href.query ? `?${new URLSearchParams(href.query)}` : ''}`;
  return createElement(
    'a',
    {
      ...rest,
      href: url,
      onClick: (e: { preventDefault(): void }) => {
        onClick?.(e as never);
        e.preventDefault();
        nextState.pushed.push(url);
      },
    },
    children,
  );
}
