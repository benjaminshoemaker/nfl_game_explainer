'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { NotablePlay, NotableWeek, playDescription, weekLabel } from '@/lib/notablePlays';
import { summarizePlay, summarizeSequence, teamLabel } from '@/lib/notableSummaries';
import styles from './AroundTheNFL.module.css';

const number = (value: number) => value.toFixed(1);
const typeNames: Record<string, string> = { Rush: 'Designed rush', 'Pass Reception': 'Completion', 'Pass Incompletion': 'Incompletion', Sack: 'Sack', Punt: 'Punt', Kickoff: 'Kickoff' };
function probabilityRange(play: Pick<NotablePlay, 'match' | 'benefit' | 'before' | 'after'>) {
  const home = play.benefit === play.match.split(' at ')[1];
  return `${teamLabel(play.benefit)} win probability: ${number(home ? play.before : 100 - play.before)}% before → ${number(home ? play.after : 100 - play.after)}% after`;
}
function ProbabilityImpact({ play, sequence = false }: {
  play: Pick<NotablePlay, 'match' | 'benefit' | 'before' | 'after' | 'swing'>; sequence?: boolean;
}) {
  return <div className="probability-impact">
    <div className="impact-value"><strong>+{number(play.swing)}</strong><span>percentage points<br />{teamLabel(play.benefit)} win probability{sequence ? ' · net change' : ''}</span></div>
    <p className="probability-context">{probabilityRange(play)}{sequence ? ' · net change across five plays' : ''}</p>
  </div>;
}
function situationTime(play: NotablePlay) {
  const [period, clock] = play.time.split(' ');
  const periods: Record<string,string> = {Q1:'1st quarter', Q2:'2nd quarter', Q3:'3rd quarter', Q4:'4th quarter', OT:'overtime'};
  return `${clock} left in ${periods[period] || period}`;
}
function Situation({ play, endPlay = play }: { play: NotablePlay; endPlay?: NotablePlay }) {
  const [away, home] = play.match.split(' at ');
  const score = (value: NonNullable<NotablePlay['scoreBefore']>) => `${teamLabel(away)} ${value.away} – ${teamLabel(home)} ${value.home}`;
  const before = play.scoreBefore, after = endPlay.scoreAfter;
  const unchanged = before && after && before.home === after.home && before.away === after.away;
  const down = play.down && play.down >= 1 && play.down <= 4 ? `${['','1st','2nd','3rd','4th'][play.down]} & ${play.distance ?? '?'}${play.ballBefore ? ` at ${play.ballBefore}` : ''}` : null;
  return <div className="situation"><p><strong>{unchanged ? 'Score:' : 'Before:'}</strong> {before ? score(before) : 'Score unavailable'} · {situationTime(play)}{down ? ` · ${down}` : ''}</p>{after && !unchanged && <p><strong>After:</strong> {score(after)}</p>}</div>;
}
function Evidence({ play }: { play: NotablePlay }) {
  return <details><summary>Inspect play</summary><p>{play.text}</p><p>{probabilityRange(play)} · Play {play.id}</p>
    <Link href={`/game/${play.game}`}>Game report</Link>{' · '}
    <a href={`https://www.espn.com/nfl/playbyplay/_/gameId/${play.game}`} target="_blank" rel="noopener noreferrer">ESPN play-by-play ↗</a>
  </details>;
}
function More({ expanded, onClick, label, collapsedLabel, controls }: {
  expanded: boolean; onClick: () => void; label: string; collapsedLabel: string; controls: string;
}) {
  return <button type="button" className="more" aria-expanded={expanded} aria-controls={controls} onClick={onClick}>{expanded ? collapsedLabel : label}</button>;
}
function Header() {
  return <><header><div className="masthead"><Link className="brandLink" href="/">NFL Win Delta</Link> <span className="slash">/</span></div>
    <nav aria-label="Main navigation"><Link href="/">Games</Link><Link href="/teams">Teams</Link><Link href="/power-rankings">Power rankings</Link><Link href="/around-the-nfl" aria-current="page">Around the NFL</Link></nav></header>
    <div className="intro"><div className="eyebrow">The Sunday edition · Around the league</div><h1>Around the NFL</h1><p>The week’s biggest changes in win probability, with the plays and game situations behind them.</p></div></>;
}

export function AroundTheNFL({ initialSelection = 'current' }: { initialSelection?: string }) {
  const [selection, setSelection] = useState(initialSelection);
  const [loaded, setLoaded] = useState<{selection: string; data: NotableWeek} | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [retry, setRetry] = useState(0);
  const data = loaded?.selection === selection ? loaded.data : null;
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    async function refresh() {
      setRefreshing(true);
      try {
        const [kind, week] = selection.split(':');
        const query = selection === 'current' ? '' : `?seasontype=${kind}&week=${week}`;
        const response = await fetch(`/api/notable_plays${query}`, {signal: controller.signal, cache: 'no-store'});
        if (!response.ok) throw new Error('Could not update the weekly data.');
        const result: NotableWeek = await response.json();
        if (!Array.isArray(result.games) || !Array.isArray(result.leaders)) throw new Error('The weekly response was incomplete.');
        if (!active) return;
        setLoaded({selection, data: result});
        setError(null);
        // Keep current-week discovery active even after its last game ends.
        timer = setTimeout(refresh, result.final ? 300_000 : 60_000);
      } catch (failure) {
        if (!active) return;
        setError(failure instanceof Error ? failure.message : 'Could not update the weekly data.');
        timer = setTimeout(refresh, 60_000);
      } finally {
        if (active) setRefreshing(false);
      }
    }
    setError(null);
    refresh();
    return () => { active = false; controller.abort(); clearTimeout(timer); };
  }, [selection, retry]);
  useEffect(() => {
    const onBack = () => {const q = new URLSearchParams(window.location.search);setSelection(q.has('week') ? `${q.get('seasontype') || '2'}:${q.get('week')}` : 'current');};
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, []);
  function changeWeek(value: string) {
    setSelection(value);
    const url = new URL(window.location.href);
    url.searchParams.delete('week');url.searchParams.delete('seasontype');
    if (value !== 'current') {const [kind, week] = value.split(':');url.searchParams.set('seasontype', kind);url.searchParams.set('week', week);}
    window.history.pushState(null, '', url);
  }
  const weekControls = <div className="week-controls"><label>Week <select aria-label="Week" value={selection} onChange={event => changeWeek(event.target.value)}>
      <option value="current">Current week</option>
      {(loaded?.data.options || Array.from({length:18}, (_,i) => ({seasonType:2,week:i+1,label:`Week ${i+1}`}))).map(option => <option key={`${option.seasonType}:${option.week}`} value={`${option.seasonType}:${option.week}`}>{option.label}</option>)}
    </select></label><span>{data ? `${data.season} · ${data.options.find(option => option.week === data.week && option.seasonType === data.seasonType)?.label || weekLabel(data.week, data.seasonType)}` : 'Loading selected week…'}</span>
      <button type="button" disabled={refreshing} onClick={() => setRetry(value => value + 1)}>{refreshing ? 'Updating…' : 'Refresh'}</button>
    </div>;
  return <div className={styles.page}><Header />
    {!data && weekControls}
    {error && <p className="notice" role="alert">{error} {data ? 'Showing the last loaded data for this week.' : 'Retrying automatically.'}</p>}
    {data ? <LeagueWeekView key={`${data.season}:${data.seasonType}:${data.week}`} data={data} refreshing={refreshing} controls={weekControls} /> : <p className="empty" role="status">{error ? 'Weekly data is unavailable.' : 'Loading games and win probabilities…'}</p>}
  </div>;
}

export function LeagueWeekView({ data, refreshing = false, controls }: { data: NotableWeek; refreshing?: boolean; controls?: ReactNode }) {
  const [allPlays, setAllPlays] = useState(false), [allSequences, setAllSequences] = useState(false);
  const [allGames, setAllGames] = useState(false), [allTypes, setAllTypes] = useState(false);
  const [quarter, setQuarter] = useState('all');
  const lead = data.leaders[0];
  const total = (game: NotableWeek['games'][number]) => quarter === 'all' ? game.movement : game.checkpoints[quarter];
  const games = [...data.games].sort((a,b) => (total(b) ?? -1) - (total(a) ?? -1));
  const gaps = data.games.filter(game => !['complete','not-started'].includes(game.coverage));
  const missing = data.games.reduce((sum, game) => sum + game.missing + game.uncertain, 0);
  const sequences = allSequences ? data.sequences : data.sequences.slice(0, 3);
  const preferredTypes = ['Rush', 'Sack', 'Punt'];
  const selectedTypes = preferredTypes.flatMap(type => data.cohorts.filter(cohort => cohort.type === type));
  const cohorts = allTypes ? data.cohorts : [...selectedTypes, ...data.cohorts.filter(cohort => !preferredTypes.includes(cohort.type))].slice(0, 3);
  const stamp = new Date(data.asOf).toLocaleTimeString([], {hour:'numeric',minute:'2-digit',second:'2-digit'});
  return <>
    <div className="edition">{controls}<span className="update-status">{data.final ? 'Completed week' : data.state === 'live' ? 'Games in progress' : 'Week in progress'} · {refreshing ? 'Checking for updates…' : `Snapshot checked at ${stamp}`} {!data.complete && <a href="#league-coverage" className="coverage-link" onClick={() => { const details = document.getElementById('league-coverage'); if (details instanceof HTMLDetailsElement) details.open = true; }}>Rankings cover available plays only.</a>}</span></div>
    <div className="layout"><div><section aria-labelledby="swings-heading"><div className="section-head"><h2 id="swings-heading">Biggest swings</h2><span className="caption">Across the NFL</span></div><p className="caption">Ranked by change in ESPN’s estimated chance of winning. A rise from 10% to 30% is a gain of 20 percentage points.</p>
      {lead ? <article className="lead"><div className="meta"><span>#1 this week</span><span>{lead.match} · {lead.time}</span></div><h3>{summarizePlay(lead).headline}</h3><Situation play={lead} />{summarizePlay(lead).detail && <p>{summarizePlay(lead).detail}</p>}<ProbabilityImpact play={lead} /><Evidence play={lead} /></article> : <p className="empty">{data.startedGames ? 'No measured WP changes are available yet.' : 'Play rankings will appear after games start.'}</p>}
      <div id="league-play-list">{data.leaders.slice(1,allPlays ? 10 : 5).map(play => <article className="item" key={`${play.game}:${play.id}`}><span className="rank">{String(play.rank).padStart(2,'0')}</span><div><div className="meta">{play.match} · {play.time}</div><h3>{summarizePlay(play).headline}</h3><Situation play={play} /><ProbabilityImpact play={play} /><Evidence play={play} /></div></article>)}</div>
      {data.leaders.length > 5 && <More expanded={allPlays} onClick={() => setAllPlays(!allPlays)} label={`Show all ${data.leaders.length} swings`} collapsedLabel="Show top five" controls="league-play-list" />}
    </section><section className="sequences" aria-labelledby="sequence-heading"><div className="section-head"><h2 id="sequence-heading">More than one play</h2></div><p className="caption">The top ten five-play stretches by net change in win probability, excluding every play in the top ten individual swings. Selected stretches do not overlap.</p>
      <div id="league-sequence-list">{sequences.map(sequence => <article className="sequence" key={`${sequence.game}:${sequence.plays[0].id}`}><div className="meta">{sequence.match} · {sequence.start}–{sequence.end.split(' ')[0] === sequence.start.split(' ')[0] ? sequence.end.split(' ').slice(1).join(' ') : sequence.end}</div><h3>{summarizeSequence(sequence).headline}</h3><Situation play={sequence.plays[0]} endPlay={sequence.plays[sequence.plays.length-1]} />{summarizeSequence(sequence).detail && <p className="caption">{summarizeSequence(sequence).detail}</p>}<ProbabilityImpact play={sequence} sequence /><details><summary>Follow the five plays</summary><ol className="steps">{sequence.plays.map(play => <li key={play.id}><span className="step-value">{play.time} · {teamLabel(play.benefit)} win probability +{number(play.swing)} percentage points</span><p>{playDescription(play)}</p><Situation play={play} /></li>)}</ol></details></article>)}</div>
      {!sequences.length && <p className="empty">No qualifying five-play stretches yet. Stretches must have five consecutive measured plays and contain no top-ten individual swing.</p>}
      {data.sequences.length > 3 && <More expanded={allSequences} onClick={() => setAllSequences(!allSequences)} label={`Explore all ${data.sequences.length} sequences`} collapsedLabel="Show top three stretches" controls="league-sequence-list" />}
    </section></div><aside className="rail"><section aria-labelledby="movement-heading"><h2 id="movement-heading">The most back-and-forth</h2><p className="rail-intro">Games ranked by total win-probability movement in both directions.</p>
      <label className="checkpoint">Through <select aria-label="Cumulative game movement checkpoint" value={quarter} onChange={event => setQuarter(event.target.value)}><option value="all">{data.final ? 'Final' : 'Latest play'}</option><option value="1">First quarter</option><option value="2">Halftime</option><option value="3">Third quarter</option><option value="4">Regulation</option></select></label>
      <div className="movement-columns"><span>Game · latest score</span><span>Total movement<small>percentage points</small></span></div>
      <div id="league-game-list" aria-live="polite">{games.slice(0,allGames ? games.length : 5).map((game,index) => <div className="game-row" key={game.game}>
        <span className="game-rank">{total(game) !== null ? String(index+1).padStart(2,'0') : '—'}</span>
        <div className="game-info"><strong>{game.match}</strong><div className="caption">{game.score} · {game.statusDetail || game.status}</div>
          {game.coverage !== 'complete' && <div className="coverage-status">{game.coverage === 'not-started' ? 'No plays yet' : game.coverage === 'partial' ? 'Partial total' : game.coverage === 'stale' ? 'Stale total; excluded from play rankings' : 'Feed unavailable'}</div>}
        </div>
        <span className="movement-value" aria-label={total(game) === null ? 'Movement unavailable' : `${number(total(game)!)} percentage points of total win-probability movement`}>{total(game) === null ? '—' : number(total(game)!)}</span>
      </div>)}</div>
      {games.length > 5 && <More expanded={allGames} onClick={() => setAllGames(!allGames)} label={`All ${games.length} games`} collapsedLabel="Show top five" controls="league-game-list" />}
      {!games.length && <p className="empty">No games scheduled for this week.</p>}
      <details className="movement-explanation"><summary>How total movement is calculated</summary><p>If a team’s chance rises from 40% to 60%, then falls to 50%, that adds 30 percentage points of movement.</p><p>This total adds the size of each measured change, in either direction; it is not either team’s chance of winning. Totals can exceed 100. Longer games have more opportunities to accumulate movement. Partial totals omit missing or conflicting source values.</p></details>
    </section><section className="types" aria-labelledby="types-heading"><h2 id="types-heading">Big for its kind</h2><p className="rail-intro">The largest win-probability changes among non-scoring plays of each type this week.</p>
      <div id="league-type-list">{cohorts.map(cohort => <article className="type-entry" key={cohort.type}>
        <div className="type-heading"><span>{typeNames[cohort.type]}</span><span>#1 of {cohort.n} eligible plays</span></div>
        <h3>{summarizePlay(cohort.leader).headline}</h3>
        <div className="type-match">{cohort.leader.match} · {cohort.leader.time}</div>
        <Situation play={cohort.leader} />
        <ProbabilityImpact play={cohort.leader} />
        <div className="caption">#{cohort.leader.rank} among all eligible plays this week</div>
        <Evidence play={cohort.leader} />
      </article>)}</div>
      {!data.cohorts.length && <p className="empty">No eligible plays available yet.</p>}
      {data.cohorts.length > 3 && <More expanded={allTypes} onClick={() => setAllTypes(!allTypes)} label={data.cohorts.length === 6 ? 'All six play types' : `All ${data.cohorts.length} play types`} collapsedLabel="Show selected types" controls="league-type-list" />}
      <details className="type-explanation"><summary>Which plays qualify?</summary><p>Only non-scoring plays with known scores qualify; interceptions, fumbles, muffs, spikes and kneels are excluded. Designed rushes exclude quarterback scrambles. Each type is ranked by the size of its win-probability change this week, not historical rarity.</p></details>
    </section></aside></div>
    <footer><strong>About these numbers</strong><p>WP = win probability. All changes use ESPN’s estimates; they describe the source row, not individual player credit.</p><details id="league-coverage"><summary>Coverage &amp; ranking notes</summary><p>{gaps.length} games with incomplete or stale data; {missing} unmeasured or uncertain plays. {data.unavailableGames} game feeds excluded from play rankings.</p><p>Quarter checkpoints use the latest feed, not a recording of when updates first appeared.</p><p>{data.startedGames} of {data.games.length} games started · {data.final ? 'Updates every 5 minutes' : 'Updates every minute'}</p><p>{data.plays.toLocaleString('en-US')} measured plays. Timeouts, period markers, nullified plays, missing adjacent WP pairs and attribution-uncertain rows are excluded. Penalties may remain within measured plays. Changes describe the source row, not individual player credit.</p><p>Sequences contain five consecutive eligible plays, exclude all top-ten individual swings, and do not overlap. Up to ten are selected in descending order of net win-probability change. Missing data breaks a sequence. Play-type groups describe this week only; they are not historical rarity estimates. Scrambles are pass dropbacks, not designed rushes.</p><p>Rankings can change when ESPN adds or corrects a play. Stale games are listed separately and excluded from play rankings. Refreshing the page does not guarantee the source feed has advanced.</p><details><summary>Data status</summary>{data.games.map(game => <div className="source-status" key={game.game}><strong>{game.match}</strong>{game.warnings?.map(warning => <p key={warning}>{warning}</p>)}<p>{game.n} measured plays · {game.missing} missing WP pairs · {game.uncertain} uncertain.</p><p>Feed fetched: {game.fetchedAt ? new Date(game.fetchedAt).toLocaleString() : 'Unavailable'}<br />Last source play: {game.lastPlayAt ? new Date(game.lastPlayAt).toLocaleString() : 'Unavailable'}</p></div>)}</details></details></footer>
  </>;
}
