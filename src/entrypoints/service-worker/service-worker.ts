import { getBrowser, type MessageSender, type TabId } from '/lib/webextension';
import type { Manifest, Path, PathList, Region, Site, SiteId, SiteList } from '/types/sitelist';
import type { DesiredRegionState, RequestQuoteResponse, FromServiceWorkerMessage, ToServiceWorkerMessage } from '/messaging/messages';
import { loadHideQuotes, loadQuoteLists, loadRegionHideStyle, loadRegionsForSite, loadSitelist, loadSnoozeUntil, loadWidgetStyle, migrationPromise, saveQuoteEnabled, saveSiteEnabled, saveSiteListCached, saveSnoozeUntil, saveThemeForSite } from '/storage/storage';
import { originsForSite } from '/lib/util';
import { BuiltinQuotes, type Quote } from '/quote';
import type { QuoteListId, StorageLocal, StorageLocalV2, Theme } from '/storage/schema';
import themeDark from '/themes/dark.css?raw';
import themeLight from '/themes/light.css?raw';
import packageJson from '../../../package.json';

const browser = getBrowser();
browser.action.onClicked.addListener(() => {
	browser.runtime.openOptionsPage();
});

const sendMessage = (tabId: TabId, message: FromServiceWorkerMessage) => browser.tabs.sendMessage(tabId, message);

browser.runtime.onInstalled.addListener(async (details) => {
	await migrationPromise;
	const sync = await browser.storage.sync.get(null);
	const local = await browser.storage.local.get(null);

	console.log('Extension installed. Storage sync:', sync, 'local', local);

	for (const siteId of local.enabledSites ?? []) {
		await enableSite(siteId);
	}

	if (details.reason === 'install') {
		browser.runtime.openOptionsPage();
	}
});

const notifyTabsOptionsUpdated = async () => {
	// This will only return tabs which we have permission to access, so we can message
	// every relevant tab that's running the content script
	const tabs = await browser.tabs.query({url: '*://*/*'});

	try {
		await Promise.allSettled(
			tabs.map(tab => {
				return sendMessage(tab.id, { type: 'nfe#optionsUpdated' })
			})
		);
	} catch (e) {
		// Ignore inevitable errors due to not having permissions for irrelevant tabs
	}
}

const pathPatternMatches = (path: string, pattern: Path): boolean => {
	if (typeof pattern === 'string') {
		return pattern === path;
	} else if ('regexp' in pattern) {
		return new RegExp(pattern.regexp).test(path);
	}
	return false;
}

const pathInPathList = (path: string, pathlist: PathList): boolean => {
	return pathlist.find(pattern => pathPatternMatches(path, pattern)) != null;
}

const isEnabledPath = (site: Site, region: Region, path: string): boolean => {
	if (region.paths === '*') {
		return true;
	}

	if (region.paths === 'inherit') {
		return pathInPathList(path, site.paths);
	}

	return pathInPathList(path, region.paths);
}

const cssForType = (type: Region['type'], hideStyle: StorageLocalV2['regionHideStyle']): string => {
	switch (type) {
		case 'remove':
			return 'display: none !important;';
		case 'hide':
			switch (hideStyle) {
				case 'blur':
					return 'opacity: 0.1 !important; filter: blur(32px) !important; pointer-events: none !important;';
				case 'hidden':
				default:
					return 'opacity: 0 !important; pointer-events: none !important;';
			}
		case 'dull':
			return 'filter: grayscale(100%) !important';
		default:
			return '';
	}
}

const sanitizeSelector = (selector: string): string => {
	// TODO - make this more robust and add tests before releasing v3.1
	return selector.replaceAll('{', '').replaceAll('}', '').replaceAll(',', '').replaceAll('@', '');
}

const enableSite = async (siteId: SiteId) => {
	const siteList = await loadSitelist();
	const site = siteList.sites.find(site => site.id === siteId);
	if (site == null) {
		return false;
	}

	const origins = originsForSite(site);

	await Promise.allSettled([
		saveSiteEnabled(site.id, true),

		browser.scripting.registerContentScripts([{
			id: site.id,
			js: ['/entrypoints/intercept/intercept.js'],
			runAt: "document_start",
			matches: origins,
			allFrames: false,
			// world: "MAIN"
		}]),
	]);
}

const requestQuote = async () => {
	const quoteLists = await loadQuoteLists();

	const activeQuotes: { quoteListId: QuoteListId, quote: Quote }[] = quoteLists
		.filter(list => !list.disabled)
		.map(list => {
			const listQuotes = list.quotes === 'builtin' ? BuiltinQuotes : list.quotes;
			return listQuotes
				.filter(q => !list.disabledQuoteIds.includes(q.id.toString()))
				.map(q => ({ quoteListId: list.id, quote: q }))
		}).flat();

	const idx = Math.floor(Math.random() * activeQuotes.length);
	const quote = activeQuotes[idx]!;
	const response: RequestQuoteResponse = { quoteListId: quote.quoteListId, ...quote.quote };
	return response;
}

const setSiteTheme = async (siteId: SiteId, theme: Theme | null) => {
	await saveThemeForSite(siteId, theme ?? undefined);
	notifyTabsOptionsUpdated();
}

const requestSiteDetails = async (msg: { path: string, token: number }, sender: MessageSender) => {
	const [siteList, snoozeUntil, hideQuotes] = await Promise.all([
		loadSitelist(),
		loadSnoozeUntil(),
		loadHideQuotes(),
	]);

	const isSnoozing = snoozeUntil != null && snoozeUntil > Date.now();

	const url = new URL(sender.url);
	const site = siteList.sites.find(site => site.hosts.includes(url.host));

	if (site != null) {
		const [siteOptions, regionHideStyle, widgetStyle] = await Promise.all([
			loadRegionsForSite(site.id),
			loadRegionHideStyle(),
			loadWidgetStyle(),
		]);

		let regions = site.regions
			.map((region): DesiredRegionState => {
				const selector = region.selectors.map(sanitizeSelector).join(',');
				const css = `${selector} { ${cssForType(region.type, regionHideStyle)} }`;

				const enabledPath = isEnabledPath(site, region, msg.path);
				const enabled = siteOptions.regionEnabledOverride[region.id] ?? region.default ?? true;

				return { config: region, css, enabled: enabled && !isSnoozing, active: enabledPath };
			});

		const theme = siteOptions.theme ?? 'light';

		sendMessage(sender.tab.id, {
			type: 'nfe#siteDetails',
			regions,
			token: msg.token,
			snoozeUntil: snoozeUntil ?? null,
			siteId: site.id,
			widgetStyle,
			hideQuotes,
			theme: {
				css: theme === 'light' ? themeLight : themeDark,
				id: theme,
			}
		})
	}
}

const updateSitelist = async () => {
	const currentSiteList = await loadSitelist(true);

	const siteListManifestResponse = await fetch(packageJson.nfeConfig.sitelistManifestUrl);
	const siteListManifest = (await siteListManifestResponse.json()) as Manifest;

	if (siteListManifest.buildTimestamp <= currentSiteList.buildTimestamp) {
		console.info('Sitelist already up to date')
		return;
	}

	const siteListResponse = await fetch(packageJson.nfeConfig.sitelistUrl);
	const sitelist = (await siteListResponse.json()) as SiteList;
	await saveSiteListCached(sitelist);
	console.info('fetched sitelist', sitelist);
	await reloadSiteList();
}

const reloadSiteList = async () => {
	const sl = await loadSitelist(true);
	console.log('sitelist reloaded', sl.sites);
	notifyTabsOptionsUpdated();
}

const handleMessage = async (msg: ToServiceWorkerMessage, sender: MessageSender) => {
	switch (msg.type) {
		case 'requestSiteDetails':
			return requestSiteDetails(msg, sender);
		case 'requestQuote':
			return requestQuote();
		case 'openOptionsPage':
			browser.runtime.openOptionsPage();
			break;
		case 'setQuoteEnabled':
			return await saveQuoteEnabled(msg.quoteListId, msg.id, msg.enabled);
		case 'notifyOptionsUpdated':
			notifyTabsOptionsUpdated();
			return;
		case 'enableSite': {
			const result = await enableSite(msg.siteId);
			notifyTabsOptionsUpdated();
			return result;
		}
		case 'disableSite':
			await browser.scripting.unregisterContentScripts({ ids: [msg.siteId] });

			const siteList = await loadSitelist();
			const site = siteList.sites.find(site => site.id === msg.siteId);
			if (site == null) return;

			await saveSiteEnabled(site.id, false);

			notifyTabsOptionsUpdated();
			return;
		case 'snooze':
			await saveSnoozeUntil(msg.until)

			notifyTabsOptionsUpdated();
			return;
		case 'setSiteTheme':
			return setSiteTheme(msg.siteId, msg.theme);
		case 'updateSiteList':
			return updateSitelist();
		case 'reloadSiteList':
			return reloadSiteList();
		case 'getKey': {
			await migrationPromise;
			const result = await browser.storage.local.get(msg.key);
			if (!Object.keys(result).includes(msg.key)) {
				return { isSet: false };
			}

			return { isSet: true, value: result[msg.key] };
		}
	}
}

browser.runtime.onMessage.addListener((msg: ToServiceWorkerMessage, sender, sendResponse) => {
	handleMessage(msg, sender).then(sendResponse);
	return true;
});
