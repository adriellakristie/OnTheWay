// UI utilities
// Depends on: js/trip-options.js

/**
 * Travel-mode icons in the style of the runner logo: flat silhouettes,
 * round heads and wheels, chunky limbs with rounded ends, one colour
 * (currentColor, so they follow the button's text colour).
 */
const MODE_ICONS = {
    driving: `<svg viewBox="0 0 24 24" class="mode-svg" aria-hidden="true">
        <path fill="currentColor" d="M7.2 5.5h9.6c.9 0 1.7.6 2 1.4l1.4 3.8c1.1.3 1.8 1.3 1.8 2.4v2.7c0 .9-.7 1.6-1.6 1.6H3.6c-.9 0-1.6-.7-1.6-1.6v-2.7c0-1.1.7-2.1 1.8-2.4l1.4-3.8c.3-.8 1.1-1.4 2-1.4zm.4 2.3-1 2.8h10.8l-1-2.8z"/>
        <circle fill="currentColor" cx="7" cy="18.4" r="2.3"/>
        <circle fill="currentColor" cx="17" cy="18.4" r="2.3"/>
    </svg>`,
    walking: `<svg viewBox="0 0 24 24" class="mode-svg" aria-hidden="true">
        <circle fill="currentColor" cx="13.4" cy="3.6" r="2.4"/>
        <g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12.6 8.2 11 14.6"/>
            <path d="M12.4 9.2 15.6 12"/>
            <path d="M12.2 9.2 8.6 11.6"/>
            <path d="M11 14.6 13.8 17.4 13.6 21.2"/>
            <path d="M11 14.6 9.2 21"/>
        </g>
    </svg>`,
    subway: `<svg viewBox="0 0 24 24" class="mode-svg" aria-hidden="true">
        <path fill="currentColor" fill-rule="evenodd" d="M8.2 2.5h7.6c2.4 0 4.2 1.9 4.2 4.2v8.1c0 1.6-1 3-2.4 3.6l1.9 2.6c.4.5 0 1.2-.6 1.2h-.4c-.3 0-.6-.1-.8-.4l-2.3-3.1H8.6l-2.3 3.1c-.2.3-.5.4-.8.4h-.4c-.6 0-1-.7-.6-1.2l1.9-2.6C5 17.8 4 16.4 4 14.8V6.7c0-2.3 1.8-4.2 4.2-4.2zM7.7 5.7c-.4 0-.7.3-.7.7v4.2c0 .4.3.7.7.7h8.6c.4 0 .7-.3.7-.7V6.4c0-.4-.3-.7-.7-.7zM7 14.6a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0zM14.2 14.6a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0z"/>
    </svg>`,
    cycling: `<svg viewBox="0 0 24 24" class="mode-svg" aria-hidden="true">
        <g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="5.6" cy="16" r="3.6" stroke-width="2.4"/>
            <circle cx="18.4" cy="16" r="3.6" stroke-width="2.4"/>
            <path d="M5.6 16 9.6 9.4H16M11.6 16 9.6 9.4M11.6 16 16 9.4 18.4 16M11.6 16H5.6" stroke-width="2.2"/>
            <path d="M8 7.4h3.2M16 9.4l-1-3h2.4" stroke-width="2.4"/>
        </g>
    </svg>`
};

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
     * Car / Walk / Bike toggle in the header.
     */
    renderModeToggle(container, activeMode) {
        container.innerHTML = Object.entries(TRAVEL_MODES).map(([key, mode]) => `
            <button type="button" class="mode-btn" data-mode="${key}" role="radio"
                    aria-checked="${key === activeMode}" title="${mode.label}">
                <span class="mode-icon">${MODE_ICONS[key]}</span>
                <span class="mode-label">${mode.label}</span>
            </button>
        `).join('');
    }
    
    /** "[bike icon] 32 min · 6.6 mi by bike" */
    describeTrip(trip) {
        if (trip.route.subway) return this.describeSubwayTrip(trip);
        const miles = (trip.route.distance / 1609.34).toFixed(1);
        const by = { driving: 'by car', walking: 'on foot', cycling: 'by bike' }[trip.mode];
        return `<span class="trip-mode-icon">${MODE_ICONS[trip.mode]}</span><strong>${formatDuration(trip.route.duration)}</strong> · ${miles} mi ${by}`;
    }

    /** MTA-style line bullet: a coloured circle with the line's letter/number. */
    lineBullet(leg) {
        return `<span class="line-bullet" style="background:${leg.color};color:${leg.textColor}" aria-label="${this.escapeHtml(leg.label)} train">${this.escapeHtml(leg.label.replace(/X$/, ''))}</span>`;
    }

    /**
     * "[train] 33 min · walk 3 min › (D) 16 min › walk 4 min" and a line about when
     * the first train leaves — live ("Next D in 2 min · live") or estimated.
     */
    describeSubwayTrip(trip) {
        const { legs, live } = trip.route.subway;
        const minutes = s => Math.max(1, Math.round(s / 60));
        const steps = legs.map(leg => {
            if (leg.type === 'walk') return `<span class="itinerary-walk">walk ${minutes(leg.seconds)} min</span>`;
            if (leg.type === 'ride') return `${this.lineBullet(leg)}<span class="itinerary-ride">${minutes(leg.rideSeconds)} min</span>`;
            return '';
        }).filter(Boolean).join('<span class="itinerary-sep" aria-hidden="true">›</span>');

        const first = legs.find(leg => leg.type === 'ride');
        const wait = minutes(first.waitSeconds);
        const next = first.waitIsLive
            ? `Next ${this.escapeHtml(first.label)} from ${this.escapeHtml(first.board.name)} in ${first.waitSeconds < 60 ? 'under a minute' : `${wait} min`} <span class="live-badge">live</span>`
            : `${this.escapeHtml(first.label)} trains from ${this.escapeHtml(first.board.name)} about every ${wait * 2} min <span class="schedule-badge">timetable</span>`;

        return `
            <span class="trip-mode-icon">${MODE_ICONS.subway}</span><strong>${formatDuration(trip.route.duration)}</strong>
            <div class="itinerary">${steps}</div>
            <div class="itinerary-next">${next}</div>
        `;
    }

    /** Subway: "near 161 St-Yankee Stadium" for Beginning, the exit station for End. */
    describeSubwaySegment(trip, key) {
        const legs = trip.route.subway.legs;
        const firstStation = legs[0].to.name, lastStation = legs[legs.length - 1].from.name;
        if (key === 'beginning') return `near ${firstStation}`;
        if (key === 'end') return `near ${lastStation}`;
        return 'either station';
    }
    
    /**
     * Phone: one-line trip summary shown instead of the search card once a
     * trip is planned — "[icon] 87 White Street → 245 West 19th Street ⌄".
     */
    renderTripPill(trip) {
        const short = name => (name || '').split(',')[0];
        return `
            <span class="trip-mode-icon">${MODE_ICONS[trip.mode]}</span>
            <span class="trip-pill-text">${this.escapeHtml(short(trip.startCoords.name))}<span class="trip-pill-arrow">→</span>${this.escapeHtml(short(trip.endCoords.name))}</span>
            <svg class="trip-pill-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span class="visually-hidden">Change trip</span>
        `;
    }
    
    /**
     * Step 2 panel: when to eat + what you're craving.
     */
    renderTripOptions(trip, selection) {
        // On the subway you can only eat near your first or last station
        const subway = !!trip.route.subway;
        const segments = Object.entries(TRIP_SEGMENTS)
            .filter(([key]) => !subway || SUBWAY_SEGMENTS.includes(key))
            .map(([key, seg]) => `
            <button type="button" class="segment-btn" data-segment="${key}" role="radio" aria-checked="${key === selection.segment}">
                <span class="segment-label">${seg.label}</span>
                <span class="segment-time">${this.escapeHtml(subway ? this.describeSubwaySegment(trip, key) : describeSegmentTime(key, trip.route.duration))}</span>
            </button>
        `).join('');
        
        const anything = selection.cuisines.length === 0;
        const chips = [
            `<button type="button" class="chip" data-cuisine="" aria-pressed="${anything}">Anything</button>`,
            ...CUISINE_GROUPS.map(g => `
                <button type="button" class="chip" data-cuisine="${g.id}" aria-pressed="${selection.cuisines.includes(g.id)}">${g.label}</button>
            `)
        ].join('');
        
        return `
            <div class="sidebar-header">
                <h2>Your trip</h2>
                <div class="trip-summary">${this.describeTrip(trip)}</div>
            </div>
            <h3 class="option-heading">When do you want to eat?</h3>
            <div class="segment-options${subway ? ' segment-options-3' : ''}" role="radiogroup" aria-label="When do you want to eat?">${segments}</div>
            <h3 class="option-heading">What are you craving? <span class="option-hint">Pick as many as you like</span></h3>
            <div class="cuisine-chips" role="group" aria-label="Cuisines">${chips}</div>
            <div class="find-food-bar">
                <button type="button" id="findFoodBtn" class="primary-btn">Find food</button>
            </div>
        `;
    }
    
    /**
     * Join neighbouring selected cuisine chips with a "neck" that grows out
     * of their edges, so a multi-selection reads as one blob: vertically
     * between rows where chips overlap, and sideways between chips next to
     * each other. Necks are wide and shallow — each side is a quarter
     * ellipse that leaves the pill edge flat and sweeps into the waist, so
     * the gaps beside a neck look like long, flat ovals.
     * Drawn as one SVG behind the chips, in the selected fill. Necks that
     * weren't there before stretch open (see .chip-neck-enter in CSS).
     * Call after the chips are laid out (rendered and visible).
     */
    drawChipConnections(container) {
        if (!container) return;
        container.querySelectorAll('.chip-link').forEach(el => el.remove());
        if (!container.offsetParent) return; // hidden — nothing laid out yet

        const chips = [...container.querySelectorAll('.chip')].map(el => ({
            id: el.dataset.cuisine,
            selected: el.getAttribute('aria-pressed') === 'true',
            left: el.offsetLeft,
            top: el.offsetTop,
            right: el.offsetLeft + el.offsetWidth,
            bottom: el.offsetTop + el.offsetHeight,
            height: el.offsetHeight
        }));
        const fill = getComputedStyle(container.querySelector('.chip[aria-pressed="true"]') || container).backgroundColor;
        const necks = [];

        chips.forEach((a, i) => {
            if (!a.selected) return;
            const next = chips[i + 1];
            if (next && next.selected && next.top === a.top) {
                necks.push({ key: `x:${a.id}:${next.id}`, axis: 'x', d: this.sidewaysNeck(a, next) });
            }
            const rowBelowTop = Math.min(...chips.filter(c => c.top > a.top).map(c => c.top));
            chips.filter(b => b.selected && b.top === rowBelowTop).forEach(b => {
                const d = this.verticalNeck(a, b);
                if (d) necks.push({ key: `y:${a.id}:${b.id}`, axis: 'y', d });
            });
        });

        // Only necks that just formed animate. Kept on the manager, not the
        // container: every tap re-renders the panel (a new container), and
        // existing necks shouldn't replay.
        const before = this.neckKeys || new Set();
        this.neckKeys = new Set(necks.map(n => n.key));
        if (!necks.length) return;

        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('class', 'chip-link');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('width', container.scrollWidth);
        svg.setAttribute('height', container.scrollHeight);
        svg.style.left = '0';
        svg.style.top = '0';
        necks.forEach(neck => {
            const path = document.createElementNS(ns, 'path');
            path.setAttribute('d', neck.d);
            path.setAttribute('fill', fill);
            if (!before.has(neck.key)) path.setAttribute('class', `chip-neck-enter chip-neck-enter-${neck.axis}`);
            svg.appendChild(path);
        });
        container.appendChild(svg);
    }

    /**
     * Between rows: waist ~75% of the pill's height, each side sweeping out
     * up to ~65% of the pill's height along the edge (less if the chips only
     * overlap a little). Null if they don't overlap enough — only the flat
     * part of a pill (not its round ends) can carry a neck.
     */
    verticalNeck(a, b) {
        const flatLeft = Math.max(a.left, b.left) + a.height / 2;
        const flatRight = Math.min(a.right, b.right) - a.height / 2;
        const available = (flatRight - flatLeft) / 2;
        if (available < a.height * 0.3) return null;
        const halfWaist = Math.min(a.height * 0.375, available * 0.5);
        const sweep = Math.min(a.height * 0.65, available - halfWaist);
        const cx = (flatLeft + flatRight) / 2;
        const y0 = a.bottom, y1 = b.top, ym = (y0 + y1) / 2, rise = ym - y0;
        const L = cx - halfWaist, R = cx + halfWaist, k = 0.552; // k: quarter-ellipse handle length
        return [
            `M${L - sweep},${y0 - 2}`, `L${L - sweep},${y0}`,
            `C${L - sweep + sweep * k},${y0} ${L},${ym - rise * k} ${L},${ym}`,
            `C${L},${ym + rise * k} ${L - sweep + sweep * k},${y1} ${L - sweep},${y1}`,
            `L${L - sweep},${y1 + 2}`, `L${R + sweep},${y1 + 2}`, `L${R + sweep},${y1}`,
            `C${R + sweep - sweep * k},${y1} ${R},${ym + rise * k} ${R},${ym}`,
            `C${R},${ym - rise * k} ${R + sweep - sweep * k},${y0} ${R + sweep},${y0}`,
            `L${R + sweep},${y0 - 2}`, 'Z'
        ].join(' ');
    }

    /**
     * Side by side: the same quarter-ellipse sides, leaving each pill's
     * rounded end along its curve (tangent to it) and meeting in a waist
     * ~55% of the pill's height. Closing edges are chords inside the pills.
     */
    sidewaysNeck(a, b) {
        const r = a.height / 2;
        const cy = a.top + r;
        const halfWaist = a.height * 0.275;
        const leave = r * 0.86;                               // where each side leaves the round end, from the middle
        const sin = leave / r, cos = Math.sqrt(1 - sin * sin);
        const ax = a.right - r, bx = b.left + r;              // centres of the two rounded ends
        const mx = (a.right + b.left) / 2;
        const xA = ax + r * cos, xB = bx - r * cos;
        const reach = (mx - xA) * 0.62, drop = (leave - halfWaist) * 0.9;
        const top = y => cy - y, bot = y => cy + y;
        return [
            `M${xA},${top(leave)}`,
            `C${xA + sin * drop},${top(leave) + cos * drop} ${mx - reach},${top(halfWaist)} ${mx},${top(halfWaist)}`,
            `C${mx + reach},${top(halfWaist)} ${xB - sin * drop},${top(leave) + cos * drop} ${xB},${top(leave)}`,
            `L${xB},${bot(leave)}`,
            `C${xB - sin * drop},${bot(leave) - cos * drop} ${mx + reach},${bot(halfWaist)} ${mx},${bot(halfWaist)}`,
            `C${mx - reach},${bot(halfWaist)} ${xA + sin * drop},${bot(leave) - cos * drop} ${xA},${bot(leave)}`,
            'Z'
        ].join(' ');
    }

    /** "Mexican, Pizza" or "Food" */
    describeCuisines(selection) {
        return selection.cuisines.length
            ? CUISINE_GROUPS.filter(g => selection.cuisines.includes(g.id)).map(g => g.label).join(', ')
            : 'Food';
    }
    
    /** Loading message, e.g. "Finding Mexican near the beginning of your trip..." */
    describeSearch(selection) {
        const where = selection.segment === 'anytime'
            ? 'along your trip'
            : `near the ${TRIP_SEGMENTS[selection.segment].label.toLowerCase()} of your trip`;
        const what = selection.cuisines.length ? this.describeCuisines(selection) : 'food';
        return `Finding ${what} ${where}...`;
    }
    
    /**
     * Results header: what was searched + the trip.
     */
    displayResultsSummary(trip, selection, count) {
        const when = selection.segment === 'anytime'
            ? (trip.route.subway ? 'Near either station' : 'Anytime')
            : `${TRIP_SEGMENTS[selection.segment].label} · ${trip.route.subway ? this.describeSubwaySegment(trip, selection.segment) : describeSegmentTime(selection.segment, trip.route.duration)}`;
        return `
            <div class="results-filters">${this.escapeHtml(this.describeCuisines(selection))} · ${when}</div>
            <div class="trip-summary">${this.describeTrip(trip)}</div>
            <div class="results-note">${count ? 'Ordered from start to destination' : ''}</div>
        `;
    }
    
    describeNoResults(selection, mode) {
        const what = selection.cuisines.length ? this.describeCuisines(selection) : 'food';
        const where = selection.segment === 'anytime'
            ? 'along this trip'
            : `near the ${TRIP_SEGMENTS[selection.segment].label.toLowerCase()} of this trip`;
        return `No ${what} found ${where} within a ${mode.maxDetourMinutes}-min detour. Tap “Change” to try another time or cuisine.`;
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
        
        const tags = [
            option.cuisineLabel ? `<span class="food-tag">${this.escapeHtml(option.cuisineLabel)}</span>` : '',
            option.stationNote
                ? `<span class="food-tag food-tag-time">${this.escapeHtml(option.stationNote)}</span>`
                : `<span class="food-tag food-tag-time">~${option.minutesIntoTrip} min in</span>`
        ].join('');
        
        return `
            <div class="food-item" data-index="${index}">
                <div class="food-item-content">
                    <div class="food-number">${index}</div>
                    <div class="food-name">${this.escapeHtml(option.name)}</div>
                    <div class="food-address">${this.escapeHtml(option.address)}</div>
                    <div class="food-meta">
                        <span class="detour-cost ${detourClass}">${detourText}</span>
                        ${tags}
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
            ${option.cuisineLabel ? `<small>${this.escapeHtml(option.cuisineLabel)} · ~${option.minutesIntoTrip} min in</small><br>` : ''}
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