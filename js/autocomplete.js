// Autocomplete functionality for address inputs

class AutocompleteManager {
    constructor(inputElement, suggestionsElement, token) {
        this.input = inputElement;
        this.suggestions = suggestionsElement;
        this.token = token;
        this.selectedIndex = -1;
        this.currentSuggestions = [];
        this.debounceTimer = null;
        
        this.init();
    }
    
    init() {
        // Input event - trigger search as user types
        this.input.addEventListener('input', (e) => {
            this.handleInput(e.target.value);
        });
        
        // Keyboard navigation
        this.input.addEventListener('keydown', (e) => {
            this.handleKeydown(e);
        });
        
        // Click outside to close
        document.addEventListener('click', (e) => {
            if (!this.input.contains(e.target) && !this.suggestions.contains(e.target)) {
                this.hideSuggestions();
            }
        });
        
        // Focus - show previous suggestions if any
        this.input.addEventListener('focus', () => {
            if (this.currentSuggestions.length > 0) {
                this.showSuggestions();
            }
        });
    }
    
    handleInput(value) {
        // Clear previous timer
        clearTimeout(this.debounceTimer);
        
        // Hide suggestions if input is empty
        if (!value.trim()) {
            this.hideSuggestions();
            return;
        }
        
        // Debounce - wait 300ms after user stops typing
        this.debounceTimer = setTimeout(() => {
            this.fetchSuggestions(value);
        }, 300);
    }
    
    async fetchSuggestions(query) {
        try {
            // Show loading state
            this.showLoading();
            
            // Build Mapbox Geocoding API URL with enhanced parameters
            const params = new URLSearchParams({
                access_token: this.token,
                limit: CONFIG.AUTOCOMPLETE_LIMIT || 10,
                autocomplete: true,
                types: CONFIG.AUTOCOMPLETE_TYPES || 'poi,address,place,locality,neighborhood',
                language: 'en',
                fuzzyMatch: CONFIG.FUZZY_MATCH !== false // Default to true
            });
            
            const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?${params}`;
            
            const response = await fetch(url);
            
            if (!response.ok) {
                throw new Error('Failed to fetch suggestions');
            }
            
            const data = await response.json();
            this.currentSuggestions = data.features || [];
            
            // Display suggestions
            this.displaySuggestions();
            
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
                    No results found. Try:
                    <ul style="text-align: left; margin-top: 8px; padding-left: 20px; font-size: 12px;">
                        <li>Using street address instead of building name</li>
                        <li>Adding city/region name</li>
                        <li>Using major landmarks nearby</li>
                    </ul>
                </div>
            `;
            return;
        }
        
        this.suggestions.innerHTML = this.currentSuggestions.map((suggestion, index) => {
            const name = suggestion.text;
            const fullAddress = suggestion.place_name;
            
            return `
                <div class="suggestion-item" data-index="${index}">
                    <div class="suggestion-text">${this.escapeHtml(name)}</div>
                    <div class="suggestion-subtext">${this.escapeHtml(fullAddress)}</div>
                </div>
            `;
        }).join('');
        
        // Add click handlers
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
    
    selectSuggestion(index) {
        const suggestion = this.currentSuggestions[index];
        if (suggestion) {
            this.input.value = suggestion.place_name;
            
            // Store the coordinates for later use
            this.input.dataset.lon = suggestion.center[0];
            this.input.dataset.lat = suggestion.center[1];
            
            this.hideSuggestions();
            
            // Trigger change event so other parts of the app know
            this.input.dispatchEvent(new Event('change'));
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
