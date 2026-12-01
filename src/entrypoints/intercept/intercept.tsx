// Injected into the relevant site
import { getBrowser } from '../../lib/webextension';
import { type FromServiceWorkerMessage, type DesiredRegionState, sendToServiceWorker } from '../../messaging/messages';
import { QuoteWidget } from '../../shared/quote-widget';
import type { Region, RegionId, Site, SiteId } from '../../types/sitelist';
import { render } from '@solidjs/web';
import nfeStyles from './nfe-container.css?raw';
import sharedStyles from '../../shared/styles.css?raw';
import type { Theme } from '../../storage/schema';
import { signalObj, type SignalObj } from '/lib/solid-util';

const browser = getBrowser();

const token = Math.floor(Math.random() * 1000000);

const LINGER_MS = 2000;

let lingerTimer: Timer | null = null;

const domReady = new Promise(resolve => {
	// DOMContentLoaded is too slow (it waits for all scripts to load) so we rely on good old polling
	const timer = setInterval(() => {
		if (document.head != null) {
			clearInterval(timer);
			resolve(document);
		}
	}, 1);
});

type RegionState = {
	config: Region;
	injectedElement?: HTMLDivElement;
	injectedThemeStyleElement?: HTMLStyleElement;
	lingerUntil: number;
	shadow?: ShadowRoot;
	css?: string;
	enabled?: boolean;
	active?: boolean;
};

type OverlayState = {
	selector: string;
	referenceElement: Element;
	overlayContainer: HTMLDivElement;
};

type ContentScriptState = {
	snoozeUntil?: number;
	snoozeTimer?: Timer;
	injectedCss?: string | null;
	injectedPageStyleElement?: HTMLStyleElement;
	siteId?: SiteId;
	ready?: boolean;
	hideQuotes?: boolean;
	widgetStyle: SignalObj<'contained' | 'transparent'>;
	overlays: OverlayState[];
	theme: {
		css: string | null;
		id: SignalObj<Theme | null>;
	}
	regions: Map<RegionId, RegionState>;
};

let state: ContentScriptState = {
	regions: new Map(),
	overlays: [],
	widgetStyle: signalObj<'contained' | 'transparent'>('contained'),
	theme: {
		css: null,
		id: signalObj<Theme | null>(null),
	}
};

function createOverlay(selector: string, refEl: Element, el: Element, bounds: DOMRect, position: 'fixed' | 'absolute', zIndex: number) {
	const overlay = document.createElement('div');
	const overlayState = {
		selector,
		referenceElement: refEl,
		overlayContainer: overlay,
	};
	overlay.id = 'nfe-overlay';
	overlay.style.position = position;
	overlay.style.zIndex = `${zIndex}`;
	overlay.style.pointerEvents = 'none';
	updateOverlay(overlayState);
	state.overlays.push(overlayState);
	document.body.appendChild(overlay);
	overlay.appendChild(el);
}

function updateOverlay(overlay: OverlayState) {
	if (overlay.referenceElement == null || !overlay.referenceElement.isConnected) {
		// Reference element gone or hidden, search again
		const refElement = document.querySelector(overlay.selector);
		if (refElement == null) {
			overlay.overlayContainer.style.display = 'none';
			return;
		}

		overlay.referenceElement = refElement;
	}

	const refBounds = overlay.referenceElement.getBoundingClientRect();
	const bounds = overlay.overlayContainer.getBoundingClientRect();

	overlay.overlayContainer.style.display = 'block';
	if (refBounds.width !== bounds.width || refBounds.height !== bounds.height) {
		overlay.overlayContainer.style.width = `${refBounds.width}px`;
		overlay.overlayContainer.style.height = `${refBounds.height}px`;
	}
	if (refBounds.top !== bounds.top || refBounds.left !== bounds.left) {
		overlay.overlayContainer.style.top = `${refBounds.top}px`;
		overlay.overlayContainer.style.left = `${refBounds.left}px`;
	}
}

function refreshSiteDetails() {
	sendToServiceWorker({
		type: 'requestSiteDetails',
		path: window.location.pathname,
		token
	});
}

/**
 * Check the DOM ongoing to see if any injected elements need to be updated
 */
function checkDom() {
	for (const overlay of state.overlays) {
		updateOverlay(overlay);
	}
}

window.addEventListener("resize", checkDom)
setInterval(checkDom, 1000);

/**
 * Continuously tries to inject NFE into any regions that it is not yet injected into
 */
function tryInject() {
	if (state.ready !== true) {
		return;
	}

	let isMissingElements = false;

	for (const region of state.regions.values()) {
		const injectConfig = region.config.inject;
		if (injectConfig == null) continue;

		if (region.injectedElement != null && document.contains(region.injectedElement)) {
			// Element already injected
			continue;
		}

		for (const selector of region.config.selectors) {
			const el = document.querySelector(selector);
			if (el == null) {
				// Element not found
				isMissingElements = true;
				continue;
			}
			const nfeElement = document.createElement('div');
			nfeElement.id = `nfe-root-${region.config.id}`;
			switch (injectConfig.mode) {
				case 'firstChild':
					el.prepend(nfeElement);
					break;
				case 'lastChild':
					el.appendChild(nfeElement);
					break;
				case 'before':
					// el.parentElement?.insertBefore(nfeElement, el)
					el.before(nfeElement)
					break;
				case 'after':
					el.after('afterend')
					break;
				case 'overlay': {
					const bounds = el.getBoundingClientRect();
					createOverlay(selector, el, nfeElement, bounds, 'absolute', injectConfig.overlayZIndex ?? 99999999);
					break;
				}
				case 'overlay-fixed': {
					const bounds = el.getBoundingClientRect();
					createOverlay(selector, el, nfeElement, bounds, 'fixed', injectConfig.overlayZIndex ?? 99999999);
					break;
				}
				default:
					throw new Error(`Invalid value for insertAt: ${injectConfig.mode}`)
			}

			const shadow = nfeElement.attachShadow({ mode: "open" });
			region.shadow = shadow;

			region.injectedThemeStyleElement = document.createElement('style');
			region.injectedThemeStyleElement.textContent = state.theme.css?.replace(':root', ':host') ?? '';
			shadow.appendChild(region.injectedThemeStyleElement);

			const style = document.createElement('style');
			style.textContent = `${nfeStyles}\n${sharedStyles}`;
			shadow.appendChild(style);

			const container = document.createElement('div')
			container.id = 'nfe-container';
			container.className = 'dark';
			shadow.appendChild(container);

			render(() => <QuoteWidget siteId={state.siteId ?? null} theme={state.theme.id.get} widgetStyle={state.widgetStyle.get} />, container);

			nfeElement.style.display = isRegionBlockActive(region) ? 'block' : 'none';

			region.injectedElement = nfeElement;
			break;
		}
	}

	if (isMissingElements) {
		// At least one region's element hasn't been found/injected yet
		setTimeout(tryInject, 1000);
	}
}

let path = window.location.pathname;
setInterval(() => {
	if (path != window.location.pathname) {
		path = window.location.pathname;
		onPathChanged();
	}
}, 15);

function onPathChanged() {
	startLinger();
	refreshSiteDetails();
}

/**
 * Make all currently active regions linger for some time
 * To avoid flashes of the feed while next page loads in SPAs, see #456
 */
function startLinger() {
	if (lingerTimer != null) {
		clearTimeout(lingerTimer);
		lingerTimer = null;
	}

	for (const region of state.regions.values()) {
		if (region.enabled && region.active) {
			region.lingerUntil = Date.now() + LINGER_MS;
		}
	}

	lingerTimer = setTimeout(refreshSiteDetails, LINGER_MS)
}

const setCss = async (css: string | null) => {
	if (state.injectedPageStyleElement == null) {
		state.injectedPageStyleElement = document.createElement('style');
		document.head.appendChild(state.injectedPageStyleElement);
	}

	state.injectedPageStyleElement.textContent = css ?? '';
}

const endSnooze = () => {
	refreshSiteDetails();
	state.snoozeTimer = undefined;
}

const isSnoozing = () => {
	return state.snoozeUntil != null && state.snoozeUntil > Date.now();
}

const setSnoozeTimer = (snoozeUntil: number | null) => {
	state.snoozeUntil = snoozeUntil ?? undefined;

	if (state.snoozeTimer != null) {
		clearTimeout(state.snoozeTimer);
	}

	if (snoozeUntil != null) {
		const delay = snoozeUntil - Date.now();
		state.snoozeTimer = setTimeout(() => endSnooze(), delay);
	}
}

/**
 * Calculate desired state from
 */
const patchState = (regions: DesiredRegionState[]) => {
	let seenRegions: Set<RegionId> = new Set();

	for (var region of regions) {
		const id = region.config.id;
		seenRegions.add(id);

		if (!state.regions.has(id)) {
			state.regions.set(id, { config: region.config, lingerUntil: 0 });
		}

		const currentRegionState = state.regions.get(id)!;

		currentRegionState.config = region.config;
		currentRegionState.css = region.css ?? undefined;
		currentRegionState.enabled = region.enabled;
		currentRegionState.active = region.active;
	}

	let css = "";

	// Scan all active regions and delete or update them
	for (const [id, activeRegion] of state.regions.entries()) {
		// Delete regions that no longer exist
		if (!seenRegions.has(activeRegion.config.id)) {
			if (activeRegion.injectedElement) {
				activeRegion.injectedElement.parentElement?.removeChild(activeRegion.injectedElement);
				state.regions.delete(id);

				// Done with the region, we won't see it again
				continue;
			}
		}

		if (activeRegion.injectedThemeStyleElement != null) {
			activeRegion.injectedThemeStyleElement.remove();
		}

		if (activeRegion.shadow != null) {
			activeRegion.injectedThemeStyleElement = document.createElement('style');
			activeRegion.injectedThemeStyleElement.textContent = state.theme.css?.replace(':root', ':host') ?? '';
			activeRegion.shadow.appendChild(activeRegion.injectedThemeStyleElement);
		}

		const isActive = isRegionBlockActive(activeRegion);

		if (activeRegion.injectedElement?.isConnected === false) {
			activeRegion.injectedElement = undefined;
		}

		if (activeRegion.injectedElement == null && activeRegion.config.inject != null && !state.hideQuotes) {
			setTimeout(tryInject, 1);
		} else if (activeRegion.injectedElement != null) {
			const el = activeRegion.injectedElement;

			el.style.display = isActive && !state.hideQuotes ? 'block' : 'none';
		}

		if (activeRegion.css != null && isActive) {
			css += activeRegion.css + '\n';
		}
	}

	setCss(css);
}

const isRegionBlockActive = (region: RegionState): boolean => {
	if (!region.enabled || isSnoozing()) return false;
	if (region.active) {
		return true;
	} else {
		return region.lingerUntil > Date.now();
	}
}

browser.runtime.onMessage.addListener(async (msg: FromServiceWorkerMessage) => {
	if (msg.type == 'nfe#siteDetails' && msg.token === token) {
		if (msg.snoozeUntil != null && msg.snoozeUntil > Date.now()) {
			setSnoozeTimer(msg.snoozeUntil);
		} else {
			setSnoozeTimer(null);
		}

		state.ready = true;
		state.siteId = msg.siteId;
		state.theme.css = msg.theme.css;
		state.hideQuotes = msg.hideQuotes;
		state.widgetStyle.set(msg.widgetStyle);
		state.theme.id.set(msg.theme.id);

		domReady.then(() => {
			patchState(msg.regions);
		});
	}

	if (msg.type === 'nfe#optionsUpdated') {
		refreshSiteDetails();
	}
})

/*
 * Keep pinging service worker for site details until we receive a response. This might be delayed because
 * on Chrome at least the service worker tries to send a message to the tab while the user is still typing,
 * and the tab might show the previous site (which is not this content script).
 */
const pingServiceWorker = () => {
	if (state.ready) {
		return;
	}

	refreshSiteDetails();

	setTimeout(pingServiceWorker, 10);
}

pingServiceWorker();
