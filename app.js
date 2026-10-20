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

// Initialize on page load
document.addEventListener('DOMContentLoaded', () => {
    // Handle intro animation
    setTimeout(() => {
        document.body.classList.remove('intro-active');
        document.body.classList.add('intro-complete');

        // Remove intro screen after fade out
        setTimeout(() => {
            const introScreen = document.querySelector('.intro-screen');
            if (introScreen) {
                introScreen.remove();
            }
        }, 500);
    }, 5000); // 5 seconds total (2s arrow + 2s logo + 1s extra)

    // Initialize managers
    mapManager = new MapManager('map', CONFIG.MAPBOX_TOKEN, CONFIG);
    uiManager = new UIManager();

    // Initialize autocomplete for both inputs
    startAutocomplete = new AutocompleteManager(
        startInput,
        document.getElementById('startSuggestions'),
        CONFIG.MAPBOX_TOKEN
    );

    endAutocomplete = new AutocompleteManager(
        endInput,
        document.getElementById('endSuggestions'),
        CONFIG.MAPBOX_TOKEN
    );

    uiManager.renderModeToggle(modeToggle, selection.mode);

    // Set up event listeners
    findBtn.addEventListener('click', planTrip);

    // Allow Enter key in inputs
    [startInput, endInput].forEach(input => {
        input.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') planTrip();
        });
        // A trip planned for different addresses is no longer valid
        input.addEventListener('input', () => {
            if (trip) resetTrip();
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
            mapManager.highlightRouteSegment(trip.routeLine, trip.routeLengthKm, TRIP_SEGMENTS[selection.segment].range);
            renderTripOptions();
        } else if (cuisineChip) {
            toggleCuisine(cuisineChip.dataset.cuisine);
            renderTripOptions();
        } else if (e.target.closest('#findFoodBtn')) {
            findFood();
        }
    });

    document.getElementById('changeFiltersBtn').addEventListener('click', showTripOptions);
    
    // Chip wrapping changes with width, and the font loads late — redraw the
    // connections between selected chips when either happens.
    const redrawChipConnections = () => uiManager.drawChipConnections(tripOptionsPanel.querySelector('.cuisine-chips'));
    window.addEventListener('resize', redrawChipConnections);
    document.fonts?.ready.then(redrawChipConnections);
});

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
        // Geocode addresses (throws if outside the 5 boroughs)
        const startCoords = await geocodeAddress(startAddress, CONFIG.MAPBOX_TOKEN);
        const endCoords = await geocodeAddress(endAddress, CONFIG.MAPBOX_TOKEN);
        const mode = selection.mode;
        const route = await getRoute(startCoords, endCoords, CONFIG.MAPBOX_TOKEN, TRAVEL_MODES[mode].profile);

        const routeLine = turf.lineString(route.geometry.coordinates);
        trip = { startCoords, endCoords, route, mode, routeLine, routeLengthKm: turf.length(routeLine, { units: 'kilometers' }) };

        displayRouteOnMap();
        showTripOptions();
        // Frame the route once the options panel is open, so the padding
        // matches the panel's real size.
        mapManager.fitBounds(route.geometry.coordinates, getMapPadding());
        uiManager.hideLoading();
    } catch (error) {
        showFriendlyError(error);
    } finally {
        findBtn.disabled = false;
    }
}

function resetTrip() {
    trip = null;
    sidebar.classList.remove('visible');
    mapManager.clearMarkers();
    mapManager.clearRoute();
}

/** Step 2: when to eat + cuisines. */
function showTripOptions() {
    if (!trip) return;
    tripOptionsPanel.hidden = false;
    resultsPanel.hidden = true;
    renderTripOptions();
    mapManager.clearMarkers('food');
    mapManager.highlightRouteSegment(trip.routeLine, trip.routeLengthKm, TRIP_SEGMENTS[selection.segment].range);
    sidebar.scrollTop = 0;
    sidebar.classList.add('visible');
}

function renderTripOptions() {
    tripOptionsPanel.innerHTML = uiManager.renderTripOptions(trip, selection);
    uiManager.drawChipConnections(tripOptionsPanel.querySelector('.cuisine-chips'));
}

/** Step 3: search the chosen stretch of the trip and show results. */
async function findFood() {
    if (!trip || !checkCanSearch()) return;

    const findFoodBtn = document.getElementById('findFoodBtn');
    if (findFoodBtn) findFoodBtn.disabled = true;
    uiManager.showLoading(uiManager.describeSearch(selection));

    try {
        const foodOptions = await findFoodAlongRoute(selection);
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
    // Use the sheet's real height when it's open (it's taller while choosing
    // options); otherwise its usual max height, 48% of the map (styles.css).
    const sheetHeight = sidebar.classList.contains('visible')
        ? sidebar.offsetHeight
        : document.querySelector('.map-container').offsetHeight * 0.48;
    return { top: 40, left: 30, right: 30, bottom: sheetHeight + 20 };
}

// Display route on map
function displayRouteOnMap() {
    const { route, startCoords, endCoords } = trip;
    mapManager.displayRoute(route);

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
    const maxPoints = Math.max(2, Math.min(12, Math.floor((CONFIG.MAX_CATEGORY_SEARCHES || 40) / categoryIds.length)));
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
    const detourCandidates = pickDetourCandidates(onRouteRestaurants, CONFIG.MAX_DETOUR_CANDIDATES || 45);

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

    // Add click handlers to food items
    foodList.querySelectorAll('.food-item').forEach((item, index) => {
        item.addEventListener('click', () => {
            const option = options[index];
            mapManager.flyTo(option.lon, option.lat, 15, getMapPadding());
        });
    });
}
