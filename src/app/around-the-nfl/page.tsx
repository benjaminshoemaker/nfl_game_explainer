import type { Metadata } from 'next';
import { AroundTheNFL } from './AroundTheNFL';

export const metadata: Metadata = {
  title: 'Around the NFL · NFL Win Delta',
  description: 'Weekly win-probability changes, five-play sequences and cumulative movement across NFL games.',
};

export default async function Page({ searchParams }: { searchParams: Promise<{week?: string; seasontype?: string}> }) {
  const params = await searchParams;
  const week = Number(params.week), kind = Number(params.seasontype || 2);
  const valid = [1,2,3].includes(kind) && Number.isInteger(week) && week >= 1 && week <= (kind === 2 ? 18 : kind === 1 ? 4 : 5);
  return <AroundTheNFL initialSelection={valid ? `${kind}:${week}` : 'current'} />;
}
