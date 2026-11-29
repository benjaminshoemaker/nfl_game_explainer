import copy
import pytest
from api.lib.notable_plays import summarize_game, rank_week
from api.notable_plays import build_snapshot, parse_selection, source_matches


def sample(final=False):
    competitors = [
        {'id': '1', 'homeAway': 'home', 'score': '0', 'team': {'id': '1', 'abbreviation': 'HOM'}},
        {'id': '2', 'homeAway': 'away', 'score': '0', 'team': {'id': '2', 'abbreviation': 'AWY'}},
    ]
    status = {'period': 1, 'displayClock': '10:00', 'type': {'state': 'post' if final else 'in', 'completed': final, 'shortDetail': 'Final' if final else 'Q1 10:00'}}
    plays = [{'id': str(i), 'type': {'text': 'Rush'}, 'text': 'A.Runner left end for 5 yards.',
              'period': {'number': 1}, 'clock': {'displayValue': f'10:0{i}'},
              'start': {'team': {'id': '1'}, 'down': 1, 'distance': 10, 'yardsToEndzone': 50},
              'homeScore': 0, 'awayScore': 0, 'statYardage': 5} for i in range(1, 8)]
    raw = {'header': {'id': '123', 'season': {'year': 2026, 'type': 2}, 'week': 10,
                      'competitions': [{'id': '123', 'competitors': competitors, 'status': status}]},
           'drives': {'previous': [{'team': {'id': '1'}, 'plays': plays}]},
           'winprobability': [{'homeWinPercentage': .5}] + [{'playId': str(i), 'homeWinPercentage': .5 + i * .04} for i in range(1, 8)]}
    event = {'id': '123', 'status': copy.deepcopy(status), 'competitions': [{'competitors': competitors}]}
    board = {'season': {'year': 2026, 'type': 2}, 'week': {'number': 10}, 'events': [event]}
    return raw, board


def test_live_rankings_include_current_drive_deduplicate_and_do_not_use_future_rows():
    raw, board = sample()
    raw['drives']['current'] = {'plays': raw['drives']['previous'][0]['plays'][-2:]}
    result = build_snapshot(board, fetch=lambda _: raw)
    assert result['plays'] == 7
    assert result['complete'] and not result['final']
    assert result['games'][0]['movement'] == pytest.approx(28)
    assert not result['sequences']  # Every measured play is a top-ten swing.
    raw['drives']['previous'][0]['plays'] = raw['drives']['previous'][0]['plays'][:3]
    raw['drives'].pop('current')
    early = build_snapshot(board, fetch=lambda _: raw)
    assert early['plays'] == 3 and not early['sequences']
    assert early['games'][0]['movement'] == pytest.approx(12)


def test_missing_pairs_break_sequences_and_mark_coverage_partial():
    raw, board = sample()
    raw['winprobability'] = [p for p in raw['winprobability'] if p.get('playId') != '4']
    result = build_snapshot(board, fetch=lambda _: raw)
    assert not result['complete']
    assert result['games'][0]['missing'] == 2
    assert not result['sequences']
    assert all(p['id'] not in ('4', '5') for p in result['leaders'])


def test_missing_opening_probability_is_not_replaced_with_fifty_percent():
    raw, _ = sample()
    raw['winprobability'].pop(0)
    rows, _, summary = summarize_game(raw, '123')
    assert summary['missing'] == 1 and rows[0]['id'] == '2'


def test_stale_same_score_different_clock_is_excluded_and_failure_retains_old_total():
    raw, board = sample()
    cache = {}
    first = build_snapshot(board, fetch=lambda _: raw, game_cache=cache, now=100)
    assert first['complete']
    board['events'][0]['status']['displayClock'] = '9:00'
    assert not source_matches(raw, board['events'][0], (2026, 2, 10))
    def fail(_):
        raise RuntimeError('offline')
    second = build_snapshot(board, fetch=fail, game_cache=cache, now=131)
    assert second['games'][0]['coverage'] == 'stale'
    assert second['games'][0]['movement'] == pytest.approx(28)
    assert second['leaders'] == [] and not second['complete']


def test_cache_reuses_matching_final_and_rechecks_changed_score():
    raw, board = sample(final=True)
    cache, calls = {}, []
    def fetch(_):
        calls.append(1)
        return copy.deepcopy(raw)
    build_snapshot(board, fetch=fetch, game_cache=cache, now=100)
    second = build_snapshot(board, fetch=fetch, game_cache=cache, now=120)
    assert len(calls) == 1 and second['final']
    board['events'][0]['competitions'][0]['competitors'][0]['score'] = '3'
    build_snapshot(board, fetch=fetch, game_cache=cache, now=121)
    assert len(calls) == 2


def test_pregame_unavailable_and_wrong_week_are_not_empty_successes():
    raw, board = sample()
    def fail(_):
        raise RuntimeError('offline')
    result = build_snapshot(board, fetch=fail)
    assert result['games'][0]['movement'] is None
    assert not result['complete']
    board['events'][0]['status']['type']['state'] = 'pre'
    scheduled = build_snapshot(board, fetch=fail)
    assert scheduled['startedGames'] == 0 and scheduled['games'][0]['coverage'] == 'not-started'
    with pytest.raises(RuntimeError):
        build_snapshot(board, selection=(9, 2), fetch=fail)


def test_overtime_counts_in_total_but_not_regulation_and_scrambles_not_run_cohort():
    raw, _ = sample(final=True)
    raw['drives']['previous'][0]['plays'][-1]['period']['number'] = 5
    for p in raw['drives']['previous'][0]['plays']:
        p['text'] = 'Q.Quarterback scrambles left end for 5 yards.'
    rows, sequences, summary = summarize_game(raw, '123')
    result = rank_week([(rows, sequences, summary)])
    assert summary['movement'] == pytest.approx(28)
    assert summary['checkpoints']['4'] == pytest.approx(24)
    assert not result['cohorts']


@pytest.mark.parametrize('query', [{'week':['0'],'seasontype':['2']}, {'week':['19'],'seasontype':['2']}, {'week':['1']}, {'seasontype':['2']}])
def test_bad_selection(query):
    with pytest.raises(ValueError):
        parse_selection(query)


def test_source_score_spike_excludes_both_wp_transitions_and_preserves_actual_values():
    import json
    from pathlib import Path
    from api.lib.play_feed import build_play_feed
    raw = json.loads((Path(__file__).parent / 'fixtures/notable-score-spike.json').read_text())
    probabilities = {p['playId']: p for p in raw['winprobability']}
    feed = build_play_feed(raw, probabilities, None)
    assert [p['id'] for p in feed if p['wpAttributionUncertain']] == ['4018730032893', '4018730032918']
    assert feed[1]['homeWpAfter'] == .3049  # Source preserved, not repaired.
    assert feed[1]['scoreAfter'] == {'home': 13, 'away': 6}
    rows, sequences, summary = summarize_game(raw, '401873003')
    assert not rows and not sequences
    assert summary['uncertain'] == 2
    assert summary['warnings']


def test_large_genuine_scoring_swing_is_not_filtered():
    raw, _ = sample()
    plays = raw['drives']['previous'][0]['plays']
    for p in plays[3:]:
        p['homeScore'] = 7
    plays[3]['text'] = 'A.Runner for 5 yards, TOUCHDOWN.'
    plays[3]['type']['text'] = 'Rushing Touchdown'
    raw['winprobability'][4]['homeWinPercentage'] = .01
    rows, _, summary = summarize_game(raw, '123')
    assert any(p['id'] == '4' for p in rows)
    assert summary['uncertain'] == 0


def test_regulation_marker_excluded_and_sequences_do_not_bridge_overtime():
    raw, _ = sample()
    plays = raw['drives']['previous'][0]['plays']
    for i, p in enumerate(plays):
        p['period']['number'] = 4 if i < 4 else 5
    plays[3]['type']['text'] = 'End of Regulation'
    plays[3]['text'] = 'END QUARTER 4'
    rows, sequences, summary = summarize_game(raw, '123')
    assert len(rows) == 6
    assert not sequences
    assert all(p['type'] != 'End of Regulation' for p in rows)


def test_names_are_game_specific_unambiguous_and_preserve_suffixes():
    from api.lib.notable_plays import player_names
    def athlete(first, last):
        return {'athlete': {'firstName': first, 'lastName': last, 'displayName': f'{first} {last}'}}
    raw = {'boxscore': {'players': [athlete('Shedeur', 'Sanders'), athlete('Harold', 'Fannin Jr.'), athlete('John', 'Smith'), athlete('James', 'Smith')]}}
    names = player_names(raw)
    assert names['S.Sanders'] == 'Shedeur Sanders'
    assert names['H.Fannin'] == 'Harold Fannin Jr.'
    assert 'J.Smith' not in names


def test_terminal_probability_contradicting_final_score_is_excluded():
    raw, _ = sample(final=True)
    for play in raw['drives']['previous'][0]['plays']:
        play['homeScore'], play['awayScore'] = 23, 16
    last = raw['drives']['previous'][0]['plays'][-1]
    last.update(homeScore=23, awayScore=22, text='S.Sanders pass to H.Fannin for 39 yards, TOUCHDOWN. TWO-POINT CONVERSION ATTEMPT FAILS.')
    last['type']['text'] = 'Passing Touchdown'
    raw['header']['competitions'][0]['competitors'][0]['score'] = '23'
    raw['header']['competitions'][0]['competitors'][1]['score'] = '22'
    raw['winprobability'][-1]['homeWinPercentage'] = 0
    rows, sequences, info = summarize_game(raw, '123')
    assert last['id'] not in {p['id'] for p in rows}
    assert info['uncertain'] == 1
    assert 'final score' in info['warnings'][0]
    assert all(last['id'] not in {p['id'] for p in s['plays']} for s in sequences)
    raw['winprobability'][-1]['homeWinPercentage'] = 1
    rows, _, info = summarize_game(raw, '123')
    assert last['id'] in {p['id'] for p in rows}
    assert info['uncertain'] == 0


def test_sequences_exclude_top_ten_and_each_other_without_stitching_windows():
    rows, _, info = summarize_game(sample()[0], '123')
    template = rows[0]
    plays = [dict(template, id=str(i), swing=100-i) for i in range(30)]
    candidates = [
        {'game': '123', 'plays': plays[start:start+5], 'swing': 200-start}
        for start in range(26)
    ]
    ranked = rank_week([(plays, candidates, info)])
    assert [s['plays'][0]['id'] for s in ranked['sequences']] == ['10', '15', '20', '25']
    top = {p['id'] for p in ranked['leaders']}
    used = set()
    for sequence in ranked['sequences']:
        ids = {p['id'] for p in sequence['plays']}
        assert not ids & (top | used)
        assert sequence['topTenOverlap'] == 0
        used |= ids
