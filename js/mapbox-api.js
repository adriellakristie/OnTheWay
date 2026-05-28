// Mapbox API utilities

/**
 * Geocode an address to coordinates using Mapbox Geocoding API
 */
async function geocodeAddress(address, token) {
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(address)}.json?access_token=${token}&limit=1`;
    
    const response = await fetch(url);
    
    if (!response.ok) {
        throw new Error('Failed to geocode address');
    }
    
    const data = await response.json();
    
    if (!data.features || data.features.length === 0) {
        throw new Error(`Could not find location: ${address}`);
    }
    
    const [lon, lat] = data.features[0].center;
    return { 
        lon, 
        lat, 
        name: data.features[0].place_name 
    };
}

/**
 * Get route between two points using Mapbox Directions API
 * Tries multiple profiles: driving, cycling, walking (for areas without driving data)
 */
async function getRoute(start, end, token) {
    // Try different routing profiles in order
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
    // Try different routing profiles in order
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
 * Search for places near a location using Mapbox Geocoding API
 */
async function searchPlaces(query, lon, lat, limit, token) {
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?proximity=${lon},${lat}&limit=${limit}&access_token=${token}`;
    
    const response = await fetch(url);
    
    if (!response.ok) {
        throw new Error('Failed to search for places');
    }
    
    const data = await response.json();
    return data.features || [];
}
