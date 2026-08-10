// Shared NYC (5 boroughs) service-area utilities.
// Load order: mapbox-gl.js, turf.js, js/nyc-boroughs-geojson.js, then this
// file — before config.js, mapbox-api.js, autocomplete.js, map-manager.js,
// and main.js. All of those reference something defined here.

const BOROUGH_NAMES = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island'];

// County names as they appear in Mapbox's `context` array
const BOROUGH_COUNTY_NAMES = [
    'New York County',    // Manhattan
    'Kings County',        // Brooklyn
    'Queens County',       // Queens
    'Bronx County',        // Bronx
    'Richmond County'      // Staten Island
];

/**
 * Rough bounding box covering all 5 NYC boroughs: [west, south, east, north]
 * Only used as a *bias* for Mapbox's geocoding `bbox` param — a loose
 * rectangle is fine there since it just narrows candidate results. The real
 * filtering happens via isInServiceArea() and isPointInNYC() below.
 */
const NYC_SERVICE_BBOX = [-74.26, 40.48, -73.68, 40.92];

/**
 * Check if a Mapbox geocoding feature falls within one of the 5 boroughs,
 * using Mapbox's own place-name context (fast, no geometry math).
 */
function isInServiceArea(feature) {
    if (!feature) return false;

    if (BOROUGH_NAMES.includes(feature.text)) return true;

    const context = feature.context || [];
    return context.some(c =>
        BOROUGH_NAMES.includes(c.text) || BOROUGH_COUNTY_NAMES.includes(c.text)
    );
}

// Lazily-built single shape unioning all 5 borough polygons together.
// Built once and cached, since turf.union across 5 detailed polygons isn't free.
let _nycUnionCache = null;
function getNycUnion() {
    if (_nycUnionCache) return _nycUnionCache;

    let union = NYC_BOROUGHS_GEOJSON.features[0];
    for (let i = 1; i < NYC_BOROUGHS_GEOJSON.features.length; i++) {
        union = turf.union(union, NYC_BOROUGHS_GEOJSON.features[i]);
    }
    _nycUnionCache = union;
    return union;
}

/**
 * True point-in-polygon check against the actual 5-borough shape (not a
 * bounding rectangle) — used to filter restaurant results that don't come
 * back with Mapbox `context` (e.g. OpenStreetMap/Foursquare results).
 */
function isPointInNYC(lat, lon) {
    return turf.booleanPointInPolygon(turf.point([lon, lat]), getNycUnion());
}