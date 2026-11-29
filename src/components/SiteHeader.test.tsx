import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SiteHeader } from './SiteHeader';
import links from '../../public/site-navigation.json';

const location = vi.hoisted(() => ({ path: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => location.path }));

describe('global navigation', () => {
  it.each([
    ['/', 'Games'], ['/game/123', 'Games'], ['/how-it-works', 'Games'],
    ['/teams', 'Teams'], ['/teams/SEA', 'Teams'], ['/team-methodology', 'Teams'],
    ['/power-rankings', 'Power rankings'], ['/prediction-results', 'Power rankings'],
    ['/around-the-nfl', 'Around the NFL'],
  ])('keeps the same links and marks the section on %s', (path, active) => {
    location.path = path;
    render(<SiteHeader />);
    const nav = screen.getByRole('navigation', {name: 'Main navigation'});
    expect(within(nav).getAllByRole('link').map(a => ({label:a.textContent, href:a.getAttribute('href')}))).toEqual(links);
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(within(nav).getByRole('link', {name:active})).toHaveAttribute('aria-current','page');
  });
});
