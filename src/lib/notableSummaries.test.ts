import { describe, expect, it } from 'vitest';
import type { NotablePlay, NotableSequence } from './notablePlays';
import completedWeeks from '@/data/notable-summary-review-fixtures.json';
import { summarizePlay, summarizeSequence } from './notableSummaries';
const play = (text: string, extra: Partial<NotablePlay> = {}): NotablePlay => ({id:'1',game:'game',match:'WSH at NYG',time:'Q4 0:57',quarter:4,type:'Passing Touchdown',text,cleanText:text,delta:-49.29,swing:49.29,benefit:'WSH',before:64.81,after:15.52,rank:1,...extra});
describe('factual notable summaries', () => {
  it('describes the touchdown and clock without inventing a lead or final result', () => {
    expect(summarizePlay(play('(No Huddle, Shotgun) J.Daniels pass short middle to S.Diggs for 32 yards, TOUCHDOWN. D.Stevens extra point is GOOD.'))).toEqual({headline:'Daniels finds Diggs for a 32-yard touchdown',detail:'The score comes with 57 seconds left in the fourth quarter.'});
  });
  it('uses the final ruling, not the overturned first down', () => {
    const summary = summarizePlay(play('J.Winston up the middle for 1 yard. Washington challenged the first down ruling, and the play was REVERSED.',{type:'Rush',cleanText:'J.Winston up the middle to NYG 11 for no gain (S.Styles; D.Wise).'}));
    expect(summary.headline).toBe('Winston’s first-down ruling is overturned');
    expect(summary.detail).toBe('The final ruling is no gain at the NYG 11-yard line.');
  });
  it('identifies the defender on an interception', () => {
    expect(summarizePlay(play('(Shotgun) J.McCarthy pass deep right intended for M.Nabers INTERCEPTED by R.Douglas at WAS 11. R.Douglas to WAS 11 for no gain.',{type:'Pass Interception Return'}))).toEqual({headline:'Douglas intercepts McCarthy',detail:'The interception is at the WSH 11-yard line.'});
  });
  it('does not turn a compound fumble or penalty into a simple gain', () => {
    expect(summarizePlay(play('J.Daniels pass to S.Diggs for 32 yards. FUMBLES, recovered by NYG.')).headline).toContain('then fumbles');
    const penalty = summarizePlay(play('J.Daniels pass to S.Diggs for 32 yards. PENALTY on WSH-A.Player, Offensive Holding, 10 yards, enforced at WSH 20.'));
    expect(penalty.headline).toContain('before penalty enforcement');
    expect(penalty.detail).toContain('offensive holding, 10 yards');
  });
  it('shows an opposing response after the main sequence event', () => {
    const td = play('J.Daniels pass to S.Diggs for 32 yards, TOUCHDOWN.');
    const response = play('J.McCarthy pass deep left to M.Fields pushed ob at WAS 48 for 21 yards.',{id:'2',type:'Pass Reception',delta:11.1,swing:11.1});
    const summary = summarizeSequence({plays:[td,response],match:'WSH at NYG'} as NotableSequence);
    expect(summary.headline).toBe('Daniels finds Diggs for a 32-yard touchdown');
    expect(summary.detail).toContain('Fields gains 21 yards on a pass from McCarthy. The completion reaches the WSH 48-yard line.');
  });
});


describe('completed-week regression cases', () => {
  const weeks = completedWeeks as Record<string, NotableSequence[]>;
  it('attributes rushing touchdowns to Cook and Williams, not eligible linemen', () => {
    expect(summarizeSequence(weeks['6'][7]).detail).toContain('Cook runs for a 3-yard touchdown');
    expect(summarizeSequence(weeks['6'][7]).detail).not.toContain('Corbett runs');
    expect(summarizeSequence(weeks['9'][8]).detail).toContain('Williams runs for a 1-yard touchdown');
    expect(summarizeSequence(weeks['9'][8]).detail).not.toContain('Jones runs');
  });
  it('retains scoring outcomes, return touchdowns, recovery and conversions', () => {
    expect(summarizeSequence(weeks['9'][0]).detail).toContain('39-yard touchdown');
    expect(summarizeSequence(weeks['9'][0]).detail).toContain('holding (declined)');
    expect(summarizeSequence(weeks['9'][0]).detail).toContain('two-point conversion fails');
    expect(summarizeSequence(weeks['3'][1]).headline).toContain('66 yards for a touchdown');
    expect(summarizeSequence(weeks['3'][2]).detail).toContain('LV recovers at the NO 4-yard line');
    expect(summarizeSequence(weeks['3'][0]).detail).toContain('two-point conversion succeeds');
  });
  it('explains accumulated progress and includes the concluding field goal', () => {
    expect(summarizeSequence(weeks['3'][4]).detail).toContain('three passes for 36 yards');
    expect(summarizeSequence(weeks['3'][4]).detail).toContain('BAL 29-yard line');
    expect(summarizeSequence(weeks['6'][5]).detail).toContain('Myers makes a 34-yard field goal');
    const pittsburgh = summarizeSequence(weeks['6'][0]).detail!;
    expect(pittsburgh.indexOf('Boswell makes a 58-yard field goal')).toBeLessThan(pittsburgh.indexOf('Dean intercepts Daniels'));
    expect(pittsburgh).toContain('40 yards to the TB 3-yard line');
  });
  it('does not misrepresent a spike as an incompletion or drop a runoff', () => {
    expect(summarizeSequence(weeks['9'][5]).detail).toContain('one spike');
    expect(summarizeSequence(weeks['9'][8]).detail).toContain('10-second runoff');
  });
  it('identifies a fourth-down stop before the next possession advances', () => {
    const summary = summarizeSequence(weeks['3'][5]);
    expect(summary.headline).toContain('DAL takes over on downs');
    expect(summary.detail).toContain('two passes for 68 yards');
  });
  it('keeps a blocked-punt touchdown in the headline despite a subsequent penalty', () => {
    const summary = summarizePlay(play('R.Sanchez punt is BLOCKED by J.Chestnut, RECOVERED by TEN-O.Oladejo at IND 14. O.Oladejo for 14 yards, TOUCHDOWN. PENALTY on TEN, Unsportsmanlike Conduct, 15 yards, enforced between downs.'));
    expect(summary.headline).toBe('Oladejo returns a blocked punt 14 yards for a touchdown');
    expect(summary.detail).toContain('Chestnut blocks Sanchez’s punt');
  });
  it('has no generic event placeholders or incorrect articles in the reviewed sequences', () => {
    for (const sequences of Object.values(weeks)) for (const sequence of sequences) {
      const summary = JSON.stringify(summarizeSequence(sequence));
      expect(summary).not.toMatch(/Penalty on the play|Fumble on the play|: Kickoff\.|Pass Reception|Pass Incompletion|a (8|11)-yard/);
    }
  });
});


it('uses source full names and retains initials when no unique name is available', () => {
  const p = play('S.Sanders pass short right to H.Fannin for 39 yards, TOUCHDOWN.', {playerNames:{'S.Sanders':'Shedeur Sanders','H.Fannin':'Harold Fannin Jr.'}});
  expect(summarizePlay(p).headline).toBe('Shedeur Sanders finds Harold Fannin Jr. for a 39-yard touchdown');
  expect(summarizePlay({...p,playerNames:{}}).headline).toBe('S. Sanders finds H. Fannin for a 39-yard touchdown');
});
