// Main application logic
// Flow: 1) plan a trip (start, destination, travel mode) → 2) choose when to
// eat (beginning / middle / end / anytime) and what you're craving →
// 3) results for just that part of the trip.
// Depends on: js/trip-options.js, js/borough-utils.js,
// Turf.js (https://unpkg.com/@turf/turf@6.5.0/turf.min.js)
let mapManager;
let uiManager;
let startAutocomplete;
let endAutocomplete;

// The planned trip: { startCoords, endCoords, route, mode, routeLine, routeLengthKm }
let trip = null;
// What the user has chosen; kept across trips so they don't re-pick each time.
const selection = { mode: DEFAULT_TRAVEL_MODE, segment: DEFAULT_TRIP_SEGMENT, cuisines: [] };

// Per-source counts from the most recent search (for debugging/testing)
let lastSourceStats = null;

// Helper function to calculate distance between two points in meters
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

/**
 * Given a route line and its total length, find how far a point sits
 * off the actual road (distanceFromRouteKm) and how far along the route
 * it is, 0 = start, 1 = destination (progressAlongRoute).
 */
function calculateRoutePosition(lon, lat, routeLine, routeLengthKm) {
    const snapped = turf.nearestPointOnLine(routeLine, turf.point([lon, lat]));
    return {
        distanceFromRouteKm: snapped.properties.dist,
        progressAlongRoute: routeLengthKm > 0 ? snapped.properties.location / routeLengthKm : 0
    };
}

/**
 * Search points evenly spaced BY DISTANCE within [lo, hi] of the route, so
 * search circles overlap and leave no gaps (sampling by coordinate index
 * left long stretches unsearched). At most `maxPoints`.
 */
function sampleSearchPoints(routeLine, routeLengthKm, [lo, hi], radiusKm, maxPoints) {
    const fromKm = lo * routeLengthKm;
    const spanKm = (hi - lo) * routeLengthKm;
    const spacingKm = radiusKm * 1.5; // circles overlap a little
    const count = Math.max(2, Math.min(maxPoints, Math.ceil(spanKm / spacingKm) + 1));

    return Array.from({ length: count }, (_, i) => {
        const [lon, lat] = turf.along(routeLine, fromKm + (spanKm * i) / (count - 1), { units: 'kilometers' }).geometry.coordinates;
        return { lon, lat, index: i };
    });
}

/**
 * Pick up to `limit` options, bucketed into thirds of the chosen stretch
 * [lo, hi] of the route so results aren't all clustered at one end of it.
 */
function pickSpreadAcrossRoute(options, limit, [lo, hi] = [0, 1]) {
    const span = hi - lo || 1;
    const buckets = [[], [], []];
    options.forEach(o => {
        const local = (o.progressAlongRoute - lo) / span;
        buckets[Math.max(0, Math.min(2, Math.floor(local * 3)))].push(o);
    });

    buckets.forEach(b => b.sort((a, b) => a.detourMinutes - b.detourMinutes));

    const perBucket = Math.ceil(limit / 3);
    let picked = buckets.flatMap(b => b.slice(0, perBucket));

    if (picked.length < limit) {
        const pickedSet = new Set(picked);
        const leftover = options
            .filter(o => !pickedSet.has(o))
            .sort((a, b) => a.detourMinutes - b.detourMinutes);
        picked.push(...leftover.slice(0, limit - picked.length));
    }

    return picked
        .sort((a, b) => a.progressAlongRoute - b.progressAlongRoute)
        .slice(0, limit);
}

/**
 * Choose which on-route restaurants get a (costly) detour calculation:
 * split the route into segments and take turns picking from each, so every
 * stretch of the route is represented. Within a segment, places confirmed
 * by more than one source come first, then those closest to the road.
 */
function pickDetourCandidates(restaurants, limit, segments = 15) {
    if (restaurants.length <= limit) return restaurants;

    const bySegment = Array.from({ length: segments }, () => []);
    restaurants.forEach(r => {
        bySegment[Math.min(segments - 1, Math.floor(r.progressAlongRoute * segments))].push(r);
    });
    bySegment.forEach(seg => seg.sort((a, b) =>
        (b.sources?.length || 1) - (a.sources?.length || 1) || a.distanceFromRouteKm - b.distanceFromRouteKm
    ));

    const picked = [];
    for (let round = 0; picked.length < limit; round++) {
        const before = picked.length;
        for (const seg of bySegment) {
            if (seg[round] && picked.length < limit) picked.push(seg[round]);
        }
        if (picked.length === before) break;
    }
    return picked;
}

// Get DOM elements
const startInput = document.getElementById('start');
const endInput = document.getElementById('end');
const findBtn = document.getElementById('findBtn');
const modeToggle = document.getElementById('modeToggle');
const sidebar = document.getElementById('sidebar');
const tripOptionsPanel = document.getElementById('tripOptions');
const resultsPanel = document.getElementById('results');
const routeInfo = document.getElementById('routeInfo');
const foodList = document.getElementById('foodList');
const header = document.querySelector('.header');
const tripPill = document.getElementById('tripPill');
const sheetGrip = document.getElementById('sheetGrip');

// Initialize on page load
document.addEventListener('DOMContentLoaded', () => {
    // Initialize managers
    mapManager = new MapManager('map', CONFIG.MAPBOX_TOKEN, CONFIG);
    endIntroWhenReady();
    uiManager = new UIManager();

    // Initialize autocomplete for both inputs
    const showAutocompleteError = message => uiManager.showError(message);
    startAutocomplete = new AutocompleteManager(
        startInput,
        document.getElementById('startSuggestions'),
        CONFIG.MAPBOX_TOKEN,
        { onError: showAutocompleteError }
    );

    endAutocomplete = new AutocompleteManager(
        endInput,
        document.getElementById('endSuggestions'),
        CONFIG.MAPBOX_TOKEN,
        { onError: showAutocompleteError }
    );

    uiManager.renderModeToggle(modeToggle, selection.mode);

    // Set up event listeners
    findBtn.addEventListener('click', planTrip);

    // Allow Enter key in inputs
    [startInput, endInput].forEach(input => {
        input.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') planTrip();
        });
        // A trip planned for different addresses is no longer valid — whether
        // the address was typed or picked (suggestion / recent place)
        input.addEventListener('input', () => {
            if (trip) resetTrip();
        });
        input.addEventListener('change', () => {
            if (trip && input.value.trim() !== (input === startInput ? trip.startCoords : trip.endCoords).name.trim()) resetTrip();
        });
    });

    // Switching mode re-plans the current trip right away (times change)
    modeToggle.addEventListener('click', (e) => {
        const button = e.target.closest('[data-mode]');
        if (!button || button.dataset.mode === selection.mode) return;
        selection.mode = button.dataset.mode;
        uiManager.renderModeToggle(modeToggle, selection.mode);
        if (trip) planTrip();
    });

    // Step 2 choices (event delegation — the panel is re-rendered)
    tripOptionsPanel.addEventListener('click', (e) => {
        const segmentButton = e.target.closest('[data-segment]');
        const cuisineChip = e.target.closest('[data-cuisine]');

        if (segmentButton) {
            selection.segment = segmentButton.dataset.segment;
            highlightChosenSegment();
            renderTripOptions();
        } else if (cuisineChip) {
            toggleCuisine(cuisineChip.dataset.cuisine);
            renderTripOptions();
        } else if (e.target.closest('#findFoodBtn')) {
            findFood();
        }
    });

    document.getElementById('changeFiltersBtn').addEventListener('click', showTripOptions);
    
    // Phone: the trip pill slides the start / destination form down
    tripPill.addEventListener('click', () => setEditingTrip(!document.body.classList.contains('editing-trip')));
    // ...and tapping anywhere else (e.g. the map) puts it away again
    document.addEventListener('pointerdown', (e) => {
        if (document.body.classList.contains('editing-trip') && !header.contains(e.target)) setEditingTrip(false);
    });
    
    setUpResultsSheet();
    
    // Chip wrapping changes with width, and the font loads late — redraw the
    // connections between selected chips when either happens.
    const redrawChipConnections = () => uiManager.drawChipConnections(tripOptionsPanel.querySelector('.cuisine-chips'));
    window.addEventListener('resize', redrawChipConnections);
    document.fonts?.ready.then(redrawChipConnections);
});

/**
 * The intro used to run a fixed 5 seconds on every launch. Now it ends as
 * soon as the map has loaded — shown for at least 1s so the logo doesn't
 * just flash, and at most 2.5s so a slow connection never blocks the app —
 * and only once per session (index.html skips it after that).
 */
function endIntroWhenReady() {
    const introScreen = document.querySelector('.intro-screen');
    const reveal = () => {
        document.body.classList.remove('intro-active');
        document.body.classList.add('intro-complete');
    };
    if (!introScreen || document.documentElement.classList.contains('skip-intro')) {
        introScreen?.remove();
        reveal();
        return;
    }

    // Measured from page start (performance.now() = ms since navigation):
    // the intro is on screen from the first paint, before scripts finish.
    const MIN_MS = 1000, MAX_MS = 2500;
    let done = false;
    const finish = () => {
        if (done) return;
        done = true;
        try { sessionStorage.setItem('ontheway.introShown', '1'); } catch (e) {}
        introScreen.classList.add('intro-leaving');
        reveal();
        setTimeout(() => introScreen.remove(), 400);
    };
    const finishAfterMinimum = () => setTimeout(finish, Math.max(0, MIN_MS - performance.now()));

    if (mapManager.map.loaded()) finishAfterMinimum();
    else mapManager.map.once('load', finishAfterMinimum);
    setTimeout(finish, Math.max(0, MAX_MS - performance.now()));
}

/** "" = anything (clears the rest); picking a cuisine clears "anything". */
function toggleCuisine(cuisineId) {
    if (!cuisineId) {
        selection.cuisines = [];
    } else if (selection.cuisines.includes(cuisineId)) {
        selection.cuisines = selection.cuisines.filter(c => c !== cuisineId);
    } else {
        selection.cuisines = [...selection.cuisines, cuisineId];
    }
}

function checkCanSearch() {
    // Routes and restaurants need live data — say so plainly instead of
    // surfacing a confusing network error (the installed app can open offline).
    if (!navigator.onLine) {
        uiManager.showError("You're offline. Connect to the internet to find food on your route.");
        return false;
    }
    if (CONFIG.MAPBOX_TOKEN === 'YOUR_MAPBOX_ACCESS_TOKEN') {
        uiManager.showError('Please add your Mapbox access token in js/config.js');
        return false;
    }
    return true;
}

function showFriendlyError(error) {
    console.error('Error:', error);
    // fetch() rejects with a TypeError when there's no connection at all
    // (navigator.onLine misses captive portals, flaky signal, etc.)
    const isNetworkFailure = error instanceof TypeError && /fetch|network|load failed/i.test(error.message);
    uiManager.showError(isNetworkFailure
        ? "Couldn't reach the internet. Check your connection and try again."
        : error.message);
}

/** Step 1: geocode, route with the chosen mode, then ask when/what to eat. */
async function planTrip() {
    const startAddress = startInput.value.trim();
    const endAddress = endInput.value.trim();

    if (!startAddress || !endAddress) {
        uiManager.showError('Please enter both starting point and destination');
        return;
    }
    if (!checkCanSearch()) return;

    findBtn.disabled = true;
    uiManager.showLoading('Planning your route...');
    mapManager.clearMarkers();

    try {
        // Picked places (suggestion or recent) already have coordinates;
        // typed text is geocoded (throws if outside the 5 boroughs).
        const startCoords = await resolvePlace(startInput);
        const endCoords = await resolvePlace(endInput);
        const mode = selection.mode;
        // Subway trips are routed in the browser on MTA data, with live arrivals
        const route = TRAVEL_MODES[mode].transit
            ? await getSubwayRoute(startCoords, endCoords, CONFIG.MAPBOX_TOKEN)
            : await getRoute(startCoords, endCoords, CONFIG.MAPBOX_TOKEN, TRAVEL_MODES[mode].profile);
        // No middle-of-the-ride stops on the subway
        if (route.subway && !SUBWAY_SEGMENTS.includes(selection.segment)) selection.segment = 'anytime';

        const routeLine = turf.lineString(route.geometry.coordinates);
        trip = { startCoords, endCoords, route, mode, routeLine, routeLengthKm: turf.length(routeLine, { units: 'kilometers' }) };

        displayRouteOnMap();
        tripPill.innerHTML = uiManager.renderTripPill(trip);
        // "Your location" isn't saved — it's somewhere else next time
        [[startInput, startCoords], [endInput, endCoords]].forEach(([input, place]) => {
            if (!input.dataset.currentLocation) RecentPlaces.add(place);
        });
        // Show what each field resolved to (like Google Maps), and keep its
        // coordinates so re-planning (e.g. switching mode) skips the lookup
        // and tapping the field offers recent places.
        [[startInput, startCoords], [endInput, endCoords]].forEach(([input, place]) => {
            input.value = place.name;
            Object.assign(input.dataset, { name: place.name, lon: place.lon, lat: place.lat });
        });
        document.body.classList.add('trip-planned');
        setEditingTrip(false);
        showTripOptions();
        // Frame the route once the options panel is open, so the padding
        // matches the panel's real size.
        mapManager.fitBounds(route.geometry.coordinates, getMapPadding());
        uiManager.hideLoading();
    } catch (error) {
        if (error.walkInstead) {
            // e.g. two blocks apart: walking beats any train
            uiManager.showError(`${error.message} Switched to Walk.`);
            selection.mode = 'walking';
            uiManager.renderModeToggle(modeToggle, selection.mode);
            setTimeout(planTrip, 0);
        } else {
            showFriendlyError(error);
        }
    } finally {
        findBtn.disabled = false;
    }
}

/**
 * Coordinates for a start/destination field: the ones saved when a
 * suggestion or recent place was picked (only while the text still matches
 * it exactly), otherwise a geocode of whatever was typed.
 */
async function resolvePlace(input) {
    const { lon, lat, name } = input.dataset;
    const text = input.value.trim();
    if (lon && lat && name && text === name.trim()) {
        return { lon: Number(lon), lat: Number(lat), name };
    }
    return geocodeAddress(text, CONFIG.MAPBOX_TOKEN);
}

function resetTrip() {
    trip = null;
    document.body.classList.remove('trip-planned', 'editing-trip');
    sidebar.classList.remove('visible');
    mapManager.clearMarkers();
    mapManager.clearRoute();
}

/** Step 2: when to eat + cuisines. */
function showTripOptions() {
    if (!trip) return;
    tripOptionsPanel.hidden = false;
    resultsPanel.hidden = true;
    sidebar.classList.remove('sheet-results');
    renderTripOptions();
    mapManager.clearMarkers('food');
    highlightChosenSegment();
    sidebar.scrollTop = 0;
    sidebar.classList.add('visible');
}

function renderTripOptions() {
    tripOptionsPanel.innerHTML = uiManager.renderTripOptions(trip, selection);
    uiManager.drawChipConnections(tripOptionsPanel.querySelector('.cuisine-chips'));
}

/** Show on the map where the chosen "when to eat" applies. */
function highlightChosenSegment() {
    if (trip.route.subway) {
        mapManager.highlightLines(subwayWalksFor(selection.segment).map(leg => leg.geometry.coordinates));
    } else {
        mapManager.highlightRouteSegment(trip.routeLine, trip.routeLengthKm, TRIP_SEGMENTS[selection.segment].range);
    }
}

/** Subway: the walks where food can be — to your first station, from your last, or both. */
function subwayWalksFor(segment) {
    const legs = trip.route.subway.legs;
    const walkIn = legs[0], walkOut = legs[legs.length - 1];
    if (segment === 'beginning') return [walkIn];
    if (segment === 'end') return [walkOut];
    return [walkIn, walkOut];
}

// Recent searches: going back to the same trip + choices (e.g. via "Change")
// shows the same results instantly, with no new requests. Subway results
// expire sooner — live train times move on.
const RESULTS_CACHE_MS = 10 * 60 * 1000, SUBWAY_RESULTS_CACHE_MS = 2 * 60 * 1000, RESULTS_CACHE_SIZE = 10;
const resultsCache = new Map();

function resultsCacheKey() {
    const { startCoords: a, endCoords: b, mode } = trip;
    return [mode, a.lon.toFixed(5), a.lat.toFixed(5), b.lon.toFixed(5), b.lat.toFixed(5),
        selection.segment, [...selection.cuisines].sort().join(',')].join('|');
}

/** Step 3: search the chosen stretch of the trip and show results. */
async function findFood() {
    if (!trip || !checkCanSearch()) return;

    const key = resultsCacheKey();
    const cached = resultsCache.get(key);
    const maxAge = trip.route.subway ? SUBWAY_RESULTS_CACHE_MS : RESULTS_CACHE_MS;
    if (cached && Date.now() - cached.at < maxAge) {
        displayFoodOptions(cached.options);
        return;
    }

    const findFoodBtn = document.getElementById('findFoodBtn');
    if (findFoodBtn) findFoodBtn.disabled = true;
    uiManager.showLoading(uiManager.describeSearch(selection));

    try {
        const foodOptions = trip.route.subway ? await findFoodNearSubwayStations(selection) : await findFoodAlongRoute(selection);
        resultsCache.set(key, { at: Date.now(), options: foodOptions });
        if (resultsCache.size > RESULTS_CACHE_SIZE) resultsCache.delete(resultsCache.keys().next().value); // oldest
        displayFoodOptions(foodOptions);
        uiManager.hideLoading();
    } catch (error) {
        showFriendlyError(error);
    } finally {
        if (findFoodBtn) findFoodBtn.disabled = false;
    }
}

// On phones the results sheet covers the bottom ~half of the map, so keep
// the route (and any place flown to) in the visible top part. On desktop,
// the panel covers the right-hand side.
function isPhoneLayout() {
    return window.matchMedia('(max-width: 768px)').matches;
}

function getMapPadding() {
    if (!isPhoneLayout()) return { top: 50, bottom: 50, left: 50, right: 440 };
    // On phones the search card / trip pill floats over the top of the map
    // and the sheet over the bottom: keep the route between them.
    const mapContainer = document.querySelector('.map-container');
    const mapHeight = mapContainer.offsetHeight;
    const cardBottom = header.getBoundingClientRect().bottom - mapContainer.getBoundingClientRect().top;
    // The results sheet animates between heights, so use the height it's
    // heading to, not whatever it measures mid-animation.
    const sheetHeight = sidebar.classList.contains('sheet-results')
        ? getSheetHeights()[sheetState]
        : sidebar.classList.contains('visible') ? sidebar.offsetHeight : mapHeight * 0.48;
    const top = cardBottom + 24;
    // Padding taller than the map makes Mapbox compute a NaN center
    const bottom = Math.min(sheetHeight + 20, mapHeight - top - 80);
    return { top, left: 30, right: 30, bottom: Math.max(0, bottom) };
}

/** Phone: show / hide the start-destination form under the trip pill. */
function setEditingTrip(editing) {
    document.body.classList.toggle('editing-trip', editing && !!trip);
    tripPill.setAttribute('aria-expanded', String(editing && !!trip));
}

// ---------- Phone results sheet (Google-Maps-style) ----------

let sheetState = 'peek';

/** Sheet heights in px: min (just the header), peek (~45%), full (up to the trip pill). */
function getSheetHeights() {
    const mapHeight = document.querySelector('.map-container').offsetHeight;
    const pillBottom = header.getBoundingClientRect().bottom - document.querySelector('.map-container').getBoundingClientRect().top;
    return { min: 150, peek: Math.round(mapHeight * 0.45), full: Math.round(mapHeight - pillBottom - 12) };
}

function setSheetState(state) {
    sheetState = state;
    sidebar.style.setProperty('--sheet-height', `${getSheetHeights()[state]}px`);
}

function setUpResultsSheet() {
    const order = ['min', 'peek', 'full'];
    let drag = null;
    
    sheetGrip.addEventListener('pointerdown', (e) => {
        if (!sidebar.classList.contains('sheet-results')) return;
        drag = { startY: e.clientY, startHeight: sidebar.offsetHeight, moved: 0 };
        sidebar.classList.add('sheet-dragging');
        sheetGrip.setPointerCapture(e.pointerId);
    });
    
    sheetGrip.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const { min, full } = getSheetHeights();
        drag.moved = e.clientY - drag.startY;
        const height = Math.max(min, Math.min(full, drag.startHeight - drag.moved));
        sidebar.style.setProperty('--sheet-height', `${height}px`);
    });
    
    const endDrag = () => {
        if (!drag) return;
        sidebar.classList.remove('sheet-dragging');
        const { moved } = drag;
        drag = null;
        const current = order.indexOf(sheetState);
        if (Math.abs(moved) < 6) {
            // A tap: toggle between peek and full (or open up from min)
            setSheetState(sheetState === 'full' ? 'peek' : sheetState === 'min' ? 'peek' : 'full');
        } else if (moved < -40) {
            setSheetState(order[Math.min(order.length - 1, current + 1)]);
        } else if (moved > 40) {
            setSheetState(order[Math.max(0, current - 1)]);
        } else {
            setSheetState(sheetState); // small nudge: snap back
        }
    };
    sheetGrip.addEventListener('pointerup', endDrag);
    sheetGrip.addEventListener('pointercancel', endDrag);
    
    // Keep sizes right when the phone rotates or the browser bar resizes
    window.addEventListener('resize', () => {
        if (sidebar.classList.contains('sheet-results') && isPhoneLayout()) setSheetState(sheetState);
    });
}

// Display route on map
function displayRouteOnMap() {
    const { route, startCoords, endCoords } = trip;
    if (route.subway) mapManager.displaySubwayTrip(route.subway.legs);
    else mapManager.displayRoute(route);

    // Add start marker
    mapManager.addMarker(startCoords.lon, startCoords.lat, {
        color: '#99a631',
        popup: new mapboxgl.Popup().setHTML(`<strong>Start:</strong><br>${uiManager.escapeHtml(startCoords.name)}`)
    });

    // Add end marker
    mapManager.addMarker(endCoords.lon, endCoords.lat, {
        color: '#582c39',
        popup: new mapboxgl.Popup().setHTML(`<strong>End:</strong><br>${uiManager.escapeHtml(endCoords.name)}`)
    });

    // Note: max bounds are already locked to the 5-borough NYC_SERVICE_BBOX
    // on map load (see MapManager) — no need to reset them per-route.
}

// Find food along the chosen stretch of the trip
async function findFoodAlongRoute({ segment, cuisines }) {
    const mode = TRAVEL_MODES[trip.mode];
    const range = TRIP_SEGMENTS[segment].range;
    const categoryIds = mapboxCategoriesFor(cuisines);

    // Every (search point × category) is one Mapbox request, so with many
    // cuisines picked, use fewer, wider-spaced points to stay in budget.
    const maxPoints = Math.max(2, Math.min(12, Math.floor((CONFIG.MAX_CATEGORY_SEARCHES || 24) / categoryIds.length)));
    const searchPoints = sampleSearchPoints(trip.routeLine, trip.routeLengthKm, range, mode.searchRadiusM / 1000, maxPoints);
    const segmentLine = turf.lineSliceAlong(trip.routeLine, range[0] * trip.routeLengthKm, range[1] * trip.routeLengthKm, { units: 'kilometers' });

    console.log(`🗺️  ${mode.label}, ${segment}, cuisines: ${cuisines.join(', ') || 'any'} → ${searchPoints.length} points × ${categoryIds.length} categories`);

    // Visualize search areas on map (optional but helpful for debugging)
    if (typeof mapManager.addSearchRadiusCircles === 'function') {
        mapManager.addSearchRadiusCircles(searchPoints, mode.searchRadiusM);
    }

    // Mapbox searches each point by category; OpenStreetMap searches along the
    // segment line. Results are merged across sources (same name + nearby =
    // same place) and filtered to the chosen cuisines.
    const { restaurants, stats } = await fetchRestaurantsAlongRoute({
        searchPoints,
        routeCoordinates: segmentLine.geometry.coordinates,
        token: CONFIG.MAPBOX_TOKEN,
        pointRadius: mode.searchRadiusM,
        routeRadius: mode.routeBufferKm * 1000,
        categoryIds,
        cuisineIds: cuisines
    });
    lastSourceStats = stats;

    console.log(`📊 ${stats.beforeMerge} records → ${stats.afterMerge} unique places → ${stats.matchingCuisine} matching cuisine (${stats.confirmedByMultipleSources} confirmed by 2+ sources)`);

    // Filter to the 5 NYC boroughs using a real point-in-polygon check against
    // the actual borough shapes.
    const nycRestaurants = restaurants.filter(r => isPointInNYC(r.lat, r.lon));

    // Snap each restaurant onto the actual route line to get:
    //  - distanceFromRouteKm: how far off the path it really is
    //  - progressAlongRoute: 0 (near start) → 1 (near destination)
    const withRoutePosition = nycRestaurants.map(r => ({
        ...r,
        ...calculateRoutePosition(r.lon, r.lat, trip.routeLine, trip.routeLengthKm)
    }));

    const onRouteRestaurants = withRoutePosition.filter(r =>
        r.distanceFromRouteKm <= mode.routeBufferKm &&
        r.progressAlongRoute >= range[0] && r.progressAlongRoute <= range[1]
    );

    console.log(`🛣️  On-route (within ${mode.routeBufferKm}km, ${segment}): ${onRouteRestaurants.length} restaurants`);

    // Each detour costs a Directions request, and OpenStreetMap alone can
    // return hundreds of places along a Manhattan route — so only the best
    // candidates (spread along the route) get a detour calculated.
    const detourCandidates = pickDetourCandidates(onRouteRestaurants, CONFIG.MAX_DETOUR_CANDIDATES || 20);

    console.log(`💰 Calculating detours for ${detourCandidates.length} candidates...`);

    const foodOptions = await Promise.all(
        detourCandidates.map(async (restaurant) => ({
            name: restaurant.name,
            address: restaurant.address,
            lon: restaurant.lon,
            lat: restaurant.lat,
            detourMinutes: await calculateDetour(restaurant.lon, restaurant.lat),
            distanceFromRouteKm: restaurant.distanceFromRouteKm,
            progressAlongRoute: restaurant.progressAlongRoute,
            minutesIntoTrip: Math.round((restaurant.progressAlongRoute * trip.route.duration) / 60),
            source: restaurant.source || 'unknown',
            sources: restaurant.sources || [restaurant.source || 'unknown'],
            cuisine: restaurant.cuisine,
            amenity: restaurant.amenity,
            categoryIds: restaurant.categoryIds || [],
            cuisineLabel: cuisineLabelFor(restaurant, cuisines)
        }))
    );

    const reasonableOptions = foodOptions.filter(option => option.detourMinutes < mode.maxDetourMinutes);

    console.log(`🎯 After filtering (max ${mode.maxDetourMinutes}min detour): ${reasonableOptions.length} restaurants`);

    // Spread results across the chosen stretch instead of just taking
    // whichever cluster is closest to its start.
    const topResults = pickSpreadAcrossRoute(reasonableOptions, CONFIG.FOOD_DISPLAY_LIMIT, range);
    console.log(`📋 Showing ${topResults.length} results`);

    return topResults;
}

/**
 * Subway: food near your first and/or last station — along the walk to the
 * first station (eat before boarding) and the walk from the last one (eat
 * after getting off). No hopping off mid-route, so no extra fare.
 * Detour = extra walking, plus — before boarding — waiting for a later
 * train, using live arrivals when there are some.
 */
async function findFoodNearSubwayStations({ segment, cuisines }) {
    const mode = TRAVEL_MODES.subway;
    const walks = subwayWalksFor(segment);
    const legs = trip.route.subway.legs;
    const firstRide = legs.find(leg => leg.type === 'ride');
    const lastRide = [...legs].reverse().find(leg => leg.type === 'ride');
    const categoryIds = mapboxCategoriesFor(cuisines);
    const maxPoints = Math.max(2, Math.min(6, Math.floor((CONFIG.MAX_CATEGORY_SEARCHES || 24) / walks.length / categoryIds.length)));
    const perWalkLimit = Math.ceil((CONFIG.FOOD_DISPLAY_LIMIT || 15) / walks.length);
    const startUnix = Math.floor(Date.now() / 1000);

    const perWalk = await Promise.all(walks.map(async (walk) => {
        const isWalkIn = walk === legs[0];
        const line = turf.lineString(walk.geometry.coordinates);
        const lengthKm = turf.length(line, { units: 'kilometers' });
        const searchPoints = sampleSearchPoints(line, lengthKm, [0, 1], mode.searchRadiusM / 1000, maxPoints);
        if (typeof mapManager.addSearchRadiusCircles === 'function') mapManager.addSearchRadiusCircles(searchPoints, mode.searchRadiusM);

        const { restaurants, stats } = await fetchRestaurantsAlongRoute({
            searchPoints,
            routeCoordinates: walk.geometry.coordinates,
            token: CONFIG.MAPBOX_TOKEN,
            pointRadius: mode.searchRadiusM,
            routeRadius: mode.routeBufferKm * 1000,
            categoryIds,
            cuisineIds: cuisines
        });
        lastSourceStats = stats;

        const nearWalk = restaurants
            .filter(r => isPointInNYC(r.lat, r.lon))
            .map(r => ({ ...r, ...calculateRoutePosition(r.lon, r.lat, line, lengthKm) }))
            .filter(r => r.distanceFromRouteKm <= mode.routeBufferKm);

        const candidates = pickDetourCandidates(nearWalk, Math.ceil((CONFIG.MAX_DETOUR_CANDIDATES || 20) / walks.length));
        const options = await Promise.all(candidates.map(async (r) => {
            const withStop = await getRouteWithStop(walk.from, { lon: r.lon, lat: r.lat }, walk.to, CONFIG.MAPBOX_TOKEN, 'walking');
            if (!withStop) return null;
            const extraWalk = Math.max(0, withStop.duration - walk.seconds);
            // Reaching the station later can mean waiting for a later train
            let extraWait = 0;
            if (isWalkIn && firstRide.waitIsLive && MtaLive.cache) {
                const arriveLater = startUnix + walk.seconds + extraWalk;
                const nextWait = MtaLive.nextDeparture(MtaLive.cache, firstRide.route, firstRide.platform, arriveLater);
                if (nextWait !== null) {
                    const plannedDeparture = startUnix + walk.seconds + firstRide.waitSeconds;
                    extraWait = Math.max(0, arriveLater + nextWait - plannedDeparture - extraWalk);
                }
            }
            const secondsIntoTrip = walk.startsAt + r.progressAlongRoute * walk.seconds;
            return {
                name: r.name,
                address: r.address,
                lon: r.lon,
                lat: r.lat,
                detourMinutes: Math.round((extraWalk + extraWait) / 60),
                distanceFromRouteKm: r.distanceFromRouteKm,
                progressAlongRoute: secondsIntoTrip / trip.route.duration,
                minutesIntoTrip: Math.round(secondsIntoTrip / 60),
                stationNote: isWalkIn
                    ? `Before your ${firstRide.label} · ${walk.to.name}`
                    : `After your ${lastRide.label} · ${walk.from.name}`,
                source: r.source || 'unknown',
                sources: r.sources || [r.source || 'unknown'],
                cuisine: r.cuisine,
                amenity: r.amenity,
                categoryIds: r.categoryIds || [],
                cuisineLabel: cuisineLabelFor(r, cuisines)
            };
        }));

        return options
            .filter(o => o && o.detourMinutes < mode.maxDetourMinutes)
            .sort((a, b) => a.detourMinutes - b.detourMinutes || a.distanceFromRouteKm - b.distanceFromRouteKm)
            .slice(0, perWalkLimit);
    }));

    return perWalk.flat().sort((a, b) => a.progressAlongRoute - b.progressAlongRoute);
}

// Calculate detour cost in minutes, using the trip's travel mode
async function calculateDetour(placeLon, placeLat) {
    try {
        const routeWithStop = await getRouteWithStop(
            trip.startCoords,
            { lon: placeLon, lat: placeLat },
            trip.endCoords,
            CONFIG.MAPBOX_TOKEN,
            TRAVEL_MODES[trip.mode].profile
        );

        if (!routeWithStop) {
            console.warn(`⚠️ No route found for restaurant at (${placeLat.toFixed(4)}, ${placeLon.toFixed(4)})`);
            return 999; // Large number if route not found
        }

        const detourMinutes = (routeWithStop.duration - trip.route.duration) / 60;
        return Math.max(0, Math.round(detourMinutes));
    } catch (error) {
        console.error('Error calculating detour:', error);
        return 999;
    }
}

// Display food options in sidebar
function displayFoodOptions(options) {
    mapManager.clearMarkers('food');
    routeInfo.innerHTML = uiManager.displayResultsSummary(trip, selection, options.length);
    tripOptionsPanel.hidden = true;
    resultsPanel.hidden = false;
    sidebar.scrollTop = 0;
    sidebar.classList.add('visible');
    if (isPhoneLayout()) {
        // Results slide up as a fresh sheet, at peek height
        sidebar.classList.add('sheet-results');
        setSheetState('peek');
        sidebar.classList.remove('sheet-slide-in');
        void sidebar.offsetWidth; // restart the animation
        sidebar.classList.add('sheet-slide-in');
        if (!trip.route.subway) mapManager.fitBounds(trip.route.geometry.coordinates, getMapPadding()); // subway: zoomed to the food below
    }

    if (options.length === 0) {
        uiManager.showEmptyState(foodList, uiManager.describeNoResults(selection, TRAVEL_MODES[trip.mode]));
        return;
    }

    // Create food list HTML
    foodList.innerHTML = options.map((option, index) =>
        uiManager.createFoodItemHTML(option, index + 1)
    ).join('');

    // Add markers for food options
    options.forEach((option, index) => {
        const markerEl = mapManager.createNumberedMarker(index + 1);

        mapManager.addMarker(option.lon, option.lat, {
            element: markerEl,
            popup: new mapboxgl.Popup().setHTML(uiManager.createPopupContent(option)),
            group: 'food'
        });
    });

    // Subway: the food is clustered around one or two stations, so zoom to
    // it (and the walks) instead of the whole ride across the city.
    if (trip.route.subway) {
        const walkCoords = subwayWalksFor(selection.segment).flatMap(leg => leg.geometry.coordinates);
        mapManager.fitBounds([...walkCoords, ...options.map(o => [o.lon, o.lat])], getMapPadding());
    }

    // Add click handlers to food items
    foodList.querySelectorAll('.food-item').forEach((item, index) => {
        item.addEventListener('click', () => {
            const option = options[index];
            if (isPhoneLayout() && sheetState === 'full') setSheetState('peek');
            mapManager.flyTo(option.lon, option.lat, 15, getMapPadding());
        });
    });
}
