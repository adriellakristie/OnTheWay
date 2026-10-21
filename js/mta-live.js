// Live subway arrivals from the MTA's free real-time feeds (GTFS-realtime).
// No key needed, and the feeds allow browser requests (CORS: *).
// Feeds are protobuf; this file has a small decoder for just the fields we
// use (trip → line, and each stop's predicted time), so no library is needed.
//
// Used by js/subway-router.js: "next D at 161 St southbound after 12:04".

const MTA_FEED_BASE = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2F';
// One feed per group of lines (all eight together are ~100 KB compressed)
const MTA_FEEDS = ['gtfs', 'gtfs-ace', 'gtfs-bdfm', 'gtfs-g', 'gtfs-jz', 'gtfs-nqrw', 'gtfs-l', 'gtfs-si'];
const MTA_FEED_MAX_AGE_MS = 30 * 1000;   // the MTA updates them about every 30 s
const MTA_FEED_TIMEOUT_MS = 8000;

// ---------- Minimal protobuf reader ----------

class ProtoReader {
    constructor(bytes, start = 0, end = bytes.length) {
        this.bytes = bytes;
        this.pos = start;
        this.end = end;
    }

    get done() { return this.pos >= this.end; }

    /** Varints up to 2^53 (enough for Unix times); avoids 32-bit bit ops. */
    varint() {
        let result = 0, scale = 1, byte;
        do {
            byte = this.bytes[this.pos++];
            result += (byte & 0x7f) * scale;
            scale *= 128;
        } while (byte & 0x80);
        return result;
    }

    /** Next field: { field, wire, value } — value is a number or a sub-reader. */
    next() {
        const tag = this.varint();
        const field = Math.floor(tag / 8), wire = tag % 8;
        if (wire === 0) return { field, wire, value: this.varint() };
        if (wire === 2) {
            const length = this.varint();
            const sub = new ProtoReader(this.bytes, this.pos, this.pos + length);
            this.pos += length;
            return { field, wire, value: sub };
        }
        if (wire === 1) { this.pos += 8; return { field, wire, value: null }; }
        if (wire === 5) { this.pos += 4; return { field, wire, value: null }; }
        throw new Error(`Unsupported protobuf wire type ${wire}`);
    }

    string() {
        return new TextDecoder().decode(this.bytes.subarray(this.pos, this.end));
    }
}

/**
 * Decode a GTFS-realtime FeedMessage into
 *   { timestamp, trips: [{ tripId, routeId, stops: [{ stopId, time }] }] }
 * Field numbers from gtfs-realtime.proto.
 */
function decodeGtfsRealtime(buffer) {
    const root = new ProtoReader(new Uint8Array(buffer));
    const feed = { timestamp: 0, trips: [] };

    while (!root.done) {
        const { field, value } = root.next();
        if (field === 1 && value instanceof ProtoReader) {            // FeedHeader
            while (!value.done) {
                const f = value.next();
                if (f.field === 3) feed.timestamp = f.value;          // timestamp
            }
        } else if (field === 2 && value instanceof ProtoReader) {     // FeedEntity
            while (!value.done) {
                const f = value.next();
                if (f.field === 3 && f.value instanceof ProtoReader) { // trip_update
                    const trip = decodeTripUpdate(f.value);
                    if (trip.routeId && trip.stops.length) feed.trips.push(trip);
                }
            }
        }
    }
    return feed;
}

function decodeTripUpdate(reader) {
    const trip = { tripId: '', routeId: '', stops: [] };
    while (!reader.done) {
        const { field, value } = reader.next();
        if (field === 1 && value instanceof ProtoReader) {             // TripDescriptor
            while (!value.done) {
                const f = value.next();
                if (f.field === 1) trip.tripId = f.value.string();
                if (f.field === 5) trip.routeId = f.value.string();
            }
        } else if (field === 2 && value instanceof ProtoReader) {      // StopTimeUpdate
            const stop = { stopId: '', time: 0 };
            let arrival = 0, departure = 0;
            while (!value.done) {
                const f = value.next();
                if (f.field === 4) stop.stopId = f.value.string();
                if ((f.field === 2 || f.field === 3) && f.value instanceof ProtoReader) { // arrival / departure
                    let time = 0;
                    while (!f.value.done) {
                        const e = f.value.next();
                        if (e.field === 2) time = e.value;              // StopTimeEvent.time (Unix seconds)
                    }
                    if (f.field === 2) arrival = time; else departure = time;
                }
            }
            stop.time = departure || arrival;
            if (stop.stopId && stop.time) trip.stops.push(stop);
        }
    }
    return trip;
}

// ---------- Live arrivals ----------

const MtaLive = {
    cache: null,       // { fetchedAt, departures, linesWithData, feedsOk, feedsFailed }
    pending: null,

    /**
     * Fetch every feed (in parallel) and index departures by platform:
     *   departures: Map("D11S" → [{ route, time }] sorted by time)
     * Feeds that fail are skipped; lines in them fall back to the timetable.
     */
    async load({ force = false } = {}) {
        if (!force && this.cache && Date.now() - this.cache.fetchedAt < MTA_FEED_MAX_AGE_MS) return this.cache;
        if (this.pending) return this.pending;

        this.pending = Promise.all(MTA_FEEDS.map(async (name) => {
            try {
                const response = await fetch(MTA_FEED_BASE + name, { signal: AbortSignal.timeout(MTA_FEED_TIMEOUT_MS), cache: 'no-store' });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                return { name, feed: decodeGtfsRealtime(await response.arrayBuffer()) };
            } catch (error) {
                console.warn(`⚠️ MTA live feed ${name} unavailable (${error.message}) — using the timetable for its lines`);
                return { name, feed: null };
            }
        })).then(results => {
            const departures = new Map();
            const linesWithData = new Set();
            const horizon = new Map();   // line → latest predicted time (how far ahead the feed sees)
            for (const { feed } of results) {
                if (!feed) continue;
                for (const trip of feed.trips) {
                    linesWithData.add(trip.routeId);
                    for (const stop of trip.stops) {
                        horizon.set(trip.routeId, Math.max(horizon.get(trip.routeId) || 0, stop.time));
                        if (!departures.has(stop.stopId)) departures.set(stop.stopId, []);
                        departures.get(stop.stopId).push({ route: trip.routeId, time: stop.time });
                    }
                }
            }
            for (const list of departures.values()) list.sort((a, b) => a.time - b.time);
            this.cache = {
                fetchedAt: Date.now(),
                departures,
                linesWithData,
                horizon,
                feedsOk: results.filter(r => r.feed).length,
                feedsFailed: results.filter(r => !r.feed).map(r => r.name)
            };
            return this.cache;
        }).finally(() => { this.pending = null; });

        return this.pending;
    },

    /**
     * Seconds from `atUnixSeconds` until the next `route` train leaves
     * `platformId` (e.g. "D11S"), or null if the feed lists none within
     * `withinSeconds`. Express variants (6X/7X) count as their line in the
     * feeds, so they're matched by their base line too.
     */
    /**
     * Does the live data cover this line at this time? (Its feed loaded, the
     * line has trains in it, and the time is within how far ahead it predicts,
     * with a 10-minute margin.) If not, the timetable is used instead.
     */
    covers(live, route, atUnixSeconds) {
        const base = route.replace(/X$/, '');
        const until = live?.horizon.get(base);
        return !!until && live.linesWithData.has(base) && atUnixSeconds <= until - 600;
    },

    nextDeparture(live, route, platformId, atUnixSeconds, withinSeconds = 3600) {
        const list = live?.departures.get(platformId);
        if (!list) return null;
        const base = route.replace(/X$/, '');
        for (const d of list) {
            if (d.time < atUnixSeconds) continue;
            if (d.time - atUnixSeconds > withinSeconds) break;
            if (d.route === route || d.route === base) return d.time - atUnixSeconds;
        }
        return null;
    }
};
