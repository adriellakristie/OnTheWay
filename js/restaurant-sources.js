// Restaurant data sources - Multiple APIs for comprehensive coverage
// Depends on: js/borough-utils.js (NYC_SERVICE_BBOX), js/trip-options.js
// (placeMatchesCuisines), turf.js

/**
 * Fetch restaurants from Foursquare API
 * Free tier: 99,999 requests/month
 */
async function fetchFoursquareRestaurants(lat, lon, radius = 2000) {
    // You'll need to get a free API key from: https://foursquare.com/developers/apps
    const FOURSQUARE_API_KEY = CONFIG.FOURSQUARE_API_KEY || '';
    
    if (!FOURSQUARE_API_KEY) {
        console.log('Foursquare API key not configured');
        return [];
    }
    
    try {
        const url = `https://api.foursquare.com/v3/places/search?ll=${lat},${lon}&radius=${radius}&categories=13000&limit=50`;
        
        const response = await fetch(url, {
            headers: {
                'Authorization': FOURSQUARE_API_KEY,
                'Accept': 'application/json'
            }
        });
        
        if (!response.ok) {
            throw new Error('Foursquare API request failed');
        }
        
        const data = await response.json();
        
        return data.results.map(place => ({
            name: place.name,
            lat: place.geocodes.main.latitude,
            lon: place.geocodes.main.longitude,
            address: place.location.formatted_address || place.location.address || '',
            source: 'foursquare',
            rating: place.rating,
            categories: place.categories.map(c => c.name)
        }));
    } catch (error) {
        console.error('Foursquare API error:', error);
        return [];
    }
}

// Public Overpass servers, tried in order. They're volunteer-run and
// rate-limit by IP (shared networks like campus Wi-Fi get blocked often),
// so one failing must not sink the search.
const OVERPASS_ENDPOINTS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
];
const OVERPASS_TIMEOUT_MS = 6000;
// A server that refused or timed out is skipped for a while, so later
// searches don't wait on it again (on some networks one just hangs).
const OVERPASS_SKIP_FAILED_MS = 10 * 60 * 1000;
const overpassFailedAt = new Map();      // endpoint -> time it last failed
// A server still busy with an earlier request past the grace period is
// treated as slow and skipped (it may hang until its timeout).
const overpassBusySince = new Map();     // endpoint -> when its current request started
// Answers per stretch of route, so a late answer still helps the next search
const OVERPASS_CACHE_MS = 15 * 60 * 1000;
const overpassCache = new Map();         // query -> { at, result }
// How long a restaurant search waits for OpenStreetMap after Mapbox is done
const OSM_GRACE_MS = 2000;
const OVERPASS_MAX_LINE_POINTS = 60;

/**
 * Fetch named food places from OpenStreetMap (Overpass API) within
 * `radius` meters of the whole route line — ONE query per route, instead of
 * a heavy query per sample point. Free, no API key.
 * Returns { restaurants, status } where status says which server answered
 * or why none did, so the failure isn't silent.
 */
async function fetchOverpassAlongRoute(routeCoordinates, radius) {
    // `around` with a long coordinate list is slow server-side, so simplify
    // the route until it's short enough (≈1 point per few hundred meters).
    let line = turf.lineString(routeCoordinates);
    for (let tolerance = 0.0001; line.geometry.coordinates.length > OVERPASS_MAX_LINE_POINTS; tolerance *= 2) {
        line = turf.simplify(turf.lineString(routeCoordinates), { tolerance, highQuality: false });
    }
    const latLonList = line.geometry.coordinates.map(([lon, lat]) => `${lat.toFixed(5)},${lon.toFixed(5)}`).join(',');

    const query = `[out:json][timeout:15];` +
        `nwr["amenity"~"^(restaurant|fast_food|cafe|bar|pub|food_court)$"]["name"](around:${radius},${latLonList});` +
        `out center tags;`;

    const cached = overpassCache.get(query);
    if (cached && Date.now() - cached.at < OVERPASS_CACHE_MS) return cached.result;

    for (const endpoint of OVERPASS_ENDPOINTS) {
        const host = new URL(endpoint).host;
        if (Date.now() - (overpassFailedAt.get(endpoint) || 0) < OVERPASS_SKIP_FAILED_MS) continue;
        if (overpassBusySince.has(endpoint) && Date.now() - overpassBusySince.get(endpoint) > OSM_GRACE_MS) continue;
        overpassBusySince.set(endpoint, Date.now());
        try {
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: `data=${encodeURIComponent(query)}`,
                signal: AbortSignal.timeout(OVERPASS_TIMEOUT_MS)
            });
            if (!response.ok) {
                console.warn(`⚠️ OpenStreetMap server ${host} returned ${response.status}, trying next`);
                overpassFailedAt.set(endpoint, Date.now());
                continue;
            }

            const data = await response.json();
            const restaurants = data.elements.map(place => {
                const placeLat = place.lat ?? place.center?.lat;
                const placeLon = place.lon ?? place.center?.lon;
                return {
                    name: place.tags.name,
                    lat: placeLat,
                    lon: placeLon,
                    address: formatOSMAddress(place.tags, placeLat, placeLon),
                    source: 'openstreetmap',
                    cuisine: place.tags.cuisine,
                    amenity: place.tags.amenity
                };
            }).filter(r => r.lat && r.lon);

            console.log(`✅ OpenStreetMap (${host}): ${restaurants.length} named places along the route`);
            const result = { restaurants, status: `ok via ${host}` };
            overpassCache.set(query, { at: Date.now(), result });
            return result;
        } catch (error) {
            console.warn(`⚠️ OpenStreetMap server ${host} failed (${error.name}), trying next`);
            overpassFailedAt.set(endpoint, Date.now());
        } finally {
            overpassBusySince.delete(endpoint);
        }
    }

    console.warn('❌ OpenStreetMap: every Overpass server refused or timed out — continuing without it');
    return { restaurants: [], status: 'unavailable' };
}

// Point-radius wrapper kept for the debug pages (test-route.html, test-global.html).
async function fetchOverpassRestaurants(lat, lon, radius = 1500) {
    const { restaurants } = await fetchOverpassAlongRoute([[lon, lat], [lon, lat]], radius);
    return restaurants;
}

function formatOSMAddress(tags, lat, lon) {
    if (!tags) return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
    
    const parts = [
        tags['addr:housenumber'],
        tags['addr:street'],
        tags['addr:city'] || tags['addr:town'],
        tags['addr:state'],
        tags['addr:postcode']
    ].filter(Boolean);
    
    if (parts.length > 0) {
        return parts.join(', ');
    }
    
    return tags.name || `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}

/**
 * Fetch restaurants from Mapbox Search Box's category endpoint.
 * Previously used a text search for the literal word "restaurant" against
 * the legacy Geocoding API — that matched place NAMES (e.g. streets
 * literally called "Restaurant Row" in Massachusetts) instead of actually
 * finding restaurants, which is why results were showing up states away.
 * The category endpoint searches by POI category instead of name text,
 * and bbox properly constrains it to the NYC service area.
 * Billed per request (not per session) — 25,000 free requests/month.
 */
async function fetchMapboxRestaurants(lat, lon, token, radius = 2000, categoryId = 'restaurant') {
    try {
        const params = new URLSearchParams({
            proximity: `${lon},${lat}`,
            bbox: NYC_SERVICE_BBOX.join(','),
            limit: 25,
            access_token: token
        });

        const url = `https://api.mapbox.com/search/searchbox/v1/category/${encodeURIComponent(categoryId)}?${params}`;

        const response = await fetchWithRetryOn429(url);

        if (!response.ok) {
            throw new Error(`Mapbox API request failed (${response.status})`);
        }

        const data = await response.json();

        return (data.features || [])
            .map(place => ({
                name: place.properties.name,
                lat: place.geometry.coordinates[1],
                lon: place.geometry.coordinates[0],
                address: place.properties.full_address || place.properties.place_formatted || '',
                // e.g. ["restaurant", "sushi_restaurant"] — used for cuisine labels/filters
                categoryIds: place.properties.poi_category_ids || [categoryId],
                source: 'mapbox'
            }))
            // The category endpoint biases by proximity/bbox but doesn't take
            // a hard radius cutoff — filter client-side so results stay
            // genuinely comparable to the Foursquare/OSM sources.
            .filter(r => calculateDistance(lat, lon, r.lat, r.lon) <= radius);
    } catch (error) {
        console.error('Mapbox API error:', error);
        return [];
    }
}

const MAPBOX_CONCURRENT_REQUESTS = 6;

/** Run async task functions with at most `limit` in flight; results keep task order. */
async function runWithConcurrency(tasks, limit) {
    const results = new Array(tasks.length);
    let next = 0;
    const worker = async () => {
        while (next < tasks.length) {
            const i = next++;
            results[i] = await tasks[i]();
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
    return results;
}

/** fetch() that waits and retries (up to twice) when rate-limited (HTTP 429). */
async function fetchWithRetryOn429(url, options, retries = 2) {
    for (let attempt = 0; ; attempt++) {
        const response = await fetch(url, options);
        if (response.status !== 429 || attempt >= retries) return response;
        const retryAfterSeconds = Number(response.headers.get('Retry-After'));
        await new Promise(resolve => setTimeout(resolve, retryAfterSeconds > 0 ? retryAfterSeconds * 1000 : 600 * (attempt + 1)));
    }
}

/**
 * Gather restaurants from every source for a stretch of route and merge them.
 *  - Mapbox: a category search per (sample point × category) — e.g. sushi
 *    and ramen for "Japanese", plain "restaurant" when any cuisine is fine.
 *  - Foursquare: radius search at each sample point (only if a key is set).
 *  - OpenStreetMap: one query along the route line, then filtered by its
 *    cuisine tags.
 * After merging, only places matching the chosen cuisines are kept (a
 * place counts if ANY source says it matches — e.g. Mapbox says
 * "restaurant" but OSM says "cuisine=thai").
 * Returns { restaurants, stats } for display and debugging.
 */
async function fetchRestaurantsAlongRoute({ searchPoints, routeCoordinates, token, pointRadius, routeRadius, categoryIds, cuisineIds = [] }) {
    // Mapbox rate-limits bursts: firing ~40 category searches at once got
    // most of them a 429, so run a few at a time.
    const mapboxTasks = searchPoints.flatMap(p => categoryIds.map(c => () => fetchMapboxRestaurants(p.lat, p.lon, token, pointRadius, c)));
    // OpenStreetMap is a bonus source and can be slow (or hang on some
    // networks), so don't hold results for it: once Mapbox is done, give it
    // OSM_GRACE_MS more. If it's later than that, carry on without it — it
    // keeps loading in the background and is cached for the next search.
    const osmPending = fetchOverpassAlongRoute(routeCoordinates, routeRadius);
    const [mapboxPerTask, foursquarePerPoint] = await Promise.all([
        runWithConcurrency(mapboxTasks, MAPBOX_CONCURRENT_REQUESTS),
        Promise.all(searchPoints.map(p => fetchFoursquareRestaurants(p.lat, p.lon, pointRadius)))
    ]);
    const osm = await Promise.race([
        osmPending,
        new Promise(resolve => setTimeout(() => resolve({ restaurants: [], status: 'late (still loading for next time)' }), OSM_GRACE_MS))
    ]);

    const mapboxResults = mapboxPerTask.flat();
    const foursquareResults = foursquarePerPoint.flat();

    // Merge order matters only for tie-breaks: richer-address sources first.
    const all = [...mapboxResults, ...foursquareResults, ...osm.restaurants];
    const merged = mergeDuplicateRestaurants(all);
    const restaurants = merged.filter(r => placeMatchesCuisines(r, cuisineIds));

    const stats = {
        mapboxCalls: mapboxTasks.length,
        mapbox: mapboxResults.length,
        foursquare: foursquareResults.length,
        openstreetmap: osm.restaurants.length,
        openstreetmapStatus: osm.status,
        beforeMerge: all.length,
        afterMerge: merged.length,
        matchingCuisine: restaurants.length,
        confirmedByMultipleSources: restaurants.filter(r => r.sources.length > 1).length
    };
    console.log('📊 Restaurant sources:', stats);

    return { restaurants, stats };
}

// Distance under which two records with similar names are the same place.
// Sources geocode the same storefront differently (entrance vs. building
// center), so this is looser than "same point".
// Different names never merge, however close — food halls and shared
// storefronts put distinct places a few meters apart.
const SAME_PLACE_MAX_METERS = 75;

const NAME_NOISE_WORDS = new Set(['the', 'restaurant', 'cafe', 'bar', 'nyc', 'new', 'york', 'and', 'of', 'inc', 'llc']);

function nameTokens(name) {
    return (name || '')
        .toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '') // "Café" → "cafe"
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, ' ')
        .split(' ')
        .filter(w => w && !NAME_NOISE_WORDS.has(w));
}

/**
 * Same restaurant? True when one name's tokens contain the other's
 * ("Joe's Pizza" ↔ "Joe's Pizza Broadway") or they overlap heavily.
 */
function namesMatch(a, b) {
    const ta = new Set(nameTokens(a));
    const tb = new Set(nameTokens(b));
    if (ta.size === 0 || tb.size === 0) return false;

    const shared = [...ta].filter(t => tb.has(t)).length;
    const smaller = Math.min(ta.size, tb.size);
    const union = new Set([...ta, ...tb]).size;
    return shared === smaller || shared / union >= 0.6;
}

function looksLikeCoordinates(address) {
    return !address || /^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(address);
}

/**
 * Merge records that describe the same place across (and within) sources.
 * Previously any two records within 50m were treated as duplicates — in
 * Manhattan that silently threw away *different* restaurants sharing a
 * block. Now a match needs similar names AND proximity, and merging keeps
 * the best of each record instead of whichever came first:
 *  - address: the first real street address (OSM often has none)
 *  - cuisine/amenity: from OSM, which is the only source that has them
 *  - sources: every source that reported the place
 */
function mergeDuplicateRestaurants(restaurants) {
    const merged = [];

    for (const r of restaurants) {
        const match = merged.find(m => {
            const d = calculateDistance(m.lat, m.lon, r.lat, r.lon);
            return d < SAME_PLACE_MAX_METERS && namesMatch(m.name, r.name);
        });

        if (!match) {
            merged.push({ ...r, sources: [r.source] });
            continue;
        }

        if (!match.sources.includes(r.source)) match.sources.push(r.source);
        if (looksLikeCoordinates(match.address) && !looksLikeCoordinates(r.address)) match.address = r.address;
        match.cuisine = match.cuisine || r.cuisine;
        match.categoryIds = [...new Set([...(match.categoryIds || []), ...(r.categoryIds || [])])];
        match.amenity = match.amenity || r.amenity;
        match.rating = match.rating ?? r.rating;
    }

    merged.forEach(m => { m.source = m.sources.join('+'); });
    return merged;
}

// Old name kept for the debug pages (test-route.html).
function removeDuplicatesByProximity(restaurants) {
    return mergeDuplicateRestaurants(restaurants);
}

/**
 * Calculate distance between two points in meters (Haversine formula)
 */
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371e3; // Earth's radius in meters
    const φ1 = lat1 * Math.PI / 180;
    const φ2 = lat2 * Math.PI / 180;
    const Δφ = (lat2 - lat1) * Math.PI / 180;
    const Δλ = (lon2 - lon1) * Math.PI / 180;

    const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
              Math.cos(φ1) * Math.cos(φ2) *
              Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c; // Distance in meters
}