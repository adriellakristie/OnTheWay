// Subway routing, done in the browser on a compact map of the NYC subway
// (data/subway-graph.json, built from the MTA's free timetable by
// scripts/build_subway_graph.py). No routing API is involved.
// Depends on: js/mta-live.js (live arrivals), js/mapbox-api.js (getRoute,
// for the walking parts), turf.js
//
// A trip = walk to a station → wait → ride → (change lines) → walk.
// Waits use LIVE arrivals from the MTA's real-time feeds: the next train of
// that line at that platform after you'd get there (also at transfers).
// Where there's no live data (a feed is down, or it's further ahead than the
// feed predicts) the wait falls back to half the usual gap between trains in
// the timetable. A line with live data but no trains coming is avoided.
// Ride times between stations come from the timetable.

const SUBWAY_GRAPH_URL = 'data/subway-graph.json';
const WALK_SPEED_MS = 1.0;          // 1.3 m/s, with ~30% extra for the street grid vs a straight line
const MAX_WALK_TO_STATION_S = 15 * 60;
const CHANGE_PLATFORM_S = 90;       // getting off and walking to another line's platform

const SubwayRouter = {
    graph: null,
    loading: null,

    /** Load the subway map once (cached by the service worker afterwards). */
    async load() {
        if (this.graph) return this.graph;
        if (!this.loading) {
            this.loading = fetch(SUBWAY_GRAPH_URL)
                .then(response => {
                    if (!response.ok) throw new Error('Could not load the subway map');
                    return response.json();
                })
                .then(raw => (this.graph = this.index(raw)))
                .finally(() => { this.loading = null; });
        }
        return this.loading;
    },

    /** Lookup tables per time band: hops leaving each station, linked stations. */
    index(raw) {
        const hopsFrom = {};
        for (const [band, edges] of Object.entries(raw.edges)) {
            const byStation = (hopsFrom[band] = new Map());
            for (const [route, from, to, seconds, platform] of edges) {
                if (!byStation.has(from)) byStation.set(from, []);
                byStation.get(from).push({ route, to, seconds, platform });
            }
        }
        const links = new Map();
        for (const [from, to, seconds] of raw.transfers) {
            if (!links.has(from)) links.set(from, []);
            links.get(from).push({ to, seconds });
        }
        return { ...raw, hopsFrom, links };
    },

    /** Which timetable applies: weekday / weekend daytime, evening, or late night. */
    bandFor(date = new Date()) {
        const hour = date.getHours();
        if (hour < 5) return 'late';
        if (hour >= 21) return 'evening';
        const day = date.getDay();
        return day === 0 || day === 6 ? 'weekend' : 'weekday';
    },

    station(id) {
        const [name, lat, lon] = this.graph.stations[id];
        return { id, name, lat, lon };
    },

    line(routeId) {
        const [label, color, textColor] = this.graph.routes[routeId] || [routeId, '#808183', '#FFFFFF'];
        return { route: routeId, label, color, textColor };
    },

    walkSeconds(a, b) {
        return turf.distance([a.lon, a.lat], [b.lon, b.lat], { units: 'meters' }) / WALK_SPEED_MS;
    },

    /**
     * Fastest trip from origin to dest ({lat, lon}) leaving at `date`, using
     * `live` arrivals (from MtaLive.load()) where available.
     * Returns { band, totalSeconds, walkOnlySeconds, legs } where legs are
     *   { type: 'walk', from, to, seconds }
     *   { type: 'ride', ...line, board, alight, platform, stations: [ids], waitSeconds, waitIsLive, rideSeconds }
     *   { type: 'change', at, to, seconds }   (platform change or walking transfer)
     * or legs = null when walking the whole way is faster / no station is near.
     */
    plan(origin, dest, date = new Date(), live = null) {
        const band = this.bandFor(date);
        const startUnix = Math.floor(date.getTime() / 1000);
        const hopsFrom = this.graph.hopsFrom[band];
        const headway = this.graph.headway[band];
        const waitFor = (route, from, to) => (headway[`${route}|${from}|${to}`] || 600) / 2;
        // Rush-hour-only lines (6X, 7X, Z...) can only be boarded while they run
        const activeHours = this.graph.activeHours?.[band] || {};
        const runsAt = (route, secondsIntoTrip) => {
            const mask = activeHours[route];
            if (mask === undefined) return true;
            const hour = new Date(date.getTime() + secondsIntoTrip * 1000).getHours();
            return (mask & (1 << hour)) !== 0;
        };

        // States: "station|route" while on a train, "station|" while on foot at a station
        const best = new Map();
        const cameFrom = new Map();
        const heap = new MinHeap();
        const push = (seconds, station, route, from, how, extra) => {
            const key = `${station}|${route}`;
            if (seconds < (best.get(key) ?? Infinity)) {
                best.set(key, seconds);
                cameFrom.set(key, { from, how, extra });
                heap.push(seconds, { station, route, key });
            }
        };

        for (const [id, [, lat, lon]] of Object.entries(this.graph.stations)) {
            const walk = this.walkSeconds(origin, { lat, lon });
            if (walk <= MAX_WALK_TO_STATION_S) push(walk, id, '', null, 'walk', { walk });
        }

        const walkOnlySeconds = this.walkSeconds(origin, dest);
        let finish = { seconds: walkOnlySeconds, key: null };
        const done = new Set();

        while (heap.size) {
            const { seconds: t, item: { station, route, key } } = heap.pop();
            if (done.has(key)) continue;
            done.add(key);
            const here = this.graph.stations[station];

            if (route) {
                // On a train: get off here and walk, keep riding, or get off to change
                const walkOut = this.walkSeconds({ lat: here[1], lon: here[2] }, dest);
                if (walkOut <= MAX_WALK_TO_STATION_S && t + walkOut < finish.seconds) {
                    finish = { seconds: t + walkOut, key, walkOut };
                }
                for (const hop of hopsFrom.get(station) || []) {
                    if (hop.route === route) push(t + hop.seconds, hop.to, route, key, 'ride', { seconds: hop.seconds });
                }
                push(t + CHANGE_PLATFORM_S, station, '', key, 'off', { seconds: CHANGE_PLATFORM_S });
            } else {
                // On foot at a station: board a line (wait + first hop), or walk to a linked station
                for (const hop of hopsFrom.get(station) || []) {
                    const boardAt = startUnix + t;
                    let wait, waitIsLive = false;
                    if (MtaLive.covers(live, hop.route, boardAt)) {
                        wait = MtaLive.nextDeparture(live, hop.route, hop.platform, boardAt);
                        if (wait === null) continue;   // live data says no train coming here
                        waitIsLive = true;
                    } else {
                        if (!runsAt(hop.route, t)) continue;
                        wait = waitFor(hop.route, station, hop.to);
                    }
                    push(t + wait + hop.seconds, hop.to, hop.route, key, 'board', { wait, waitIsLive, platform: hop.platform, seconds: hop.seconds, at: station });
                }
                for (const link of this.graph.links.get(station) || []) {
                    push(t + link.seconds, link.to, '', key, 'link', { seconds: link.seconds });
                }
            }
        }

        if (!finish.key) return { band, totalSeconds: walkOnlySeconds, walkOnlySeconds, legs: null };
        return { band, totalSeconds: finish.seconds, walkOnlySeconds, legs: this.buildLegs(finish, cameFrom, origin, dest) };
    },

    /** Turn the search's breadcrumbs into walk / ride / change legs. */
    buildLegs(finish, cameFrom, origin, dest) {
        const steps = [];
        for (let key = finish.key; key; key = cameFrom.get(key).from) {
            const [station, route] = key.split('|');
            steps.push({ station, route, ...cameFrom.get(key) });
        }
        steps.reverse();

        const legs = [];
        let ride = null;
        const endRide = () => {
            if (ride) legs.push(ride);
            ride = null;
        };
        for (const step of steps) {
            if (step.how === 'walk') {
                legs.push({ type: 'walk', from: { ...origin }, to: this.station(step.station), seconds: step.extra.walk });
            } else if (step.how === 'board') {
                endRide();
                ride = {
                    type: 'ride', ...this.line(step.route),
                    board: this.station(step.extra.at), alight: this.station(step.station),
                    platform: step.extra.platform,
                    stations: [step.extra.at, step.station],
                    waitSeconds: step.extra.wait, waitIsLive: step.extra.waitIsLive, rideSeconds: step.extra.seconds
                };
            } else if (step.how === 'ride') {
                ride.stations.push(step.station);
                ride.alight = this.station(step.station);
                ride.rideSeconds += step.extra.seconds;
            } else if (step.how === 'off') {
                endRide();
                legs.push({ type: 'change', at: this.station(step.station), to: this.station(step.station), seconds: step.extra.seconds });
            } else if (step.how === 'link') {
                // Walking passage to a linked station: part of the walk in, or of a change
                const last = legs[legs.length - 1];
                if (last && (last.type === 'walk' || last.type === 'change')) {
                    last.to = this.station(step.station);
                    last.seconds += step.extra.seconds;
                } else {
                    legs.push({ type: 'change', at: this.station(step.station), to: this.station(step.station), seconds: step.extra.seconds });
                }
            }
        }
        endRide();
        // A platform change immediately followed by boarding is part of the
        // change; drop "changes" that don't lead anywhere (e.g. at the end).
        while (legs.length && legs[legs.length - 1].type === 'change') legs.pop();
        const lastStation = legs[legs.length - 1].alight;
        legs.push({ type: 'walk', from: lastStation, to: { ...dest }, seconds: finish.walkOut });
        return legs;
    }
};

/** Small binary min-heap for the route search. */
class MinHeap {
    constructor() { this.items = []; }
    get size() { return this.items.length; }
    push(priority, item) {
        const a = this.items;
        a.push({ seconds: priority, item });
        for (let i = a.length - 1; i > 0;) {
            const parent = (i - 1) >> 1;
            if (a[parent].seconds <= a[i].seconds) break;
            [a[parent], a[i]] = [a[i], a[parent]];
            i = parent;
        }
    }
    pop() {
        const a = this.items;
        const top = a[0];
        const last = a.pop();
        if (a.length) {
            a[0] = last;
            for (let i = 0; ;) {
                const l = 2 * i + 1, r = l + 1;
                let smallest = i;
                if (l < a.length && a[l].seconds < a[smallest].seconds) smallest = l;
                if (r < a.length && a[r].seconds < a[smallest].seconds) smallest = r;
                if (smallest === i) break;
                [a[smallest], a[i]] = [a[i], a[smallest]];
                i = smallest;
            }
        }
        return top;
    }
}

/**
 * Plan a subway trip for the app: route on the subway map, then replace the
 * estimated first/last walks with real Mapbox walking directions (accurate
 * times + a path to draw). Returns a route object shaped like a Mapbox
 * Directions route ({ duration, distance, geometry }) plus `subway` details.
 * Throws a friendly error if there's no sensible subway trip.
 */
async function getSubwayRoute(start, end, token, date = new Date()) {
    // Live arrivals are a bonus: if the feeds fail, the timetable is used
    const [, live] = await Promise.all([SubwayRouter.load(), MtaLive.load().catch(() => null)]);
    const plan = SubwayRouter.plan(start, end, date, live);

    if (!plan.legs) {
        const walkMinutes = Math.round(plan.walkOnlySeconds / 60);
        const error = new Error(walkMinutes <= 40
            ? `Walking is quicker than the subway for this trip (about ${walkMinutes} min).`
            : 'No subway route for this trip — there may be no station within a 15-minute walk (Staten Island also needs the ferry). Try Car or Bike.');
        error.walkInstead = walkMinutes <= 40;
        throw error;
    }

    // Real walking directions for the first and last walks
    const walks = plan.legs.filter(leg => leg.type === 'walk');
    await Promise.all(walks.map(async (leg) => {
        try {
            const walk = await getRoute(leg.from, leg.to, token, 'walking');
            leg.seconds = walk.duration;
            leg.distance = walk.distance;
            leg.geometry = walk.geometry;
        } catch (e) {
            leg.distance = turf.distance([leg.from.lon, leg.from.lat], [leg.to.lon, leg.to.lat], { units: 'meters' });
            leg.geometry = { type: 'LineString', coordinates: [[leg.from.lon, leg.from.lat], [leg.to.lon, leg.to.lat]] };
        }
    }));

    // Re-time the trip with the real walking times — a longer walk can mean
    // catching a later train, so live waits are looked up again. Ride legs
    // are drawn through their stations.
    const startUnix = Math.floor(date.getTime() / 1000);
    let coordinates = [];
    let distance = 0;
    let elapsed = 0;
    for (const leg of plan.legs) {
        leg.startsAt = elapsed;
        if (leg.type === 'walk') {
            coordinates = coordinates.concat(leg.geometry.coordinates);
            distance += leg.distance;
            elapsed += leg.seconds;
        } else if (leg.type === 'ride') {
            if (leg.waitIsLive) {
                const wait = MtaLive.nextDeparture(live, leg.route, leg.platform, startUnix + elapsed);
                if (wait !== null) leg.waitSeconds = wait;
            }
            leg.departsAt = new Date((startUnix + elapsed + leg.waitSeconds) * 1000);
            leg.geometry = { type: 'LineString', coordinates: leg.stations.map(id => [SubwayRouter.graph.stations[id][2], SubwayRouter.graph.stations[id][1]]) };
            coordinates = coordinates.concat(leg.geometry.coordinates);
            distance += turf.length(turf.lineString(leg.geometry.coordinates), { units: 'meters' });
            elapsed += leg.waitSeconds + leg.rideSeconds;
        } else {
            elapsed += leg.seconds;
        }
        leg.endsAt = elapsed;
    }

    return {
        duration: elapsed,
        distance,
        geometry: { type: 'LineString', coordinates },
        subway: {
            band: plan.band,
            bandLabel: SubwayRouter.graph.bands[plan.band],
            legs: plan.legs,
            live: {
                used: plan.legs.some(leg => leg.waitIsLive),
                allLive: plan.legs.filter(leg => leg.type === 'ride').every(leg => leg.waitIsLive),
                feedsFailed: live ? live.feedsFailed : ['all']
            }
        }
    };
}
