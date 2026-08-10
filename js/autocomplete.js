// Autocomplete functionality for address inputs — Search Box API version
// Depends on: js/borough-utils.js (NYC_SERVICE_BBOX, isInServiceArea)
// Depends on: js/mapbox-api.js (createSessionToken, suggestPlaces, retrievePlace)

class AutocompleteManager {
    constructor(inputElement, suggestionsElement, token) {
        this.input = inputElement;
        this.suggestions = suggestionsElement;
        this.token = token;
        this.selectedIndex = -1;
        this.currentSuggestions = [];
        this.debounceTimer = null;
        this.emptyStateTimer = null;
        this.sessionToken = null; // created when a new search session starts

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

        this.input.addEventListener('focus', () => {
            if (this.currentSuggestions.length > 0) {
                this.showSuggestions();
            }
        });
    }

    handleInput(value) {
        clearTimeout(this.debounceTimer);
        clearTimeout(this.emptyStateTimer);

        if (!value.trim()) {
            this.hideSuggestions();
            this.sessionToken = null; // field cleared — next input starts a fresh session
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

    displaySuggestions() {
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
                    this.selectSuggestion(this.selectedIndex);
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

            this.input.value = place.place_name;
            this.input.dataset.lon = place.center[0];
            this.input.dataset.lat = place.center[1];

            this.input.dispatchEvent(new Event('change'));
        } catch (error) {
            console.error('Failed to retrieve place details:', error);
            alert(error.message || 'Could not load details for that place. Please try again.');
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