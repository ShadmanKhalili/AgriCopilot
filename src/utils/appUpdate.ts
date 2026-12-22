/**
 * Knowing when a newer version of the app has been released.
 *
 * Each release replaces the hashed script files. A page that was opened before
 * it keeps running, but a screen it has not loaded yet no longer exists on the
 * server. So the page compares its own start script with the one in the live
 * index.html. Pure apart from `isNewVersionLive`, which makes one small request.
 */

/** The hashed start script (`/assets/index-xxxx.js`) named in an index.html, or null. */
export const entryScriptIn = (html: string): string | null => {
  for (const tag of html.match(/<script\b[^>]*>/gi) ?? []) {
    if (!/type=["']module["']/i.test(tag)) continue;
    const src = /src=["']([^"']*\/assets\/[^"']+\.js)["']/i.exec(tag);
    if (src) return src[1].replace(/^https?:\/\/[^/]+/i, '');
  }
  return null;
};

/** True when the live index.html names a different start script than this page runs. False when unsure. */
export const isNewVersionLive = async (
  running: string | null = typeof document === 'undefined' ? null : entryScriptIn(document.documentElement.outerHTML),
  fetcher: typeof fetch = fetch
): Promise<boolean> => {
  if (!running) return false; // The dev server has no hashed script.
  try {
    // Not a page navigation, so the service worker leaves it to the network.
    const response = await fetcher('/index.html', { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return false;
    const live = entryScriptIn(await response.text());
    return live !== null && live !== running;
  } catch {
    return false; // Offline.
  }
};

/** A screen's file could not be fetched (Chrome, Firefox and Safari word it differently). */
export const isChunkLoadError = (error: unknown): boolean =>
  /dynamically imported module|importing a module script failed|unable to preload css/i.test(
    String((error as Error)?.message ?? error ?? '')
  );
