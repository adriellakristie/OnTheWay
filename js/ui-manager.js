// UI utilities

class UIManager {
    constructor() {
        this.loadingDiv = null;
    }
    
    /**
     * Show error message
     */
    showError(message) {
        this.hideLoading();
        const errorDiv = document.createElement('div');
        errorDiv.className = 'error';
        errorDiv.textContent = message;
        document.body.appendChild(errorDiv);
        
        setTimeout(() => errorDiv.remove(), 5000);
    }
    
    /**
     * Show loading message
     */
    showLoading(message) {
        this.hideLoading();
        this.loadingDiv = document.createElement('div');
        this.loadingDiv.className = 'loading';
        this.loadingDiv.textContent = message;
        document.body.appendChild(this.loadingDiv);
    }
    
    /**
     * Hide loading message
     */
    hideLoading() {
        if (this.loadingDiv) {
            this.loadingDiv.remove();
            this.loadingDiv = null;
        }
    }
    
    /**
     * Display route information
     */
    displayRouteInfo(route) {
        const minutes = Math.round(route.duration / 60);
        const miles = (route.distance / 1609.34).toFixed(1);
        
        return `
            <div>Original route: ${minutes} min, ${miles} mi</div>
            <div style="font-size: 12px; color: rgba(88, 44, 57, 0.6); margin-top: 5px;">
                Ordered from start to destination
            </div>
        `;
    }
    
    /**
     * Create food item HTML
     */
    createFoodItemHTML(option, index) {
        const detourClass = this.getDetourClass(option.detourMinutes);
        
        // Only show "On the way!" if detour is 2 minutes or less
        const detourText = option.detourMinutes <= 2
            ? 'On the way!' 
            : `+${option.detourMinutes} min detour`;
        
        return `
            <div class="food-item" data-index="${index}">
                <div class="food-item-content">
                    <div class="food-number">#${index + 1}</div>
                    <div class="food-name">${this.escapeHtml(option.name)}</div>
                    <div class="food-address">${this.escapeHtml(option.address)}</div>
                    <div class="detour-cost ${detourClass}">
                        ${detourText}
                    </div>
                </div>
            </div>
        `;
    }
    
    /**
     * Get CSS class based on detour time
     */
    getDetourClass(minutes) {
        if (minutes <= 2) return 'minimal';
        if (minutes <= 5) return 'moderate';
        return 'high';
    }
    
    /**
     * Escape HTML to prevent XSS
     */
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
    
    /**
     * Create popup content for food marker
     */
    createPopupContent(option) {
        return `
            <strong>${this.escapeHtml(option.name)}</strong><br>
            <small>${this.escapeHtml(option.address)}</small><br>
            <strong style="color: #99a631">
                ${option.detourMinutes === 0 ? 'On the way!' : `+${option.detourMinutes} min`}
            </strong>
        `;
    }
    
    /**
     * Show empty state
     */
    showEmptyState(container, message) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">🍔</div>
                <div class="empty-state-text">${message}</div>
            </div>
        `;
    }
}