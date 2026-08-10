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
 * Note: /suggest results aren't filtered by isPointInNYC here, since they
 * don't carry coordinates yet — the `bbox` param below is Mapbox's own
 * server-side bias, and the real geometry check happens in retrievePlace()
 * once we actually have coordinates.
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
    return data.suggestions || [];
}

/**
 * Retrieve full details (including coordinates) for a suggestion returned
 * by suggestPlaces(). Must use the SAME sessionToken used for the /suggest
 * calls that produced this mapboxId — this is what terminates the billable
 * session. Throws if the resolved location falls outside the real 5-borough
 * NYC shape (geometry check via isPointInNYC, not Mapbox's context labels —
 * those vary in format and were rejecting valid addresses).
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
    const [lon, lat] = legacyShaped.center;

    if (!isPointInNYC(lat, lon)) {
        throw new Error('This location is outside our service area. Please choose an address in NYC (Manhattan, Brooklyn, Queens, the Bronx, or Staten Island).');
    }

    return legacyShaped;
}

/**
 * Geocode an address to coordinates in a single request (no session/typing
 * flow involved) — e.g. for a pasted address or programmatic lookup.
 * Uses /forward, which is billed per request rather than per session.
 */
async function geocodeAddress(address, token) {
    const params = new URLSearchParams({
        q: address,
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
    const features = (data.features || []).map(toLegacyFeatureShape);

    if (features.length === 0) {
        throw new Error(`Could not find location: ${address}`);
    }

    const validFeature = features.find(f => isPointInNYC(f.center[1], f.center[0]));

    if (!validFeature) {
        throw new Error(`"${address}" is outside our service area. Please enter an address in NYC (Manhattan, Brooklyn, Queens, the Bronx, or Staten Island).`);
    }

    const [lon, lat] = validFeature.center;
    return {
        lon,
        lat,
        name: validFeature.place_name
    };
}

/**
 * Get route between two points using Mapbox Directions API
 * Tries multiple profiles: driving, cycling, walking (for areas without driving data)
 */
async function getRoute(start, end, token) {
    const profiles = ['driving', 'cycling', 'walking'];

    for (const profile of profiles) {
        const url = `https://api.mapbox.com/directions/v5/mapbox/${profile}/${start.lon},${start.lat};${end.lon},${end.lat}?geometries=geojson&access_token=${token}`;

        const response = await fetch(url);

        if (!response.ok) {
            continue; // Try next profile
        }

        const data = await response.json();

        if (data.routes && data.routes.length > 0) {
            if (profile !== 'driving') {
                console.log(`ℹ️  Note: Using ${profile} route (driving not available in this area)`);
            }
            return data.routes[0];
        }
    }

    throw new Error('No route found (tried driving, cycling, and walking)');
}

/**
 * Get route with a waypoint using Mapbox Directions API
 * Tries multiple profiles: driving, cycling, walking (for areas without driving data)
 */
async function getRouteWithStop(start, waypoint, end, token) {
    const profiles = ['driving', 'cycling', 'walking'];

    for (const profile of profiles) {
        const url = `https://api.mapbox.com/directions/v5/mapbox/${profile}/${start.lon},${start.lat};${waypoint.lon},${waypoint.lat};${end.lon},${end.lat}?geometries=geojson&access_token=${token}`;

        const response = await fetch(url);

        if (!response.ok) {
            continue; // Try next profile
        }

        const data = await response.json();

        if (data.routes && data.routes.length > 0) {
            return data.routes[0];
        }
    }

    return null; // No route found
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