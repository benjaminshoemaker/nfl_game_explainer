import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import archive from '@/data/notable-week-2026-03.json';
import type { NotableWeek } from '@/lib/notablePlays';
import { AroundTheNFL, LeagueWeekView } from './AroundTheNFL';

const fixture: NotableWeek = {
  ...archive, seasonType: 2, asOf: '2026-11-14T20:00:00Z', final: true, complete: false,
  state: 'final', startedGames:16, unavailableGames:0,
  options:[{week:3,seasonType:2,label:'Week 3'},{week:10,seasonType:2,label:'Week 10'}],
  games: archive.games.map(game => ({...game, missing:game.missing.length, uncertain:game.uncertain.length,
    coverage:game.uncertain.length ? 'partial' : 'complete', status:'final', statusDetail:'Final', fetchedAt:'2026-11-14T20:00:00Z',lastPlayAt:null})),
};
const response = (value: NotableWeek) => ({ok:true,json:async()=>value}) as Response;
afterEach(() => {vi.unstubAllGlobals();vi.useRealTimers();window.history.replaceState(null,'','/around-the-nfl');});

describe('weekly league page', () => {
  it('expands all sections and discloses incomplete rankings', () => {
    render(<LeagueWeekView data={fixture} />);
    for (const [id,label,expected] of [
      ['league-play-list','Show all 10 swings',9], ['league-sequence-list','Explore all 10 sequences',10],
      ['league-type-list','All six play types',6],
    ] as const) {
      fireEvent.click(screen.getByRole('button',{name:label}));
      expect(document.getElementById(id)!.querySelectorAll('article')).toHaveLength(expected);
    }
    fireEvent.click(screen.getByRole('button',{name:'All 16 games'}));
    expect(document.querySelectorAll('#league-game-list .game-row')).toHaveLength(16);
    expect(screen.getByText('Rankings cover available plays only.')).toBeInTheDocument();
    expect(within(document.getElementById('league-game-list')!).getByText(/Partial total/)).toBeInTheDocument();
  });
  it('changes game checkpoints while keeping the weekly play data', () => {
    render(<LeagueWeekView data={fixture} />);
    const games = document.getElementById('league-game-list')!;
    expect(games.textContent).toContain('605.9');
    fireEvent.change(screen.getByRole('combobox'),{target:{value:'1'}});
    expect(games.textContent).not.toContain('605.9');
    expect(document.querySelector('.lead')!.textContent).toContain('68.1');
    fireEvent.change(screen.getByRole('combobox'),{target:{value:'all'}});
    expect(games.textContent).toContain('605.9');
  });
  it('shows away-team probability from the beneficiary perspective', () => {
    render(<LeagueWeekView data={fixture} />);
    fireEvent.click(screen.getByRole('button',{name:'Explore all 10 sequences'}));
    const section = document.getElementById('league-sequence-list')!;
    expect(within(section).getByText('Las Vegas win probability: 49.7% before → 85.8% after · net change across five plays')).toBeInTheDocument();
  });
  it('defaults to current week, clears old content on selection, and retains same-week content on failure', async () => {
    let resolveWeek: (value:Response)=>void = ()=>{};
    const fetch = vi.fn().mockResolvedValueOnce(response(fixture))
      .mockImplementationOnce(()=>new Promise<Response>(resolve=>{resolveWeek=resolve;}))
      .mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch',fetch);
    render(<AroundTheNFL />);
    await screen.findByText(/2026 · Week 3/);
    expect(fetch.mock.calls[0][0]).toBe('/api/notable_plays');
    fireEvent.change(screen.getByRole('combobox',{name:'Week'}),{target:{value:'2:10'}});
    await waitFor(()=>expect(fetch).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/2026 · Week 3/)).not.toBeInTheDocument();
    expect(window.location.search).toContain('week=10');
    await act(async()=>resolveWeek(response({...fixture,week:10})));
    await screen.findByText(/2026 · Week 10/);
    fireEvent.click(screen.getByRole('button',{name:'Refresh'}));
    await screen.findByRole('alert');
    expect(screen.getByText(/2026 · Week 10/)).toBeInTheDocument();
    expect(screen.getByText(/Showing the last loaded data/)).toBeInTheDocument();
  });
  it('polls an unfinished week after a minute', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValue(response({...fixture,final:false,state:'live'}));
    vi.stubGlobal('fetch',fetch);
    render(<AroundTheNFL />);
    await act(async()=>{await Promise.resolve();});
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async()=>{await vi.advanceTimersByTimeAsync(60000);});
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});


it('shows full names, score context and labeled probability changes', () => {
  const lead = {...fixture.leaders[0], playerNames:{'C.Ward':'Cam Ward','J.Holland':'Jevon Holland'},
    scoreBefore:{home:12,away:7},scoreAfter:{home:12,away:7},down:2,distance:7,ballBefore:'NYG 7'};
  render(<LeagueWeekView data={{...fixture,leaders:[lead]}} />);
  const card = document.querySelector('.lead')!;
  expect(card.textContent).toContain('Jevon Holland intercepts Cam Ward');
  expect(card.textContent).toContain('Tennessee 7 – The Giants 12');
  expect(card.textContent).toContain('2nd & 7 at NYG 7');
  expect(card.textContent).toContain('percentage points');
  expect(card.textContent).toContain('win probability:');
  expect(within(card as HTMLElement).getByText('Score:')).toBeInTheDocument();
  expect(within(card as HTMLElement).queryByText('After:')).not.toBeInTheDocument();
  expect(card.textContent).toContain('% before →');
});
