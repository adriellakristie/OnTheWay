// Map management utilities
// Depends on: js/borough-utils.js (NYC_SERVICE_BBOX), turf.js

class MapManager {
    constructor(containerId, token, config) {
        mapboxgl.accessToken = token;
        
        this.map = new mapboxgl.Map({
            container: containerId,
            style: config.MAP_STYLE,
            center: config.DEFAULT_CENTER,
            zoom: config.DEFAULT_ZOOM
        });
        
        // Top-left: the results panel covers the top-right corner
        this.map.addControl(new mapboxgl.NavigationControl(), 'top-left');
        
        this.markers = [];
        
        // Add NYC highlight + lock panning to the service area as soon as the map loads
        this.map.on('load', () => {
            this.highlightServiceArea();
            this.setMaxBounds([
                [NYC_SERVICE_BBOX[0], NYC_SERVICE_BBOX[1]], // Southwest
                [NYC_SERVICE_BBOX[2], NYC_SERVICE_BBOX[3]]  // Northeast
            ]);
        });
    }
    
    /**
     * Gray out everywhere outside the actual 5-borough NYC shape (not a
     * rectangle) and outline the shape itself, using the real borough
     * polygons from NYC_BOROUGHS_GEOJSON.
     *
     * Uses turf.mask() to compute "safe world area minus the NYC shape" as
     * one real GeoJSON polygon-with-holes, rather than relying on Mapbox GL
     * to punch a hole at render time. The mask boundary is capped at ±85°
     * latitude (not ±90°) since Web Mercator can't represent the poles —
     * using literal ±90 is what caused the earlier version to render as a
     * solid block instead of a cutout.
     */
    highlightServiceArea() {
        if (this.map.getSource('outside-nyc')) return;

        const nycShape = getNycUnion();

        const worldMask = turf.bboxPolygon([-180, -85, 180, 85]);
        const overlay = turf.mask(nycShape, worldMask);

        this.map.addSource('outside-nyc', {
            type: 'geojson',
            data: overlay
        });

        this.map.addLayer({
            id: 'outside-nyc-overlay',
            type: 'fill',
            source: 'outside-nyc',
            paint: {
                'fill-color': '#582c39',
                'fill-opacity': 0.12
            }
        });

        // Outline the NYC shape itself (borough-accurate, not a rectangle)
        this.map.addSource('nyc-boundary', {
            type: 'geojson',
            data: nycShape
        });

        this.map.addLayer({
            id: 'nyc-boundary-line',
            type: 'line',
            source: 'nyc-boundary',
            layout: { 'line-join': 'round' },
            paint: {
                'line-color': '#99a631',
                'line-width': 1.5,
                'line-opacity': 0.55
            }
        });
    }
    
    /**
     * Clear markers from the map — all of them, or just one group
     * (e.g. 'food', keeping the start/end pins).
     */
    clearMarkers(group = null) {
        this.markers = this.markers.filter(({ marker, group: markerGroup }) => {
            if (group && markerGroup !== group) return true;
            marker.remove();
            return false;
        });
    }
    
    /**
     * Add a marker to the map. options.group tags it for clearMarkers(group).
     */
    addMarker(lon, lat, options = {}) {
        const { group = 'trip', popup, ...markerOptions } = options;
        const marker = new mapboxgl.Marker(markerOptions)
            .setLngLat([lon, lat]);
        
        if (popup) {
            marker.setPopup(popup);
        }
        
        marker.addTo(this.map);
        this.markers.push({ marker, group });
        
        return marker;
    }
    
    /**
     * Display a route on the map
     */
    displayRoute(route, routeId = 'route') {
        // Remove existing route (and the old route's highlight / search circles)
        this.clearRoute();
        
        // Add new route
        this.map.addSource(routeId, {
            type: 'geojson',
            data: {
                type: 'Feature',
                properties: {},
                geometry: route.geometry
            }
        });
        
        this.map.addLayer({
            id: routeId,
            type: 'line',
            source: routeId,
            layout: {
                'line-join': 'round',
                'line-cap': 'round'
            },
            paint: {
                'line-color': '#582c39',
                'line-width': 4,
                'line-opacity': 0.9
            }
        });
    }
    
    removeLayerAndSource(id) {
        if (this.map.getLayer(id)) this.map.removeLayer(id);
        if (this.map.getSource(id)) this.map.removeSource(id);
    }
    
    /**
     * Remove the route (or subway trip), its highlighted segment and the search circles.
     */
    clearRoute() {
        ['route-segment', 'route', 'search-circles', 'subway-stations', 'subway-ride', 'subway-ride-casing', 'subway-walk']
            .forEach(id => this.removeLayerAndSource(id));
        ['subway-trip'].forEach(id => this.map.getSource(id) && this.map.removeSource(id));
    }

    /**
     * Draw a subway trip: walks dashed, each ride in its line's MTA colour
     * (with a white casing so it reads over the map), and dots at the
     * stations where you board, change and get off.
     */
    displaySubwayTrip(legs) {
        this.clearRoute();
        const features = [];
        legs.forEach(leg => {
            if (leg.type === 'walk') {
                features.push({ type: 'Feature', properties: { kind: 'walk' }, geometry: leg.geometry });
            } else if (leg.type === 'ride') {
                features.push({ type: 'Feature', properties: { kind: 'ride', color: leg.color }, geometry: leg.geometry });
                [leg.board, leg.alight].forEach(station => features.push({
                    type: 'Feature',
                    properties: { kind: 'station', color: leg.color, name: station.name },
                    geometry: { type: 'Point', coordinates: [station.lon, station.lat] }
                }));
            }
        });
        this.map.addSource('subway-trip', { type: 'geojson', data: { type: 'FeatureCollection', features } });
        this.map.addLayer({
            id: 'subway-walk', type: 'line', source: 'subway-trip',
            filter: ['==', ['get', 'kind'], 'walk'],
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#582c39', 'line-width': 4, 'line-dasharray': [0.1, 1.8] }
        });
        this.map.addLayer({
            id: 'subway-ride-casing', type: 'line', source: 'subway-trip',
            filter: ['==', ['get', 'kind'], 'ride'],
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#ffffff', 'line-width': 9 }
        });
        this.map.addLayer({
            id: 'subway-ride', type: 'line', source: 'subway-trip',
            filter: ['==', ['get', 'kind'], 'ride'],
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': ['get', 'color'], 'line-width': 5 }
        });
        this.map.addLayer({
            id: 'subway-stations', type: 'circle', source: 'subway-trip',
            filter: ['==', ['get', 'kind'], 'station'],
            paint: { 'circle-radius': 6, 'circle-color': '#ffffff', 'circle-stroke-width': 3, 'circle-stroke-color': ['get', 'color'] }
        });
    }

    /**
     * Highlight some lines (e.g. the walk to your first station for
     * "Beginning") the same way as highlightRouteSegment does for a route.
     */
    highlightLines(coordinateLists) {
        this.removeLayerAndSource('route-segment');
        if (!coordinateLists.length) return;
        this.map.addSource('route-segment', {
            type: 'geojson',
            data: { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: coordinateLists } }
        });
        this.map.addLayer({
            id: 'route-segment', type: 'line', source: 'route-segment',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-color': '#99a631', 'line-width': 11, 'line-opacity': 0.75 }
        }, this.map.getLayer('subway-walk') ? 'subway-walk' : undefined);
    }
    
    /**
     * Highlight the part of the route the user wants to eat on, e.g. the
     * first third for "Beginning". The whole route isn't highlighted.
     */
    highlightRouteSegment(routeLine, routeLengthKm, [lo, hi]) {
        this.removeLayerAndSource('route-segment');
        if (lo === 0 && hi === 1) return;
        
        const segment = turf.lineSliceAlong(routeLine, lo * routeLengthKm, hi * routeLengthKm, { units: 'kilometers' });
        this.map.addSource('route-segment', { type: 'geojson', data: segment });
        this.map.addLayer({
            id: 'route-segment',
            type: 'line',
            source: 'route-segment',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
                'line-color': '#99a631',
                'line-width': 9,
                'line-opacity': 0.85
            }
        }, this.map.getLayer('route') ? 'route' : undefined); // under the route line, so it reads as a glow
    }
    
    /**
     * Fit map to show all coordinates
     */
    fitBounds(coordinates, padding = 100) {
        const bounds = coordinates.reduce((bounds, coord) => {
            return bounds.extend(coord);
        }, new mapboxgl.LngLatBounds(coordinates[0], coordinates[0]));
        
        this.map.fitBounds(bounds, { padding });
    }
    
    /**
     * Set max bounds to restrict panning
     * bounds: [[west, south], [east, north]]
     */
    setMaxBounds(bounds) {
        this.map.setMaxBounds(bounds);
    }
    
    /**
     * Fly to a specific location
     */
    flyTo(lon, lat, zoom = 15, padding = 0) {
        this.map.flyTo({
            center: [lon, lat],
            zoom: zoom,
            padding
        });
    }
    
    /**
     * Add search radius circles to show where we're looking
     */
    addSearchRadiusCircles(searchPoints, radius = 1500) {
        // Remove existing circles
        if (this.map.getLayer('search-circles')) {
            this.map.removeLayer('search-circles');
        }
        if (this.map.getSource('search-circles')) {
            this.map.removeSource('search-circles');
        }
        
        // Create circle features
        const features = searchPoints.map((point, index) => {
            return {
                type: 'Feature',
                properties: {
                    index: index + 1
                },
                geometry: {
                    type: 'Point',
                    coordinates: [point.lon, point.lat]
                }
            };
        });
        
        this.map.addSource('search-circles', {
            type: 'geojson',
            data: {
                type: 'FeatureCollection',
                features: features
            }
        });
        
        // Add circles
        this.map.addLayer({
            id: 'search-circles',
            type: 'circle',
            source: 'search-circles',
            paint: {
                'circle-radius': {
                    stops: [
                        [0, 0],
                        [20, radius / 2] // Approximate pixels at zoom 20
                    ],
                    base: 2
                },
                'circle-color': '#99a631',
                'circle-opacity': 0.08,
                'circle-stroke-width': 1.5,
                'circle-stroke-color': '#99a631',
                'circle-stroke-opacity': 0.3
            }
        });
    }
    
    /**
     * Create a custom marker element
     */
    createNumberedMarker(number, color = '#99a631') {
        const el = document.createElement('div');
        el.style.cssText = `
            background-color: ${color};
            width: 30px;
            height: 30px;
            border-radius: 50%;
            border: 3px solid white;
            box-shadow: 0 2px 4px rgba(0,0,0,0.3);
            display: flex;
            align-items: center;
            justify-content: center;
            color: white;
            font-weight: bold;
            font-size: 14px;
            cursor: pointer;
        `;
        el.textContent = number;
        return el;
    }
}