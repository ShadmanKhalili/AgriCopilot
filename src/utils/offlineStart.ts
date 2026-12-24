import { entryScriptIn } from './appUpdate';

/**
 * Lets the app open without internet after a single visit.
 *
 * The service worker keeps each file the first time it passes through it. On
 * the very first visit it only starts after the page has loaded, so it saw none
 * of the files the page was made of. Once it is in charge, this asks for those
 * same files again (the browser answers from its own cache, so almost nothing
 * is downloaded), and keeps one copy of the page itself.
 */

/** Same names as in vite.config.ts. */
const SHELL_CACHE = 'agri-app-shell';

/** The app's own built files among a list of addresses, once each. */
export const builtFiles = (urls: readonly string[], origin: string): string[] => [
  ...new Set(urls.filter((url) => url.startsWith(`${origin}/assets/`)).map((url) => url.split(/[?#]/)[0])),
];

const inCharge = (): Promise<void> =>
  new Promise((resolve) => {
    if (navigator.serviceWorker.controller) return resolve();
    navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true });
  });

/** Call once, after the page has settled. Never throws. */
export const prepareOfflineStart = async (): Promise<void> => {
  try {
    if (!('serviceWorker' in navigator) || !('caches' in window)) return;
    await navigator.serviceWorker.ready;
    await inCharge();

    const loaded = [
      ...performance.getEntriesByType('resource').map((entry) => entry.name),
      ...Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]'), (el) => el.src),
      ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[href]'), (el) => el.href),
    ];
    for (const url of builtFiles(loaded, location.origin)) {
      if (!(await caches.match(url))) await fetch(url).catch(() => undefined);
    }

    // The page itself, only if it is the version that is running now.
    if (!(await caches.match('/', { cacheName: SHELL_CACHE }))) {
      const page = await fetch('/', { cache: 'no-store' });
      const html = await page.clone().text();
      if (page.ok && entryScriptIn(html) === entryScriptIn(document.documentElement.outerHTML)) {
        await (await caches.open(SHELL_CACHE)).put('/', page);
      }
    }

    // The farm record is the screen a farmer needs in a field with no signal.
    if (!(navigator as any).connection?.saveData) await import('../components/FarmerDossier');
  } catch (error) {
    console.warn('The app may not open without internet yet:', error);
  }
};
