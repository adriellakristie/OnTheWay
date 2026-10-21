#!/usr/bin/env python3
"""
Build data/subway-graph.json: a compact map of the NYC subway, made from the
MTA's free static timetable (GTFS), that the app routes on in the browser.

    python3 scripts/build_subway_graph.py            # download the latest MTA timetable
    python3 scripts/build_subway_graph.py path.zip   # or use a downloaded copy

Re-run when the MTA updates its timetable. Standard library only.

The raw timetable is ~36 MB of individual train stops — far too big for a
phone. Routing only needs, per time band:
  - which station follows which on each line, and the typical ride time
  - how often each line comes at each station (the typical wait is half that)
  - walking transfers between linked stations
which comes to ~20 KB gzipped.

Time bands matter: service patterns change by time (e.g. the 4 runs local
through Eastern Pkwy only at night). A trip is placed in a band by when it's
at each stop, and a hop only counts for a line in a band if it carries a real
share of that line's usual traffic (MIN_SHARE of the line's busier hops) —
otherwise a couple of early-evening local trains would add night-only stops
to daytime routing. Real branches (e.g. the A to Lefferts vs Far Rockaway,
each roughly half the trains) stay.

Waits are per direction and hop: uptown and downtown trains share a
station, so counting both would halve the gap between trains.

Each hop also records the platform it leaves from (e.g. "D11S" = 161 St
southbound), which is how the MTA's live feeds name stops — so the app can
look up live "next train" times for the exact direction you'd board.

Some lines only run part of a band — the 6X and 7X expresses and the Z only
in rush hours — so each line also records the hours it runs (activeHours),
and the router only boards a line while it's running.
"""
import collections
import csv
import io
import json
import statistics
import sys
import urllib.request
import zipfile
from datetime import date
from pathlib import Path

GTFS_URL = 'https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip'
OUT = Path(__file__).resolve().parent.parent / 'data' / 'subway-graph.json'

# Bands by the time a train is at a stop (seconds after midnight; GTFS times can pass 24:00)
# Late night ends at 5am: from about then, lines come back (e.g. the 5 in
# Manhattan), and counting that ramp-up as "late night" put them in 2am routes.
DAY_START, DAY_END = 5 * 3600, 21 * 3600
BANDS = ('weekday', 'weekend', 'evening', 'late')
MIN_SHARE = 0.25     # keep a hop if it carries >= 25% of the line's typical (75th percentile) hop traffic
DEFAULT_TRANSFER_S = 180


def read_gtfs(source):
    if source:
        data = Path(source).read_bytes()
    else:
        print(f'Downloading {GTFS_URL} ...')
        data = urllib.request.urlopen(GTFS_URL, timeout=120).read()
    archive = zipfile.ZipFile(io.BytesIO(data))
    return lambda name: csv.DictReader(io.TextIOWrapper(archive.open(name), encoding='utf-8-sig'))


def seconds(hms):
    h, m, s = map(int, hms.split(':'))
    return h * 3600 + m * 60 + s


def band_of(service, at_seconds):
    t = at_seconds % 86400
    if t < DAY_START:
        return 'late'        # midnight–5am: e.g. the 4 runs local
    if t >= DAY_END:
        return 'evening'     # 9pm–midnight: still mostly daytime patterns, less often
    return 'weekday' if service['wednesday'] == '1' else 'weekend'


def main():
    table = read_gtfs(sys.argv[1] if len(sys.argv) > 1 else None)

    stops = {r['stop_id']: r for r in table('stops.txt')}
    parent = {sid: (r['parent_station'] or sid) for sid, r in stops.items()}
    stations = {sid: r for sid, r in stops.items() if r.get('location_type') == '1'}
    routes = {r['route_id']: r for r in table('routes.txt')}
    services = {r['service_id']: r for r in table('calendar.txt')}
    trips = {r['trip_id']: r for r in table('trips.txt')}

    by_trip = collections.defaultdict(list)
    for r in table('stop_times.txt'):
        by_trip[r['trip_id']].append((int(r['stop_sequence']), seconds(r['departure_time']), parent[r['stop_id']], r['stop_id']))

    ride_times = collections.defaultdict(list)    # (band, route, from, to) -> [seconds]
    edge_trips = collections.Counter()            # (band, route, from, to) -> trains making that hop
    platforms = collections.defaultdict(collections.Counter)  # (band, route, from, to) -> platform ids used
    departures = collections.defaultdict(list)    # (band, route, from, to) -> departure times (one service day)

    for trip_id, calls in by_trip.items():
        trip = trips[trip_id]
        service = services.get(trip['service_id'])
        if not service:
            continue
        route = trip['route_id']
        calls.sort()
        is_weekday = service['wednesday'] == '1'
        is_saturday = service['saturday'] == '1' and '-H-' not in service['service_id']
        for (_, t1, a, platform), (_, t2, b, _) in zip(calls, calls[1:]):
            if a == b:
                continue
            band = band_of(service, t1)
            ride_times[(band, route, a, b)].append(t2 - t1)
            edge_trips[(band, route, a, b)] += 1
            platforms[(band, route, a, b)][platform] += 1
            # Waits come from ONE representative day per band — weekdays for
            # weekday / evening / late, Saturday for weekend. Mixing two days'
            # timetables interleaves their trains and halves the gaps.
            # A service day also lists overnight trains twice — at the start
            # (00:10) and as the previous night's tail (24:10) — so count only
            # the first copy, for the same reason.
            representative = is_saturday if band == 'weekend' else is_weekday
            if representative and t1 < 86400:
                departures[(band, route, a, b)].append(t1)

    graph = {
        'builtFrom': GTFS_URL,
        'builtOn': date.today().isoformat(),
        'bands': {'weekday': 'Mon–Fri 5am–9pm', 'weekend': 'Sat–Sun 5am–9pm', 'evening': '9pm–midnight', 'late': 'midnight–5am'},
        'stations': {sid: [r['stop_name'], round(float(r['stop_lat']), 5), round(float(r['stop_lon']), 5)]
                     for sid, r in stations.items()},
        'routes': {rid: [r['route_short_name'] or rid, '#' + (r['route_color'] or '808183'), '#' + (r['route_text_color'] or 'FFFFFF')]
                   for rid, r in routes.items()},
        'edges': {band: [] for band in BANDS},     # [route, from, to, seconds, platform]
        'headway': {band: {} for band in BANDS},   # "route|from|to" -> typical seconds between trains (one direction)
        'transfers': [],                           # [from, to, seconds] walking between linked stations
        'activeHours': {band: {} for band in BANDS},  # route -> 24-bit mask of hours with departures
    }

    # A line's "typical" hop traffic per band: 75th percentile of its hop counts
    counts = collections.defaultdict(list)
    for (band, route, a, b), n in edge_trips.items():
        counts[(band, route)].append(n)
    typical = {key: sorted(ns)[int(0.75 * (len(ns) - 1))] for key, ns in counts.items()}

    dropped = collections.Counter()
    kept = set()
    for (band, route, a, b), times in ride_times.items():
        if edge_trips[(band, route, a, b)] < MIN_SHARE * typical[(band, route)]:
            dropped[band] += 1
            continue
        kept.add((band, route, a, b))
        platform = platforms[(band, route, a, b)].most_common(1)[0][0]
        graph['edges'][band].append([route, a, b, round(statistics.median(times)), platform])

    hours = collections.defaultdict(int)
    for (band, route, a, b), times in departures.items():
        for t in times:
            hours[(band, route)] |= 1 << (t // 3600 % 24)
    for (band, route), mask in hours.items():
        graph['activeHours'][band][route] = mask

    for (band, route, a, b), times in departures.items():
        if (band, route, a, b) not in kept:
            continue
        times.sort()
        gaps = [y - x for x, y in zip(times, times[1:]) if y > x]
        if gaps:
            graph['headway'][band][f'{route}|{a}|{b}'] = round(statistics.median(gaps))

    for r in table('transfers.txt'):
        a, b = parent[r['from_stop_id']], parent[r['to_stop_id']]
        if a != b:
            graph['transfers'].append([a, b, int(r['min_transfer_time'] or DEFAULT_TRANSFER_S)])

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(graph, separators=(',', ':')))
    size = OUT.stat().st_size
    print(f"{len(graph['stations'])} stations, {len(graph['routes'])} lines, {len(graph['transfers'])} transfers")
    for band in BANDS:
        print(f"  {band:8} {len(graph['edges'][band]):5} line segments, {len(graph['headway'][band]):5} waits, {dropped[band]} rare patterns dropped")
    print(f'Wrote {OUT} ({size / 1024:.0f} KB)')


if __name__ == '__main__':
    main()
