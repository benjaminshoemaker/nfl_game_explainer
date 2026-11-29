"""Week-wide WP rankings from canonical source plays (no AI or EPA inference)."""
import math
import re
from .play_feed import build_play_feed, is_wp_play
from .nfl_core import final_play_text, classify_offense_play

TYPES = ('Rush', 'Pass Reception', 'Pass Incompletion', 'Sack', 'Punt', 'Kickoff')


def valid_probability(value):
    return isinstance(value, (float, int)) and not isinstance(value, bool) and math.isfinite(value) and 0 <= value <= 1


def player_names(raw):
    """Resolve only unambiguous game-specific abbreviations; never guess a roster."""
    candidates = {}
    def visit(value):
        if isinstance(value, dict):
            athlete = value.get('athlete')
            if isinstance(athlete, dict):
                full = athlete.get('displayName') or athlete.get('fullName')
                first, last = athlete.get('firstName'), athlete.get('lastName')
                if full and first and last:
                    surname = re.sub(r' (?:Jr\.?|Sr\.?|II|III|IV)$', '', last)
                    aliases = [f'{first[0]}.{surname}', f'{first[:2]}.{surname}']
                    if athlete.get('shortName'):
                        aliases.append(athlete['shortName'].replace(' ', ''))
                    for alias in aliases:
                        candidates.setdefault(alias, set()).add(full)
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)
    visit(raw.get('boxscore', {}))
    visit(raw.get('leaders', []))
    return {alias: next(iter(names)) for alias, names in candidates.items() if len(names) == 1}


def summarize_game(raw, game_id):
    competition = raw['header']['competitions'][0]
    home = next(c for c in competition['competitors'] if c['homeAway'] == 'home')
    away = next(c for c in competition['competitors'] if c['homeAway'] == 'away')
    ha, aa = home['team']['abbreviation'], away['team']['abbreviation']
    match = f'{aa} at {ha}'
    drives = raw.get('drives') or {}
    raw_plays = {}
    for drive in [*(drives.get('previous') or []), drives.get('current') or {}]:
        for play in drive.get('plays') or []:
            if play.get('id') and str(play['id']) not in raw_plays:
                raw_plays[str(play['id'])] = play
    stream = raw.get('winprobability') or []
    probabilities = {str(p['playId']): {'homeWinPercentage': p['homeWinPercentage']}
                     for p in stream if p.get('playId') is not None and valid_probability(p.get('homeWinPercentage'))}
    # An opening record is only a baseline if it precedes the actual play feed.
    first = stream[0] if stream else {}
    opening = first.get('homeWinPercentage') if str(first.get('playId')) not in raw_plays else None
    if not valid_probability(opening):
        opening = None
    feed = build_play_feed(raw, probabilities, opening)
    names = player_names(raw)
    rows, missing, uncertain, segments = [], [], [], []
    segment = 0
    warnings = set()
    for play in feed:
        text = final_play_text(play['text'])
        if rows and (play['quarter'] or 0) > 4 and rows[-1]['quarter'] <= 4:
            segment += 1  # Do not summarize regulation and overtime as one stretch.
        if not is_wp_play(play):
            continue
        if play['homeWpDelta'] is None:
            missing.append(play['id'])
            segment += 1
            continue
        if play['wpAttributionUncertain']:
            uncertain.append(play['id'])
            if play.get('wpUncertaintyReason'):
                warnings.add(play['wpUncertaintyReason'])
            segment += 1
            continue
        delta = play['homeWpDelta'] * 100
        quarter = play['quarter'] or 0
        row = {
            'id': play['id'], 'game': game_id, 'match': match,
            'time': f"{'OT' if quarter > 4 else 'Q' + str(quarter)} {play['clock'] or '—'}",
            'sourceTeam': play['sourceTeam'], 'ballBefore': play['ballBefore'],
            'ballAfter': (raw_plays[play['id']].get('end') or {}).get('possessionText'),
            'down': play['down'], 'distance': play['distance'],
            'scoreBefore': play['scoreBefore'], 'scoreAfter': play['scoreAfter'],
            'playerNames': {alias: full for alias, full in names.items() if alias in text},
            'quarter': quarter, 'type': play['type'], 'text': play['text'], 'cleanText': text,
            'delta': delta, 'swing': abs(delta), 'benefit': ha if delta >= 0 else aa,
            'before': play['homeWpBefore'] * 100, 'after': play['homeWpAfter'] * 100,
            'scoring': bool(play['scoreChange']),
            'scoreKnown': play['scoreBefore'] is not None and play['scoreAfter'] is not None,
            'isRun': classify_offense_play(raw_plays[play['id']])[1],
            'rank': 0,
        }
        rows.append(row)
        segments.append(segment)
    sequences = []
    for i in range(len(rows) - 4):
        batch = rows[i:i + 5]
        if segments[i] != segments[i + 4]:
            continue  # Never bridge unknown WP or an attribution gap.
        delta = batch[-1]['after'] - batch[0]['before']
        if abs(delta - sum(p['delta'] for p in batch)) > .01 or abs(delta) < .01:
            continue
        sequences.append({
            'game': game_id, 'match': match, 'start': batch[0]['time'], 'end': batch[-1]['time'],
            'before': batch[0]['before'], 'after': batch[-1]['after'], 'swing': abs(delta),
            'benefit': ha if delta > 0 else aa, 'plays': batch,
        })
    return rows, sequences, {
        'game': game_id, 'match': match, 'score': f"{aa} {away.get('score', '—')} – {ha} {home.get('score', '—')}",
        'movement': sum(p['swing'] for p in rows), 'n': len(rows),
        'missing': len(missing), 'uncertain': len(uncertain), 'warnings': sorted(warnings),
        'checkpoints': {str(q): sum(p['swing'] for p in rows if p['quarter'] <= q) for q in (1, 2, 3, 4)},
        'lastPlayAt': next((p.get('wallclock') or p.get('modified') for p in reversed(list(raw_plays.values()))
                            if p.get('wallclock') or p.get('modified')), None),
    }


def rank_week(game_results):
    rows = [p for result in game_results for p in result[0]]
    rows.sort(key=lambda p: (-p['swing'], p['game'], p['id']))
    for rank, play in enumerate(rows, 1):
        play['rank'] = rank
    leaders = rows[:10]
    top = {(p['game'], p['id']) for p in leaders}
    sequences, used = [], set()
    candidates = [s for result in game_results for s in result[1]]
    for sequence in sorted(candidates, key=lambda s: (-s['swing'], s['game'], s['plays'][0]['id'])):
        ids = {(p['game'], p['id']) for p in sequence['plays']}
        if ids & (used | top):
            continue
        sequence['topTenOverlap'] = len(ids & top)
        sequences.append(sequence)
        used |= ids
        if len(sequences) == 10:
            break
    cohorts = []
    for kind in TYPES:
        pool = [p for p in rows if p['type'] == kind and p['scoreKnown'] and not p['scoring']
                and not re.search(r'intercept|fumble|muff|spik|kneel', p['cleanText'], re.I)
                and (kind != 'Rush' or p['isRun'])]
        if pool:
            cohorts.append({'type': kind, 'n': len(pool), 'leader': pool[0]})
    return {'plays': len(rows), 'leaders': leaders, 'sequences': sequences, 'cohorts': cohorts}
