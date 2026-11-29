'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import links from '../../public/site-navigation.json';

export function SiteHeader() {
  const pathname = usePathname() || '/';
  const active = pathname === '/' || pathname.startsWith('/game/') || pathname === '/how-it-works'
    ? '/' : pathname.startsWith('/teams') || pathname === '/team-methodology'
      ? '/teams' : pathname.startsWith('/power-rankings') || pathname === '/prediction-results'
        ? '/power-rankings' : pathname === '/around-the-nfl' ? '/around-the-nfl' : null;
  return <header className="site-header">
    <Link className="site-brand" href="/" aria-label="NFL Win Delta home">NFL Win Delta</Link>
    <nav className="site-nav" aria-label="Main navigation">
      {links.map(link => <Link key={link.href} href={link.href} aria-current={link.href === active ? 'page' : undefined}>{link.label}</Link>)}
    </nav>
  </header>;
}
