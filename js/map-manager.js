// Map management utilities

class MapManager {
    constructor(containerId, token, config) {
        mapboxgl.accessToken = token;
        
        this.map = new mapboxgl.Map({
            container: containerId,
            style: config.MAP_STYLE,
            center: config.DEFAULT_CENTER,
            zoom: config.DEFAULT_ZOOM
        });
        
        this.map.addControl(new mapboxgl.NavigationControl());
        
        this.markers = [];
    }
    
    /**
     * Clear all markers from the map
     */
    clearMarkers() {
        this.markers.forEach(marker => marker.remove());
        this.markers = [];
    }
    
    /**
     * Add a marker to the map
     */
    addMarker(lon, lat, options = {}) {
        const marker = new mapboxgl.Marker(options)
            .setLngLat([lon, lat]);
        
        if (options.popup) {
            marker.setPopup(options.popup);
        }
        
        marker.addTo(this.map);
        this.markers.push(marker);
        
        return marker;
    }
    
    /**
     * Display a route on the map
     */
    displayRoute(route, routeId = 'route') {
        // Remove existing route
        if (this.map.getLayer(routeId)) {
            this.map.removeLayer(routeId);
        }
        if (this.map.getSource(routeId)) {
            this.map.removeSource(routeId);
        }
        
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
                'line-color': '#007AFF',
                'line-width': 5,
                'line-opacity': 0.8
            }
        });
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
     * Fly to a specific location
     */
    flyTo(lon, lat, zoom = 15) {
        this.map.flyTo({
            center: [lon, lat],
            zoom: zoom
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
                'circle-color': '#2f6bb5',
                'circle-opacity': 0.1,
                'circle-stroke-width': 2,
                'circle-stroke-color': '#2f6bb5',
                'circle-stroke-opacity': 0.3
            }
        });
    }
    
    /**
     * Create a custom marker element
     */
    createNumberedMarker(number, color = '#ff6b6b') {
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
