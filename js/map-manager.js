// Map management utilities
// Depends on: js/borough-utils.js (NYC_SERVICE_BBOX)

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
                'line-color': '#582c39',
                'line-width': 4,
                'line-opacity': 0.9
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