// Autocomplete functionality for address inputs — Search Box API version
// Depends on: js/borough-utils.js (NYC_SERVICE_BBOX, isInServiceArea)
// Depends on: js/mapbox-api.js (createSessionToken, suggestPlaces, retrievePlace)

/**
 * Places this device has planned trips with, newest first — shown when a
 * start/destination field is tapped (unless a search is being typed). Stored in localStorage
 * (per device, a convenience only: the app works the same without it).
 * Each entry keeps its coordinates, already checked to be in NYC.
 */
const RecentPlaces = {
    KEY: 'ontheway.recentPlaces.v1',
    MAX: 5,

    list() {
        try {
            const saved = JSON.parse(localStorage.getItem(this.KEY) || '[]');
            return Array.isArray(saved)
                ? saved.filter(p => p && typeof p.name === 'string' && Number.isFinite(p.lon) && Number.isFinite(p.lat))
                : [];
        } catch (e) {
            return [];
        }
    },

    add({ name, lon, lat }) {
        if (!name || !Number.isFinite(lon) || !Number.isFinite(lat)) return;
        const list = this.list().filter(p => p.name !== name);
        list.unshift({ name, lon, lat });
        try { localStorage.setItem(this.KEY, JSON.stringify(list.slice(0, this.MAX))); } catch (e) {}
    },

    clear() {
        try { localStorage.removeItem(this.KEY); } catch (e) {}
    }
};

/** Label used for a place picked with "Your location" (never saved to recents). */
const CURRENT_LOCATION_LABEL = 'Your location';

class AutocompleteManager {
    /**
     * options.onError(message): show a problem to the user (app.js passes
     * its toast) — e.g. location access denied, or a place outside NYC.
     */
    constructor(inputElement, suggestionsElement, token, { onError = message => alert(message) } = {}) {
        this.input = inputElement;
        this.suggestions = suggestionsElement;
        this.token = token;
        this.onError = onError;
        this.selectedIndex = -1;
        this.currentSuggestions = [];
        this.debounceTimer = null;
        this.emptyStateTimer = null;
        this.sessionToken = null; // created when a new search session starts
        this.mode = 'suggestions'; // or 'recents' (what the dropdown is showing)
        this.recents = [];

        this.init();
    }

    init() {
        this.input.addEventListener('input', (e) => {
            this.handleInput(e.target.value);
        });

        this.input.addEventListener('keydown', (e) => {
            this.handleKeydown(e);
        });

        document.addEventListener('click', (e) => {
            if (!this.input.contains(e.target) && !this.suggestions.contains(e.target)) {
                this.hideSuggestions();
            }
        });

        // Tapping the field shows recent places — on focus, and on a tap
        // while it's already focused (e.g. after Escape closed the list).
        const openOnTap = () => {
            if (this.showsRecentsOnTap()) {
                this.showRecents();
            } else if (this.currentSuggestions.length > 0) {
                this.showSuggestions();
            }
        };
        this.input.addEventListener('focus', openOnTap);
        this.input.addEventListener('click', () => {
            if (!this.suggestions.classList.contains('visible')) openOnTap();
        });
    }

    handleInput(value) {
        clearTimeout(this.debounceTimer);
        clearTimeout(this.emptyStateTimer);

        if (!value.trim()) {
            this.sessionToken = null; // field cleared — next input starts a fresh session
            this.showRecents();
            return;
        }

        // Start a new billable session the moment the user begins typing
        // into an empty/fresh field. Reused for every keystroke until they
        // pick a result (which calls /retrieve and ends the session) or
        // clear the field.
        if (!this.sessionToken) {
            this.sessionToken = createSessionToken();
        }

        this.debounceTimer = setTimeout(() => {
            this.fetchSuggestions(value);
        }, 300);
    }

    async fetchSuggestions(query) {
        try {
            this.showLoading();

            const proximity = this.input.dataset.proximityLon
                ? `${this.input.dataset.proximityLon},${this.input.dataset.proximityLat}`
                : undefined;

            this.currentSuggestions = await suggestPlaces(query, this.sessionToken, this.token, { proximity });

            if (this.currentSuggestions.length === 0) {
                clearTimeout(this.emptyStateTimer);
                this.emptyStateTimer = setTimeout(() => {
                    this.displaySuggestions();
                }, 3000);
            } else {
                clearTimeout(this.emptyStateTimer);
                this.displaySuggestions();
            }

        } catch (error) {
            console.error('Autocomplete error:', error);
            this.hideSuggestions();
        }
    }

    showLoading() {
        this.suggestions.innerHTML = '<div class="suggestion-loading">Searching...</div>';
        this.suggestions.classList.add('visible');
    }

    /**
     * Recents show unless the user is in the middle of typing a search:
     * the field is empty, or still holds a place they picked.
     */
    showsRecentsOnTap() {
        const text = this.input.value.trim();
        return !text || text === (this.input.dataset.name || '').trim();
    }

    /** "Your location" (if the device can share it) + recent places, with a "Clear" option. */
    showRecents() {
        this.recents = RecentPlaces.list();
        const canLocate = 'geolocation' in navigator;
        if (this.recents.length === 0 && !canLocate) {
            this.hideSuggestions();
            return;
        }
        this.mode = 'recents';
        const clockIcon = '<svg class="suggestion-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        const locationIcon = '<svg class="suggestion-icon suggestion-icon-location" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.4 3.6 3.9 10.4c-.8.3-.7 1.5.1 1.7l6.6 1.3 1.3 6.6c.2.8 1.4.9 1.7.1l6.8-16.5c.3-.7-.3-1.3-1-1z"/></svg>';

        this.suggestions.innerHTML = `
            ${canLocate ? `
                <div class="suggestion-item suggestion-recent suggestion-location" data-action="location">
                    ${locationIcon}
                    <div class="suggestion-body">
                        <div class="suggestion-text">${CURRENT_LOCATION_LABEL}</div>
                        <div class="suggestion-subtext">Use where you are now</div>
                    </div>
                </div>` : ''}
            ${this.recents.length ? `
            <div class="suggestion-heading">
                <span>Recent</span>
                <button type="button" class="recent-clear">Clear</button>
            </div>` : ''}
            ${this.recents.map((place, index) => {
                const [title, ...rest] = place.name.split(',');
                return `
                    <div class="suggestion-item suggestion-recent" data-index="${index}">
                        ${clockIcon}
                        <div class="suggestion-body">
                            <div class="suggestion-text">${this.escapeHtml(title.trim())}</div>
                            <div class="suggestion-subtext">${this.escapeHtml(rest.join(',').trim())}</div>
                        </div>
                    </div>
                `;
            }).join('')}
        `;

        this.suggestions.querySelector('[data-action="location"]')?.addEventListener('click', () => this.useCurrentLocation());
        this.suggestions.querySelectorAll('.suggestion-item:not([data-action])').forEach((item, index) => {
            item.addEventListener('click', () => this.selectRecent(index));
        });
        this.suggestions.querySelector('.recent-clear')?.addEventListener('click', (e) => {
            e.stopPropagation();
            RecentPlaces.clear();
            this.showRecents(); // "Your location" stays
        });

        this.showSuggestions();
        this.selectedIndex = -1;
    }

    /**
     * Fill the field with the device's location (the browser asks for
     * permission the first time). Must be inside the 5 boroughs.
     */
    useCurrentLocation() {
        this.hideSuggestions();
        const previous = this.input.value;
        this.input.value = 'Finding your location…';
        this.input.disabled = true;
        const restore = () => {
            this.input.disabled = false;
            this.input.value = previous;
        };

        navigator.geolocation.getCurrentPosition(
            ({ coords }) => {
                this.input.disabled = false;
                if (!isPointInNYC(coords.latitude, coords.longitude)) {
                    this.input.value = previous;
                    this.onError("You're outside our service area. OnTheWay works in NYC (Manhattan, Brooklyn, Queens, the Bronx, and Staten Island).");
                    return;
                }
                this.setPlace(CURRENT_LOCATION_LABEL, coords.longitude, coords.latitude);
                this.input.dataset.currentLocation = 'true';
            },
            (error) => {
                restore();
                this.onError(error.code === error.PERMISSION_DENIED
                    ? 'Location access is off for OnTheWay. Turn it on in your phone\'s Settings (Privacy → Location Services), or type an address.'
                    : "Couldn't find your location. Check that Location Services is on, or type an address.");
            },
            { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
        );
    }

    selectRecent(index) {
        const place = this.recents[index];
        if (!place) return;
        this.setPlace(place.name, place.lon, place.lat);
        this.hideSuggestions();
    }

    /**
     * Fill the field with a chosen place and remember its coordinates, so
     * planning the trip doesn't look the text up again (see resolvePlace
     * in app.js — used only while the text is unchanged).
     */
    setPlace(name, lon, lat) {
        delete this.input.dataset.currentLocation;
        this.input.value = name;
        this.input.dataset.name = name;
        this.input.dataset.lon = lon;
        this.input.dataset.lat = lat;
        this.input.dispatchEvent(new Event('change'));
    }

    displaySuggestions() {
        this.mode = 'suggestions';
        if (this.currentSuggestions.length === 0) {
            this.suggestions.innerHTML = `
                <div class="suggestion-loading">
                    No results found in NYC. Try:
                    <ul style="text-align: left; margin-top: 8px; padding-left: 20px; font-size: 12px;">
                        <li>Using street address instead of building name</li>
                        <li>Adding borough name (e.g. "Queens", "Bronx")</li>
                        <li>Using major landmarks nearby</li>
                    </ul>
                </div>
            `;
            return;
        }

        this.suggestions.innerHTML = this.currentSuggestions.map((suggestion, index) => {
            const name = suggestion.name;
            const fullAddress = suggestion.full_address || suggestion.place_formatted;

            return `
                <div class="suggestion-item" data-index="${index}">
                    <div class="suggestion-text">${this.escapeHtml(name)}</div>
                    <div class="suggestion-subtext">${this.escapeHtml(fullAddress)}</div>
                </div>
            `;
        }).join('');

        this.suggestions.querySelectorAll('.suggestion-item').forEach((item, index) => {
            item.addEventListener('click', () => {
                this.selectSuggestion(index);
            });
        });

        this.showSuggestions();
        this.selectedIndex = -1;
    }

    handleKeydown(e) {
        if (!this.suggestions.classList.contains('visible')) {
            return;
        }

        const items = this.suggestions.querySelectorAll('.suggestion-item');

        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault();
                this.selectedIndex = Math.min(this.selectedIndex + 1, items.length - 1);
                this.updateActiveItem(items);
                break;

            case 'ArrowUp':
                e.preventDefault();
                this.selectedIndex = Math.max(this.selectedIndex - 1, -1);
                this.updateActiveItem(items);
                break;

            case 'Enter':
                e.preventDefault();
                if (this.selectedIndex >= 0 && this.selectedIndex < items.length) {
                    if (items[this.selectedIndex].dataset.action === 'location') this.useCurrentLocation();
                    else if (this.mode === 'recents') this.selectRecent(this.selectedIndex - (this.suggestions.querySelector('[data-action="location"]') ? 1 : 0));
                    else this.selectSuggestion(this.selectedIndex);
                }
                break;

            case 'Escape':
                this.hideSuggestions();
                break;
        }
    }

    updateActiveItem(items) {
        items.forEach((item, index) => {
            if (index === this.selectedIndex) {
                item.classList.add('active');
                item.scrollIntoView({ block: 'nearest' });
            } else {
                item.classList.remove('active');
            }
        });
    }

    async selectSuggestion(index) {
        const suggestion = this.currentSuggestions[index];
        if (!suggestion) return;

        this.hideSuggestions();

        try {
            // /retrieve is the call that terminates this billable session —
            // must reuse the same sessionToken from the /suggest calls above.
            const place = await retrievePlace(suggestion.mapbox_id, this.sessionToken, this.token);

            // Keep a landmark's name in front of its address — "Times Square,
            // Manhattan, New York" rather than just "Manhattan, New York".
            this.setPlace(labelForPlace(place), place.center[0], place.center[1]);
        } catch (error) {
            console.error('Failed to retrieve place details:', error);
            this.onError(error.message || 'Could not load details for that place. Please try again.');
        } finally {
            // Session is over (completed or failed) — next keystroke starts a new one
            this.sessionToken = null;
        }
    }

    showSuggestions() {
        this.suggestions.classList.add('visible');
    }

    hideSuggestions() {
        this.suggestions.classList.remove('visible');
        this.selectedIndex = -1;
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}