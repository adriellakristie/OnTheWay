// Mapbox Search Box API utilities
// Depends on: js/borough-utils.js (isPointInNYC), which itself depends on
// turf.js and js/nyc-boroughs-geojson.js being loaded first.
//
// Migrated from the legacy v5 Geocoding API to the Search Box API for
// much better POI/building-name coverage. Key differences:
//   - /suggest and /retrieve are billed per SESSION (not per request), as
//     long as every call in a session shares the same session_token.
//   - /suggest does NOT return coordinates — only /retrieve does.
//   - /forward is used for one-off, non-interactive searches (billed per request).

const SEARCH_BOX_BASE = 'https://api.mapbox.com/search/searchbox/v1';

/**
 * Generate a new session token (UUIDv4, as Mapbox recommends).
 * Call this once per NEW search session (e.g. when a user starts typing
 * into an empty field), and reuse it for every /suggest + the final
 * /retrieve call in that session.
 */
function createSessionToken() {
    return crypto.randomUUID();
}

/**
 * Adapts a Search Box API feature (coordinates at `geometry.coordinates`)
 * into the legacy shape the rest of the app expects (`.center` [lon, lat],
 * `.place_name`), so downstream code doesn't need to know which API a
 * result came from.
 */
function toLegacyFeatureShape(searchBoxFeature) {
    return {
        ...searchBoxFeature,
        center: searchBoxFeature.geometry.coordinates,
        place_name: searchBoxFeature.properties.full_address || searchBoxFeature.properties.place_formatted
    };
}

/**
 * Get autocomplete suggestions for a query (POIs, addresses, places, etc).
 * Does NOT return coordinates — call retrievePlace() with the chosen
 * suggestion's mapbox_id to get those.
 *
 * /suggest results don't carry coordinates yet, so they're filtered by
 * their city/state labels instead (isSuggestionInNYC) — users never see a
 * suggestion they can't use. retrievePlace() still does the full check once
 * coordinates exist.
 */
async function suggestPlaces(query, sessionToken, token, { proximity } = {}) {
    const params = new URLSearchParams({
        q: query,
        access_token: token,
        session_token: sessionToken,
        limit: 10,
        language: 'en',
        bbox: NYC_SERVICE_BBOX.join(',')
    });
    if (proximity) params.set('proximity', proximity);

    const response = await fetch(`${SEARCH_BOX_BASE}/suggest?${params}`);
    if (!response.ok) {
        throw new Error('Failed to fetch suggestions');
    }

    const data = await response.json();
    return (data.suggestions || []).filter(isSuggestionInNYC);
}

/**
 * Drop suggestions that are clearly outside NYC, using the labels /suggest
 * provides: a non-NY state (Hoboken, Newark), a non-NYC city (Yonkers,
 * Valley Stream — and Jersey City, which Mapbox sometimes tags as NY), or a
 * chain "brand"/"category" entry that isn't a single routable place.
 * Unlabelled suggestions are kept; retrievePlace() checks them on tap.
 */
function isSuggestionInNYC(suggestion) {
    if (['brand', 'category'].includes(suggestion.feature_type)) return false;
    const region = suggestion.context?.region?.region_code;
    if (region && region !== 'NY') return false;
    const place = suggestion.context?.place?.name;
    if (place && !NYC_PLACE_NAMES.has(place.toLowerCase())) return false;
    return true;
}

/**
 * Retrieve full details (including coordinates) for a suggestion returned
 * by suggestPlaces(). Must use the SAME sessionToken used for the /suggest
 * calls that produced this mapboxId — this is what terminates the billable
 * session. Throws if the resolved location falls outside NYC (see
 * isFeatureInNYC: the 5-borough shape, plus Mapbox's own NYC label for
 * bridges/waterfront points the land-only shape misses).
 */
async function retrievePlace(mapboxId, sessionToken, token) {
    const params = new URLSearchParams({
        access_token: token,
        session_token: sessionToken
    });

    const response = await fetch(`${SEARCH_BOX_BASE}/retrieve/${encodeURIComponent(mapboxId)}?${params}`);
    if (!response.ok) {
        throw new Error('Failed to retrieve place details');
    }

    const data = await response.json();
    const feature = data.features?.[0];

    if (!feature) {
        throw new Error('No details found for this place');
    }

    const legacyShaped = toLegacyFeatureShape(feature);

    if (!isFeatureInNYC(legacyShaped)) {
        throw new Error('This location is outside our service area. Please choose an address in NYC (Manhattan, Brooklyn, Queens, the Bronx, or Staten Island).');
    }

    return legacyShaped;
}

async function forwardGeocode(query, token) {
    const params = new URLSearchParams({
        q: query,
        access_token: token,
        limit: 5,
        language: 'en',
        bbox: NYC_SERVICE_BBOX.join(',')
    });

    const response = await fetch(`${SEARCH_BOX_BASE}/forward?${params}`);
    if (!response.ok) {
        throw new Error('Failed to geocode address');
    }

    const data = await response.json();
    return (data.features || []).map(toLegacyFeatureShape);
}

/**
 * Drop trailing ", Queens" / ", Brooklyn, NY" / ", New York" style suffixes.
 */
function stripLocalitySuffix(address) {
    const suffix = /(,\s*(manhattan|brooklyn|queens|(the\s+)?bronx|staten island|new york( city)?|nyc|ny)(\s+\d{5})?)+\s*$/i;
    return address.replace(suffix, '').trim();
}

/**
 * Geocode an address to coordinates in a single request (no session/typing
 * flow involved) — e.g. for a pasted address or programmatic lookup.
 * Uses /forward, which is billed per request rather than per session.
 */
async function geocodeAddress(address, token) {
    let features = await forwardGeocode(address, token);

    // /forward often returns nothing when a borough/city suffix is appended
    // (e.g. "Astoria Park, Queens"), so retry without it.
    if (features.length === 0) {
        const stripped = stripLocalitySuffix(address);
        if (stripped !== address) {
            features = await forwardGeocode(stripped, token);
        }
    }

    if (features.length === 0) {
        throw new Error(`Could not find location: ${address}`);
    }

    // Prefer the best match. Only fall back to a lower-ranked NYC result when
    // it has the exact name typed (e.g. "Broadway", where a Long Island
    // Broadway ranks first) — otherwise a loose match silently swaps places:
    // "Newark Airport" became a W 44th St shop named "Newark Airport Express".
    // Mapbox also sometimes ranks an unrelated place first ("MetLife Stadium"
    // → Barclays Center, "Dumbo, Brooklyn" → Brooklyn Flea), so when the top
    // result is in NYC, take the NYC result matching the most query words.
    const typedName = normalizeName(stripLocalitySuffix(address));
    const nycFeatures = features.filter(isFeatureInNYC);
    const chosen = isFeatureInNYC(features[0])
        ? pickBestWordMatch(typedName, nycFeatures)
        : nycFeatures.find(f => normalizeName(f.properties.name) === typedName);

    if (!chosen) {
        // The best match being in NYC means the place just wasn't recognised —
        // saying "outside our service area" there was misleading.
        if (isFeatureInNYC(features[0])) {
            throw new Error(`Couldn't find "${address}" in NYC. Try its street address, or pick it from the suggestions as you type.`);
        }
        throw new Error(`"${address}" is outside our service area. Please enter an address in NYC (Manhattan, Brooklyn, Queens, the Bronx, or Staten Island).`);
    }

    const [lon, lat] = chosen.center;
    return {
        lon,
        lat,
        name: labelForPlace(chosen)
    };
}

/**
 * Display name for a place: a landmark's own name in front of its address
 * ("Union Square, New York, New York 10003") — place_name alone is just the
 * address, so the name was lost from the trip pill and recent places.
 */
function labelForPlace(feature) {
    const name = feature.properties?.name;
    return name && !feature.place_name.startsWith(name) ? `${name}, ${feature.place_name}` : feature.place_name;
}

function normalizeName(name) {
    return (name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const GENERIC_PLACE_WORDS = new Set([
    'the', 'and', 'new', 'york', 'street', 'ave', 'avenue', 'stadium', 'park', 'center', 'centre',
    'station', 'airport', 'bridge', 'museum', 'university', 'mall', 'terminal', 'square', 'plaza',
    'building', 'bldg', 'hotel',
    'store', 'shop' // "Strand Book Store" matched an unrelated "Tamashii Nations Store"
]);

const distinctiveWords = text => normalizeName(text).split(' ')
    .filter(w => w.length >= 3 && !GENERIC_PLACE_WORDS.has(w));

/**
 * How many distinctive query words appear in the candidate text, either as
 * a word (4-letter prefix, so "Barclay Centre" ↔ "Barclays Center" and
 * "Met" ↔ "Metropolitan") or as an acronym ("MoMA" ↔ "Museum of Modern Art").
 */
function countSharedWords(queryWords, candidate) {
    const candidateWords = distinctiveWords(candidate);
    const initials = normalizeName(candidate).split(' ').map(w => w[0]).join('');
    return queryWords.filter(q =>
        candidateWords.some(w => w.startsWith(q.slice(0, 4))) || initials.includes(q)
    ).length;
}

/**
 * Keep the top result if it matches every distinctive query word; otherwise
 * take the result matching the most, preferring shorter names on ties
 * ("Manhattan Lower East Side" over "SERVPRO of Lower East Side Manhattan").
 * Returns undefined if nothing matches any word.
 */
function pickBestWordMatch(typedName, candidates) {
    const queryWords = distinctiveWords(typedName);
    if (queryWords.length === 0) return candidates[0]; // nothing distinctive to compare (e.g. "1 W St")

    const scored = candidates.map(f => ({
        f,
        matches: countSharedWords(queryWords, `${f.properties.name} ${f.place_name}`),
        nameLength: normalizeName(f.properties.name).split(' ').length
    }));
    if (scored[0].matches === queryWords.length) return scored[0].f;

    const best = scored
        .filter(s => s.matches > 0)
        .sort((a, b) => b.matches - a.matches || a.nameLength - b.nameLength)[0];
    return best?.f;
}

// Mapbox labels NYC inconsistently: /forward says "New York City", but
// /retrieve (autocomplete picks) says "New York" for Manhattan addresses.
const NYC_PLACE_NAMES = new Set(['new york city', 'new york', 'manhattan', 'brooklyn', 'queens', 'bronx', 'the bronx', 'staten island']);

/**
 * Prefer Mapbox's own city label when it has one. The borough polygons are
 * land-only, so bridges/waterfront points ("Brooklyn Bridge") can fall
 * outside them, while points on the water near Ellis Island can fall inside
 * even when Mapbox says Jersey City.
 */
function isFeatureInNYC(feature) {
    const place = feature.properties?.context?.place?.name;
    if (place) return NYC_PLACE_NAMES.has(place.toLowerCase());
    const [lon, lat] = feature.center;
    return isPointInNYC(lat, lon);
}

/**
 * Route between points with Mapbox Directions, using the travel mode the
 * user picked ('driving' | 'walking' | 'cycling'). No silent fallback to
 * another mode — a walking route quietly becoming a driving one would make
 * every time and detour wrong. Returns the route, or null if none exists.
 */
async function fetchDirections(points, profile, token) {
    const coords = points.map(p => `${p.lon},${p.lat}`).join(';');
    const url = `https://api.mapbox.com/directions/v5/mapbox/${profile}/${coords}?geometries=geojson&access_token=${token}`;

    const response = await fetch(url);
    if (!response.ok) return null;

    const data = await response.json();
    return data.routes?.[0] || null;
}

async function getRoute(start, end, token, profile = 'driving') {
    const route = await fetchDirections([start, end], profile, token);
    if (!route) {
        throw new Error(`No ${profile === 'driving' ? 'driving' : profile === 'walking' ? 'walking' : 'biking'} route found between these places.`);
    }
    return route;
}

async function getRouteWithStop(start, waypoint, end, token, profile = 'driving') {
    return fetchDirections([start, waypoint, end], profile, token);
}

/**
 * Search for places near a location (e.g. "restaurants along the route").
 * One-off, non-interactive search — uses /forward, billed per request.
 */
async function searchPlaces(query, lon, lat, limit, token) {
    const params = new URLSearchParams({
        q: query,
        proximity: `${lon},${lat}`,
        limit,
        access_token: token,
        language: 'en',
        bbox: NYC_SERVICE_BBOX.join(',')
    });

    const response = await fetch(`${SEARCH_BOX_BASE}/forward?${params}`);
    if (!response.ok) {
        throw new Error('Failed to search for places');
    }

    const data = await response.json();
    return (data.features || [])
        .map(toLegacyFeatureShape)
        .filter(f => isPointInNYC(f.center[1], f.center[0]));
}