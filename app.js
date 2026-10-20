// Main application logic
// Depends on: js/borough-utils.js, Turf.js (https://unpkg.com/@turf/turf@6.5.0/turf.min.js)
let mapManager;
let uiManager;
let startAutocomplete;
let endAutocomplete;
let startCoords = null;
let endCoords = null;
let routeData = null;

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
 * Pick up to `limit` options, bucketed into near-start / middle / near-destination
 * thirds of the route so results aren't all clustered near one end.
 */
function pickSpreadAcrossRoute(options, limit) {
    const buckets = [[], [], []];
    options.forEach(o => {
        const bucketIndex = Math.min(2, Math.floor(o.progressAlongRoute * 3));
        buckets[bucketIndex].push(o);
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

// Per-source counts from the most recent search (for debugging/testing)
let lastSourceStats = null;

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
const sidebar = document.getElementById('sidebar');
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
    
    // Set up event listeners
    findBtn.addEventListener('click', handleFindFood);
    
    // Allow Enter key in inputs
    startInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') handleFindFood();
    });
    
    endInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') handleFindFood();
    });
});

// Main handler for finding food
async function handleFindFood() {
    const startAddress = startInput.value.trim();
    const endAddress = endInput.value.trim();
    
    // Validate inputs
    if (!startAddress || !endAddress) {
        uiManager.showError('Please enter both starting point and destination');
        return;
    }
    
    // Routes and restaurants need live data — say so plainly instead of
    // surfacing a confusing network error (the installed app can open offline).
    if (!navigator.onLine) {
        uiManager.showError("You're offline. Connect to the internet to find food on your route.");
        return;
    }
    
    // Check for API token
    if (CONFIG.MAPBOX_TOKEN === 'YOUR_MAPBOX_ACCESS_TOKEN') {
        uiManager.showError('Please add your Mapbox access token in js/config.js');
        return;
    }
    
    // Disable button and clear previous results
    findBtn.disabled = true;
    uiManager.showLoading('Calculating route...');
    sidebar.classList.remove('visible');
    mapManager.clearMarkers();
    
    try {
        // Step 1: Geocode addresses (throws if outside the 5 boroughs)
        startCoords = await geocodeAddress(startAddress, CONFIG.MAPBOX_TOKEN);
        endCoords = await geocodeAddress(endAddress, CONFIG.MAPBOX_TOKEN);
        
        // Step 2: Get route
        routeData = await getRoute(startCoords, endCoords, CONFIG.MAPBOX_TOKEN);
        
        // Step 3: Display route on map
        displayRouteOnMap();
        
        // Step 4: Find food along route
        uiManager.showLoading('Finding food options...');
        const foodOptions = await findFoodAlongRoute();
        
        // Step 5: Display results
        displayFoodOptions(foodOptions);
        
        uiManager.hideLoading();
        
    } catch (error) {
        console.error('Error:', error);
        // fetch() rejects with a TypeError when there's no connection at all
        // (navigator.onLine above misses captive portals, flaky signal, etc.)
        const isNetworkFailure = error instanceof TypeError && /fetch|network|load failed/i.test(error.message);
        uiManager.showError(isNetworkFailure
            ? "Couldn't reach the internet. Check your connection and try again."
            : error.message);
    } finally {
        findBtn.disabled = false;
    }
}

// On phones the results sheet covers the bottom ~half of the map, so keep
// the route (and any place flown to) in the visible top part.
function isPhoneLayout() {
    return window.matchMedia('(max-width: 768px)').matches;
}

function getMapPadding() {
    if (!isPhoneLayout()) return 50;
    // The sheet's max height (48% of the map, see styles.css). Measured from
    // the map rather than the sheet, which may not be filled in yet.
    const sheetHeight = document.querySelector('.map-container').offsetHeight * 0.48;
    return { top: 40, left: 30, right: 30, bottom: sheetHeight + 20 };
}

// Display route on map
function displayRouteOnMap() {
    // Draw route
    mapManager.displayRoute(routeData);
    
    // Add start marker
    mapManager.addMarker(startCoords.lon, startCoords.lat, {
        color: '#99a631',
        popup: new mapboxgl.Popup().setHTML(`<strong>Start:</strong><br>${startCoords.name}`)
    });
    
    // Add end marker
    mapManager.addMarker(endCoords.lon, endCoords.lat, {
        color: '#582c39',
        popup: new mapboxgl.Popup().setHTML(`<strong>End:</strong><br>${endCoords.name}`)
    });
    
    // Fit map to route with padding
    const coordinates = routeData.geometry.coordinates;
    mapManager.fitBounds(coordinates, getMapPadding());
    
    // Note: max bounds are already locked to the 5-borough NYC_SERVICE_BBOX
    // on map load (see MapManager) — no need to reset them per-route.
}

// Find food along route
async function findFoodAlongRoute() {
    // Get multiple points along the route (not just midpoint)
    const coordinates = routeData.geometry.coordinates;
    const searchPoints = [];
    
    // Sample points along the route (every 25% of the way)
    const segments = 4; // Start, 25%, 50%, 75%, end
    for (let i = 0; i <= segments; i++) {
        const index = Math.floor((coordinates.length - 1) * (i / segments));
        const [lon, lat] = coordinates[index];
        searchPoints.push({ lon, lat, index: i });
    }
    
    console.log(`🗺️  Searching for restaurants at ${searchPoints.length} points along the route...`);
    searchPoints.forEach((p, i) => {
        console.log(`   Point ${i + 1}: (${p.lat.toFixed(6)}, ${p.lon.toFixed(6)})`);
    });
    
    // Visualize search areas on map (optional but helpful for debugging)
    if (typeof mapManager.addSearchRadiusCircles === 'function') {
        mapManager.addSearchRadiusCircles(searchPoints, CONFIG.SEARCH_RADIUS);
    }
    
    let allRestaurants = [];
    
    // Use multiple sources if enabled
    if (CONFIG.USE_MULTIPLE_SOURCES) {
        // Mapbox/Foursquare search around each sample point; OpenStreetMap
        // searches along the whole route line. Results are merged across
        // sources (same name + nearby = same place).
        const { restaurants, stats } = await fetchRestaurantsAlongRoute(
            searchPoints,
            coordinates,
            CONFIG.MAPBOX_TOKEN,
            CONFIG.SEARCH_RADIUS || 1000,
            (CONFIG.MAX_DISTANCE_FROM_ROUTE_KM || 0.5) * 1000
        );
        allRestaurants = restaurants;
        lastSourceStats = stats;

        console.log(`📊 ${stats.beforeMerge} records → ${stats.afterMerge} unique places (${stats.confirmedByMultipleSources} confirmed by 2+ sources)`);

    } else {
        // Fallback to Mapbox only at midpoint
        const midIndex = Math.floor(coordinates.length / 2);
        const [lon, lat] = coordinates[midIndex];
        
        const places = await searchPlaces(
            'restaurant',
            lon,
            lat,
            50, // Get more results
            CONFIG.MAPBOX_TOKEN
        );
        
        allRestaurants = places.map(place => ({
            name: place.text || place.place_name,
            address: place.place_name,
            lon: place.center[0],
            lat: place.center[1],
            source: 'mapbox'
        }));
    }
    
    // Filter to the 5 NYC boroughs using a real point-in-polygon check against
    // the actual borough shapes (restaurant results don't carry Mapbox
    // `context`, so isInServiceArea doesn't apply — this is the geometry-accurate
    // equivalent).
    const nycRestaurants = allRestaurants.filter(r => isPointInNYC(r.lat, r.lon));
    
    console.log(`📍 Filtered to NYC (5 boroughs): ${nycRestaurants.length} restaurants`);
    
    // Snap each restaurant onto the actual route line to get:
    //  - distanceFromRouteKm: how far off the road it really is
    //  - progressAlongRoute: 0 (near start) → 1 (near destination)
    console.log(`\n🧭 Matching restaurants against the actual route path...`);
    const routeLine = turf.lineString(coordinates);
    const routeLengthKm = turf.length(routeLine, { units: 'kilometers' });
    
    const withRoutePosition = nycRestaurants.map(r => ({
        ...r,
        ...calculateRoutePosition(r.lon, r.lat, routeLine, routeLengthKm)
    }));
    
    const maxDistanceKm = CONFIG.MAX_DISTANCE_FROM_ROUTE_KM || 0.5;
    const onRouteRestaurants = withRoutePosition.filter(r => r.distanceFromRouteKm <= maxDistanceKm);
    
    console.log(`🛣️  On-route (within ${maxDistanceKm}km of the path): ${onRouteRestaurants.length} restaurants`);

    // Each detour costs a Directions request, and OpenStreetMap alone can
    // return hundreds of places along a Manhattan route — so only the best
    // candidates (spread along the route) get a detour calculated.
    const detourCandidates = pickDetourCandidates(onRouteRestaurants, CONFIG.MAX_DETOUR_CANDIDATES || 45);

    console.log(`\n💰 Calculating detours for ${detourCandidates.length} candidates...`);

    // Calculate detour cost for each candidate
    const foodOptions = await Promise.all(
        detourCandidates.map(async (restaurant) => {
            const detourMinutes = await calculateDetour(restaurant.lon, restaurant.lat);
            
            return {
                name: restaurant.name,
                address: restaurant.address,
                lon: restaurant.lon,
                lat: restaurant.lat,
                detourMinutes,
                distanceFromRouteKm: restaurant.distanceFromRouteKm,
                progressAlongRoute: restaurant.progressAlongRoute,
                source: restaurant.source || 'unknown',
                sources: restaurant.sources || [restaurant.source || 'unknown'],
                cuisine: restaurant.cuisine
            };
        })
    );
    
    console.log(`✅ Calculated detours for ${foodOptions.length} restaurants`);
    
    // Filter out restaurants with huge detours (more than 10 minutes adds significant time)
    const reasonableOptions = foodOptions.filter(option => option.detourMinutes < 10);
    
    console.log(`🎯 After filtering (max 10min detour): ${reasonableOptions.length} restaurants`);
    
    // Spread results across the route (near start / middle / near destination)
    // instead of just taking whichever cluster is closest to the start.
    const topResults = pickSpreadAcrossRoute(reasonableOptions, CONFIG.FOOD_DISPLAY_LIMIT);
    console.log(`📋 Showing top ${topResults.length} results, spread across the route\n`);
    
    // Log the final results for debugging
    if (topResults.length > 0) {
        console.log(`🏆 Top Results:`);
        topResults.forEach((r, idx) => {
            console.log(`   ${idx + 1}. ${r.name} (+${r.detourMinutes.toFixed(1)} min, ${(r.progressAlongRoute * 100).toFixed(0)}% along route)`);
            console.log(`      📍 ${r.address || `${r.lat.toFixed(4)}, ${r.lon.toFixed(4)}`}`);
        });
    }
    
    return topResults;
}

// Calculate detour cost in minutes
async function calculateDetour(placeLon, placeLat) {
    try {
        const routeWithStop = await getRouteWithStop(
            startCoords,
            { lon: placeLon, lat: placeLat },
            endCoords,
            CONFIG.MAPBOX_TOKEN
        );
        
        if (!routeWithStop) {
            console.warn(`⚠️ No route found for restaurant at (${placeLat.toFixed(4)}, ${placeLon.toFixed(4)})`);
            return 999; // Large number if route not found
        }
        
        const detourDuration = routeWithStop.duration;
        const originalDuration = routeData.duration;
        
        // Calculate detour in minutes (using precise decimals before rounding)
        const detourMinutes = (detourDuration - originalDuration) / 60;
        
        // Log suspicious results (negative or very small detours for off-route places)
        if (detourMinutes < 0.5) {
            console.log(`🤔 Very small detour: ${detourMinutes.toFixed(2)} min for (${placeLat.toFixed(4)}, ${placeLon.toFixed(4)})`);
        }
        
        // Return difference in minutes (round to 1 decimal place for accuracy)
        return Math.max(0, Math.round(detourMinutes));
    } catch (error) {
        console.error('Error calculating detour:', error);
        return 999;
    }
}

// Display food options in sidebar
function displayFoodOptions(options) {
    if (options.length === 0) {
        uiManager.showEmptyState(foodList, 'No food options found along this route');
        return;
    }
    
    // Update route info
    routeInfo.innerHTML = uiManager.displayRouteInfo(routeData);
    
    // Create food list HTML
    foodList.innerHTML = options.map((option, index) => 
        uiManager.createFoodItemHTML(option, index + 1)
    ).join('');
    
    // Add markers for food options
    options.forEach((option, index) => {
        const markerEl = mapManager.createNumberedMarker(index + 1);
        
        mapManager.addMarker(option.lon, option.lat, {
            element: markerEl,
            popup: new mapboxgl.Popup().setHTML(uiManager.createPopupContent(option))
        });
    });
    
    // Add click handlers to food items
    document.querySelectorAll('.food-item').forEach((item, index) => {
        item.addEventListener('click', () => {
            const option = options[index];
            mapManager.flyTo(option.lon, option.lat, 15, getMapPadding());
        });
    });
    
    // Show sidebar
    sidebar.classList.add('visible');
}