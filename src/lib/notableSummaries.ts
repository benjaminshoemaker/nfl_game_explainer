import type { NotablePlay, NotableSequence } from './notablePlays';

export interface PlaySummary { headline: string; detail?: string }
type Kind = 'completion' | 'incomplete' | 'spike' | 'scramble' | 'run' | 'sack' | 'turnover' | 'score' | 'kick' | 'kneel' | 'other';
interface Event extends PlaySummary { kind: Kind; actor?: string; yards?: number; end?: string; team?: string; milestone?: boolean }
const player = String.raw`([A-Z][a-z]?(?:\.[A-Z])*\.[\p{L}'’\-]+)`;
const match = (text: string, pattern: string) => text.match(new RegExp(pattern, 'iu'));
const fallbackName = (value: string) => {
  const surname = value.replace(/^(?:[A-Z][a-z]?\.)+/, '');
  return /^(Washington|Dallas|Houston|Cleveland)$/i.test(surname) ? value.replace(/\.(?=[A-Z])/g, '. ') : surname;
};
const team = (value: string) => ({WAS:'WSH',CLV:'CLE',BLT:'BAL',HST:'HOU',LA:'LAR',ARZ:'ARI'}[value] || value);
const teamNames: Record<string, string> = {ARI:'Arizona',ATL:'Atlanta',BAL:'Baltimore',BUF:'Buffalo',CAR:'Carolina',CHI:'Chicago',CIN:'Cincinnati',CLE:'Cleveland',DAL:'Dallas',DEN:'Denver',DET:'Detroit',GB:'Green Bay',HOU:'Houston',IND:'Indianapolis',JAX:'Jacksonville',KC:'Kansas City',LAC:'the Chargers',LAR:'the Rams',LV:'Las Vegas',MIA:'Miami',MIN:'Minnesota',NE:'New England',NO:'New Orleans',NYG:'the Giants',NYJ:'the Jets',PHI:'Philadelphia',PIT:'Pittsburgh',SEA:'Seattle',SF:'San Francisco',TB:'Tampa Bay',TEN:'Tennessee',WSH:'Washington'};
export const teamLabel = (abbr: string) => {
  const label = teamNames[team(abbr)] || abbr;
  return label[0].toUpperCase()+label.slice(1);
};
const fieldPhrase = (field: string, possession: string) => {
  const parts=field.split(' ');
  if (parts.length!==2) return field==='50' ? 'midfield' : field;
  return team(parts[0])===possession ? `its ${parts[1]}` : `${teamNames[team(parts[0])] || team(parts[0])}’s ${parts[1]}`;
};
const article = (yards: number) => /^(8|11|18|80|81|82|83|84|85|86|87|88|89)$/.test(String(yards)) ? 'an' : 'a';
const unit = (yards: number) => `${Math.abs(yards)} yard${Math.abs(yards) === 1 ? '' : 's'}`;
const gain = (yards: number) => yards < 0 ? `loses ${unit(yards)}` : yards === 0 ? 'gains no yards' : `gains ${unit(yards)}`;
const location = (text: string) => {
  const field = text.match(/(?:to|at) ([A-Z]{2,3}) (-?\d+)\b/);
  if (field) return Number(field[2]) <= 0 ? `${team(field[1])} end zone` : `${team(field[1])} ${field[2]}-yard line`;
  return /(?:to|at) 50\b/.test(text) ? '50-yard line' : undefined;
};
const count = (n: number) => ['zero','one','two','three','four','five'][n] || String(n);

function event(play: NotablePlay): Event {
  const name = (value: string) => play.playerNames?.[value] || (play.playerNames ? value.replace(/\.(?=[A-Z])/g, '. ') : fallbackName(value));
  // Remove administrative preambles before identifying who performed the action.
  const text = play.cleanText.replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(new RegExp(`${player} reported in as eligible\\.`, 'giu'), '')
    .replace(/Direct snap to [^.]+\.[^ .]+\./gi, '')
    .replace(/\*\* Injury Update:.*/i, '').replace(/\s+/g, ' ').trim();
  const main = text.split(/TWO-POINT CONVERSION ATTEMPT|PENALTY on|Penalty on/i)[0].trim();
  const at = location(main);
  const notes: string[] = [];
  if (/TWO-POINT CONVERSION ATTEMPT/i.test(text)) notes.push(/ATTEMPT SUCCEEDS/i.test(text) ? 'The two-point conversion succeeds.' : /ATTEMPT FAILS/i.test(text) ? 'The two-point conversion fails.' : 'A two-point conversion follows.');
  for (const penalty of text.matchAll(/Penalty on ([A-Z]{2,3})(?:-[^,]+)?,\s*([^,.]+)([^.]*)/gi)) {
    const disposition = /declined/i.test(penalty[3]) ? ' (declined)' : /between downs/i.test(penalty[3]) ? ' between downs' : '';
    const yards = penalty[3].match(/(\d+) yards/);
    notes.push(`${team(penalty[1])}: ${penalty[2].toLowerCase()}${yards && !/declined/i.test(penalty[3]) ? `, ${yards[1]} yards` : ''}${disposition}.`);
  }
  if (/10-second runoff/i.test(text)) notes.push('A 10-second runoff follows.');
  const finish = (e: Event): Event => {
    const enforced = /penalty/i.test(text) && notes.some(note => !/declined|between downs|conversion|runoff/.test(note));
    const clock = play.time.match(/^(Q4|OT) 0:(\d+)$/);
    const lateScore = e.kind === 'score' && !e.headline.includes('misses') && clock ? Number(clock[2]) === 0 ? `The score comes as ${clock[1] === 'OT' ? 'the overtime clock' : 'the fourth-quarter clock'} expires.` : `The score comes with ${Number(clock[2])} seconds left in ${clock[1] === 'OT' ? 'overtime' : 'the fourth quarter'}.` : undefined;
    return {...e, team: play.sourceTeam,
      headline: `${e.headline}${enforced ? ' before penalty enforcement' : ''}`,
      detail: [enforced ? e.detail?.replace(/The play ends at|The completion reaches/, 'Before enforcement, the ball reaches') : e.detail, ...notes, enforced && play.ballAfter ? `After enforcement, the ball is at ${play.ballAfter}.` : undefined, lateScore].filter(Boolean).join(' ') || undefined};
  };
  const recovery = match(main, `recover(?:ed|s)(?: by ([A-Z]{2,3})-${player})? at ([A-Z]{2,3}) (-?\\d+)`);
  let recoveryNote = recovery ? recovery[1] ? `${team(recovery[1])} recovers at the ${team(recovery[3])} ${recovery[4]}-yard line.` : `The ball is recovered at the ${team(recovery[3])} ${recovery[4]}-yard line.` : undefined;
  const recoveryReturn = recovery && main.slice(main.indexOf(recovery[0])).match(/\.\s*[A-Z]\.[\p{L}'’\-]+ to ([A-Z]{2,3}) (\d+) for (\d+) yards/iu);
  if (recoveryReturn) recoveryNote += ` The recovery is returned ${recoveryReturn[3]} yards to the ${team(recoveryReturn[1])} ${recoveryReturn[2]}-yard line.`;
  const interception = match(main, `${player} pass .*?INTERCEPTED by ${player}`);
  if (interception) {
    const returned = match(main, `${player} (?:for|.*?for) (\\d+) yards?, TOUCHDOWN`);
    const returnEnd = main.slice(main.indexOf('INTERCEPTED')).match(/\.\s*[A-Z][a-z]?\.[\p{L}'’\-]+ (?:to|pushed ob at|ran ob at) ([A-Z]{2,3}) (\d+) for (\d+) yards/iu);
    return finish({kind:'turnover', milestone:true, headline: returned ? `${name(interception[2])} returns an interception ${returned[2]} yards for a touchdown` : `${name(interception[2])} intercepts ${name(interception[1])}`,
      detail: /FUMBLE/i.test(main) ? `The return includes a fumble. ${recoveryNote || 'See the play details for the recovery.'}` : returned ? undefined : returnEnd ? `The return gains ${returnEnd[3]} yards to the ${team(returnEnd[1])} ${returnEnd[2]}-yard line.` : /Touchback/i.test(main) ? 'The interception results in a touchback.' : at ? `The interception is at the ${at}.` : undefined});
  }
  const blocked = match(main, `^${player} punt is BLOCKED by ${player}`);
  if (blocked) {
    const scorer = match(main, `${player} for (\\d+) yards?, TOUCHDOWN`);
    return finish({kind:'turnover',milestone:true,headline: scorer ? `${name(scorer[1])} returns a blocked punt ${scorer[2]} yards for a touchdown` : `${name(blocked[2])} blocks ${name(blocked[1])}’s punt`,detail: scorer ? `${name(blocked[2])} blocks ${name(blocked[1])}’s punt.` : recoveryNote});
  }
  const sack = match(main, `^${player} sacked .*?for -(\\d+) yards?`);
  if (sack) return finish({kind:/FUMBLE/i.test(main) ? 'turnover' : 'sack',milestone:/FUMBLE/i.test(main),headline:`${name(sack[1])} is sacked for ${article(Number(sack[2]))} ${sack[2]}-yard loss${/FUMBLE/i.test(main) ? ' and fumbles' : ''}`, detail: /FUMBLE/i.test(main) ? recoveryNote : at ? `The sack leaves the ball at the ${at}.` : undefined});
  const completion = match(main, `^${player} pass (?:.*? )?to ${player} .*?for (no gain|-?\\d+ yards?)`);
  if (completion) {
    const [,passer,receiver,yardText] = completion;
    const yards = yardText === 'no gain' ? 0 : parseInt(yardText);
    const td = /TOUCHDOWN/i.test(main);
    const fumble = /FUMBLE/i.test(main);
    return finish({kind:td ? 'score' : fumble ? 'turnover' : 'completion',milestone:td||fumble,actor:name(passer),yards,end:at,
      headline:td ? `${name(passer)} finds ${name(receiver)} for ${article(yards)} ${yards}-yard touchdown` : `${name(receiver)} ${gain(yards)} on a pass from ${name(passer)}${fumble ? ', then fumbles' : ''}`,
      detail:fumble ? recoveryNote : !td && at ? `The completion reaches the ${at}.` : undefined});
  }
  const spike = match(main, `^${player} spiked the ball`);
  if (spike) return finish({kind:'spike',actor:name(spike[1]),headline:`${name(spike[1])} spikes the ball to stop the clock`});
  const incomplete = match(main, `^${player} pass incomplete`);
  if (incomplete) return finish({kind:'incomplete',actor:name(incomplete[1]),headline:`${name(incomplete[1])} throws an incompletion`});
  const fieldGoal = match(main, `^${player} (\\d+) yard field goal is (GOOD|No Good)`);
  if (fieldGoal) return finish({kind:'score',milestone:true,headline:`${name(fieldGoal[1])} ${fieldGoal[3].toLowerCase()==='good' ? 'makes' : 'misses'} ${article(Number(fieldGoal[2]))} ${fieldGoal[2]}-yard field goal`});
  const punt = match(main, `^${player} punts (\\d+) yards`);
  if (punt) {
    const ret = match(main, `\\. ${player} .*?to ([A-Z]{2,3}) (\\d+) for (\\d+) yards`)
      || match(main, `\\. ${player} .*?(?:pushed ob at|ran ob at) ([A-Z]{2,3}) (\\d+) for (\\d+) yards`);
    return finish({kind:'kick',headline:`${name(punt[1])} punts ${punt[2]} yards`, detail: ret ? `${name(ret[1])} returns it ${ret[4]} yards to the ${team(ret[2])} ${ret[3]}-yard line.` : at ? `The punt ends at the ${at}${/fair catch/i.test(main) ? ' with a fair catch' : ''}.` : undefined});
  }
  if (/kicks \d+ yards/i.test(main)) {
    const touchback = main.match(/Touchback to the ([A-Z]{2,3}) (\d+)/i);
    const ret = match(main, `\\. ${player} .*?(?:to|ran ob at|pushed ob at) ([A-Z]{2,3}) (\\d+) for (\\d+) yards`);
    return finish({kind:'kick',headline:touchback ? `A touchback puts the ball at the ${team(touchback[1])} ${touchback[2]}-yard line` : ret ? `${name(ret[1])} returns the kickoff ${ret[4]} yards to the ${team(ret[2])} ${ret[3]}-yard line` : play.ballAfter ? `The kickoff puts the ball at ${play.ballAfter}` : 'The kickoff follows'});
  }
  const kneel = match(main, `^${player} kneels`);
  if (kneel) return finish({kind:'kneel',actor:name(kneel[1]),headline:`${name(kneel[1])} kneels`});
  // Anchor the runner to a football action, not an earlier eligible-player notice.
  const run = match(main, `^${player} (scrambles|left|right|up the middle|to) .*?for (no gain|-?\\d+ yards?)`);
  if (run && (/Rush|Rushing Touchdown/i.test(play.type) || run[2].toLowerCase()==='scrambles')) {
    const yards = run[3] === 'no gain' ? 0 : parseInt(run[3]);
    const td = /TOUCHDOWN/i.test(main), fumble = /FUMBLE/i.test(main);
    let headline = td ? `${name(run[1])} runs for ${article(yards)} ${yards}-yard touchdown` : `${name(run[1])} ${run[2].toLowerCase()==='scrambles' ? `scrambles for ${unit(yards)}` : gain(yards)}${fumble ? ', then fumbles' : ''}`;
    let detail = fumble ? recoveryNote : at ? `The play ends at the ${at}.` : undefined;
    if (/REVERSED/i.test(play.text) && /challenged the first down ruling/i.test(play.text)) {
      headline = `${name(run[1])}’s first-down ruling is overturned`;
      detail = `The final ruling is ${run[3]}${at ? ` at the ${at}` : ''}.`;
    }
    return finish({kind:td?'score':fumble?'turnover':run[2].toLowerCase()==='scrambles'?'scramble':'run',milestone:td||fumble,actor:name(run[1]),yards,end:at,headline,detail});
  }
  const selfFumble = match(main, `^${player} .*?FUMBLES, and recovers at ([A-Z]{2,3}) (\\d+)\\. ${player} .*?(?:ran ob at|to) ([A-Z]{2,3}) (\\d+) for (\\d+) yards`);
  if (selfFumble) return finish({kind:'run',headline:`${name(selfFumble[1])} recovers his own fumble, then runs ${selfFumble[7]} yards`,detail:`The play ends at the ${team(selfFumble[5])} ${selfFumble[6]}-yard line.`});
  // Preserve unsupported events as source text rather than an empty type label.
  return finish({kind:'other',headline:main.replace(/\.$/,'') || play.type});
}

export function summarizePlay(play: NotablePlay): PlaySummary {
  const e = event(play);
  return {headline:e.headline,detail:e.detail};
}

interface Stage { headline: string; detail: string; milestone: boolean }
export function summarizeSequence(sequence: NotableSequence): PlaySummary {
  const events = sequence.plays.map((play, index) => {
    const e = event(play), next = sequence.plays[index+1];
    if (play.down === 4 && play.sourceTeam && next?.sourceTeam && play.sourceTeam !== next.sourceTeam && ['run','incomplete','sack','completion','scramble'].includes(e.kind) && !/penalty/i.test(play.cleanText)) {
      e.headline = `${e.headline}; ${next.sourceTeam} takes over on downs`;
      e.milestone = true;
    }
    return e;
  });
  if (!events.length) return {headline:sequence.match};
  const stages: Stage[] = [];
  for (let i=0;i<events.length;) {
    const first = events[i];
    const batch = [first];
    // Combine a quarterback's consecutive actions, including clock stops,
    // without crossing a possession change, score, penalty or another actor.
    const passing = (e: Event) => !e.milestone && ['completion','incomplete','spike','scramble'].includes(e.kind) && !e.detail?.match(/declined|yards between downs|: .*\./);
    if (passing(first)) {
      while (i+batch.length<events.length && passing(events[i+batch.length]) && events[i+batch.length].actor===first.actor && events[i+batch.length].team===first.team) batch.push(events[i+batch.length]);
    }
    const running = (e: Event) => e.kind === 'run' && !e.milestone && !/penalty|declined|ruling/.test(`${e.headline} ${e.detail}`);
    if (running(first)) {
      while (i+batch.length<events.length && running(events[i+batch.length]) && events[i+batch.length].actor===first.actor && events[i+batch.length].team===first.team) batch.push(events[i+batch.length]);
    }
    if (batch.length>1 && running(first)) {
      const yards = batch.reduce((sum,e)=>sum+(e.yards||0),0);
      const headline = `${first.actor} ${gain(yards)} on ${count(batch.length)} runs`;
      stages.push({headline,detail:`${headline}${batch.at(-1)?.end ? `, ending at the ${batch.at(-1)!.end}` : ''}.`,milestone:false});
    } else if (batch.length>1) {
      const completions=batch.filter(e=>e.kind==='completion'), incompletions=batch.filter(e=>e.kind==='incomplete'), spikes=batch.filter(e=>e.kind==='spike'), scrambles=batch.filter(e=>e.kind==='scramble');
      const parts:string[]=[];
      if (completions.length) parts.push(`completes ${count(completions.length)} pass${completions.length===1?'':'es'} for ${unit(completions.reduce((sum,e)=>sum+(e.yards||0),0))}`);
      if (scrambles.length) parts.push(`scrambles for ${unit(scrambles.reduce((sum,e)=>sum+(e.yards||0),0))}`);
      if (incompletions.length) parts.push(`throws ${count(incompletions.length)} incompletion${incompletions.length===1?'':'s'}`);
      if (spikes.length) parts.push(`stops the clock with ${count(spikes.length)} spike${spikes.length===1?'':'s'}`);
      const headline=`${first.actor} ${parts.join(', ')}`;
      const lastLocation=[...batch].reverse().find(e=>e.end)?.end;
      stages.push({headline,detail:`${headline}${lastLocation ? `, reaching the ${lastLocation}` : ''}.`,milestone:false});
    } else {
      const keepDetail = i === events.length-1 || ['score','turnover','kick','other'].includes(first.kind) || /penalty|declined|ruling/.test(`${first.headline} ${first.detail}`);
      stages.push({headline:first.headline,detail:`${first.headline}. ${keepDetail ? first.detail||'' : ''}`.trim(),milestone:!!first.milestone});
    }
    i+=batch.length;
  }
  const milestones=stages.filter(s=>s.milestone);
  // Use the beginning and end of the meaningful progression in the headline;
  // every source play is represented chronologically in the supporting text.
  const chosen=milestones.length ? milestones : stages.filter(s=>!s.headline.includes('touchback')&&!s.headline.includes('kickoff'));
  let headline=chosen.length>1 ? `${chosen[0].headline}; ${chosen[chosen.length-1].headline}` : chosen[0]?.headline||stages[0].headline;
  if (!milestones.length) {
    const actionIndices = events.map((e,index)=>({e,index})).filter(({e})=>!['kick','kneel'].includes(e.kind));
    const first = actionIndices[0], last = actionIndices[actionIndices.length-1];
    if (first && last && first.e.team && first.e.team === last.e.team && actionIndices.every(({e})=>e.team===first.e.team)) {
      const start=sequence.plays[first.index].ballBefore, end=sequence.plays[last.index].ballAfter;
      if (start && end && start !== end) {
        const label=teamNames[first.e.team]||first.e.team;
        headline=`${label[0].toUpperCase()+label.slice(1)} moves from ${fieldPhrase(start,first.e.team)} to ${fieldPhrase(end,first.e.team)}`;
      }
    }
  }
  return {headline,detail:stages.map(s=>s.detail).join(' ')};
}
