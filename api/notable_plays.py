"""Current-season weekly play snapshots, shared by all local/warm-worker readers."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler
import copy
import json
import logging
import os
import sys
import threading
import time
import urllib.request
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from api.scoreboard import fetch_scoreboard, transform_game, ESPN_REQUEST_HEADERS, _decompress_response
from api.lib.notable_plays import summarize_game, rank_week

_LOCK = threading.Lock()
_WEEK_CACHE = {}
_GAME_CACHE = {}


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def fetch_game(game_id):
    # Bounded timeouts keep two batches of eight games inside the API time budget.
    urls = [f'https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event={game_id}',
            f'https://cdn.espn.com/core/nfl/playbyplay?xhr=1&gameId={game_id}']
    for url in urls:
        try:
            request = urllib.request.Request(url, headers=ESPN_REQUEST_HEADERS)
            with urllib.request.urlopen(request, timeout=6) as response:
                data = json.loads(_decompress_response(response.read()))
            return data.get('gamepackageJSON', data)
        except Exception:
            logging.warning('Weekly feed fetch failed for game %s', game_id)
    raise RuntimeError('Game feed unavailable')


def parse_selection(query):
    if not query.get('week') and not query.get('seasontype'):
        return None
    try:
        week = int(query['week'][0])
        season_type = int(query['seasontype'][0])
        if season_type not in (1, 2, 3) or not 1 <= week <= {1: 4, 2: 18, 3: 5}[season_type]:
            raise ValueError()
    except (ValueError, KeyError, IndexError):
        raise ValueError('Invalid week selection') from None
    return week, season_type


def week_identity(board):
    return (int(board['season']['year']), int(board['season']['type']), int(board['week']['number']))


def source_matches(raw, event, identity):
    try:
        header = raw['header']
        comp = header['competitions'][0]
        year, kind, week = identity
        if str(header['id']) != str(event['id']) or header['season']['year'] != year or header['season']['type'] != kind or header['week'] != week:
            return False
        board_comp = event['competitions'][0]
        scores = lambda c: {str(t['id']): str(t.get('score', 0)) for t in c['competitors']}
        if scores(comp) != scores(board_comp):
            return False
        # Compare state/clock too: equal scores do not establish a fresh live feed.
        a, b = comp.get('status') or {}, event.get('status') or {}
        for key in ('period', 'displayClock'):
            if key in a and key in b and a[key] != b[key]:
                return False
        return a.get('type', {}).get('state') == b.get('type', {}).get('state')
    except (KeyError, IndexError, TypeError):
        return False


def build_snapshot(board, selection=None, fetch=fetch_game, game_cache=None, now=None):
    """Dependency-injected for tests. No network is used by the ranker."""
    cache = game_cache if game_cache is not None else {}
    now = time.time() if now is None else now
    if 'error' in board:
        raise RuntimeError('Scoreboard unavailable')
    identity = week_identity(board)
    year, season_type, week = identity
    if selection and (week, season_type) != selection:
        raise RuntimeError('The scoreboard returned a different week')
    events = board.get('events') or []
    options = []
    for group in (board.get('leagues') or [{}])[0].get('calendar') or []:
        if not isinstance(group, dict) or str(group.get('value')) not in ('1', '2', '3'):
            continue
        for entry in group.get('entries') or []:
            options.append({'week': int(entry['value']), 'seasonType': int(group['value']),
                            'label': entry.get('label') or f"Week {entry['value']}"})
    if not options:
        options = [{'week': w, 'seasonType': 2, 'label': f'Week {w}'} for w in range(1, 19)]
    games, results, pending = [], [], []
    started = 0
    for event in events:
        game = transform_game(event)
        status = game['status']
        home, away = game['homeTeam'] or {}, game['awayTeam'] or {}
        item = {'game': game['gameId'], 'match': f"{away.get('abbr', '?')} at {home.get('abbr', '?')}",
                'score': f"{away.get('abbr', '?')} {away.get('score', 0)} – {home.get('abbr', '?')} {home.get('score', 0)}",
                'status': status, 'statusDetail': game['statusDetail'], 'movement': None,
                'checkpoints': {str(q): None for q in (1, 2, 3, 4)}, 'n': 0,
                'missing': 0, 'uncertain': 0, 'coverage': 'not-started', 'fetchedAt': None, 'lastPlayAt': None}
        games.append(item)
        if status in ('pregame', 'postponed', 'canceled'):
            continue
        started += 1
        key = (year, season_type, week, game['gameId'])
        cached = cache.get(key)
        ttl = 300 if status == 'final' else 30
        if cached and now - cached['at'] < ttl and source_matches(cached['raw'], event, identity):
            pending.append((event, item, key, cached, None))
        else:
            pending.append((event, item, key, cached, True))
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = {pool.submit(fetch, item['game']): (event, item, key, cached)
                   for event, item, key, cached, needs_fetch in pending if needs_fetch}
        loaded = [(event, item, cached, False) for event, item, key, cached, needs_fetch in pending if not needs_fetch]
        for future in as_completed(futures):
            event, item, key, cached = futures[future]
            try:
                raw = future.result()
                # Do not cache another game's payload or a broken response.
                header = raw['header']
                if str(header['id']) != item['game'] or (header['season']['year'], header['season']['type'], header['week']) != identity:
                    raise ValueError('Wrong game or week')
                record = {'raw': raw, 'at': now, 'fetchedAt': timestamp()}
                cache[key] = record
                loaded.append((event, item, record, False))
            except Exception:
                loaded.append((event, item, cached, True))
    for event, item, record, failed in loaded:
        if not record:
            item['coverage'] = 'unavailable'
            continue
        try:
            rows, sequences, summary = summarize_game(record['raw'], item['game'])
            item.update(summary)
            item['fetchedAt'] = record['fetchedAt']
            fresh = not failed and source_matches(record['raw'], event, identity)
            item['coverage'] = ('stale' if not fresh else 'partial' if summary['missing'] or summary['uncertain'] or not rows else 'complete')
            if fresh:
                results.append((rows, sequences, summary))
            # Stale totals remain visible on the game list, but cannot win a fresh ranking.
        except Exception:
            logging.exception('Could not normalize weekly game %s', item['game'])
            item['coverage'] = 'unavailable'
    complete = all(g['coverage'] in ('complete', 'not-started') for g in games)
    final = bool(events) and all(g['status'] in ('final', 'canceled') for g in games)
    response = rank_week(results)
    response.update({'season': year, 'seasonType': season_type, 'week': week, 'options': options,
                     'asOf': timestamp(), 'games': games, 'startedGames': started,
                     'complete': complete, 'final': final,
                     'state': 'final' if final else 'live' if any(g['status'] == 'in-progress' for g in games) else 'scheduled',
                     'unavailableGames': sum(g['coverage'] in ('stale', 'unavailable') for g in games)})
    return response


def get_snapshot(selection=None):
    # One refresh per selection per warm process. HTTP CDN caching shares results
    # across visitors; this is not a persistent cross-worker store or background job.
    with _LOCK:
        now = time.time()
        cached = _WEEK_CACHE.get(selection)
        if cached and now - cached[0] < 30:
            return copy.deepcopy(cached[1])
        kwargs = {} if selection is None else {'week': selection[0], 'seasontype': selection[1]}
        board = fetch_scoreboard(**kwargs)
        response = build_snapshot(board, selection, game_cache=_GAME_CACHE)
        _WEEK_CACHE[selection] = (time.time(), response)
        # Bounded caches for long-running local servers.
        if len(_GAME_CACHE) > 400:
            for key in sorted(_GAME_CACHE, key=lambda k: _GAME_CACHE[k]['at'])[:len(_GAME_CACHE) - 400]:
                del _GAME_CACHE[key]
        return copy.deepcopy(response)


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            selection = parse_selection(parse_qs(urlparse(self.path).query))
            data, code = get_snapshot(selection), 200
        except ValueError as error:
            data, code = {'error': str(error)}, 400
        except Exception:
            logging.exception('Weekly snapshot failed')
            data, code = {'error': 'Could not load the weekly play data. Please retry.'}, 503
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'public, max-age=0, s-maxage=30' if code == 200 else 'no-store')
        self.end_headers()
        self.wfile.write(json.dumps(data, allow_nan=False).encode())
