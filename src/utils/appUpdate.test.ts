import { describe, expect, it, vi } from 'vitest';
import { entryScriptIn, isChunkLoadError, isNewVersionLive } from './appUpdate';

const page = (file: string) =>
  `<script async src="https://ads.example/a.js"></script><script type="module" crossorigin src="/assets/${file}"></script>`;
const serving = (body: string, status = 200) => vi.fn(async () => new Response(body, { status })) as unknown as typeof fetch;

describe('entryScriptIn', () => {
  it('finds the hashed module script only', () => {
    expect(entryScriptIn(page('index-B72fkCbc.js'))).toBe('/assets/index-B72fkCbc.js');
    expect(entryScriptIn('<script type="module" src="https://x.app/assets/index-a.js"></script>')).toBe('/assets/index-a.js');
    expect(entryScriptIn('<script type="module" src="/src/main.tsx"></script>')).toBeNull();
  });
});

describe('isNewVersionLive', () => {
  it('is true only when the live page names another script', async () => {
    expect(await isNewVersionLive('/assets/index-old.js', serving(page('index-new.js')))).toBe(true);
    expect(await isNewVersionLive('/assets/index-old.js', serving(page('index-old.js')))).toBe(false);
  });
  it('says no when unsure: dev server, error page, offline', async () => {
    expect(await isNewVersionLive(null, serving(page('index-new.js')))).toBe(false);
    expect(await isNewVersionLive('/assets/index-old.js', serving('down', 503))).toBe(false);
    expect(await isNewVersionLive('/assets/index-old.js', serving('<h1>hotel wifi</h1>'))).toBe(false);
    const offline = vi.fn(async () => { throw new TypeError('offline'); }) as unknown as typeof fetch;
    expect(await isNewVersionLive('/assets/index-old.js', offline)).toBe(false);
  });
});

describe('isChunkLoadError', () => {
  it('knows the Chrome, Firefox and Safari wording', () => {
    for (const m of [
      'Failed to fetch dynamically imported module: https://x/assets/a.js',
      'error loading dynamically imported module',
      'Importing a module script failed.',
      'Unable to preload CSS for /assets/a.css',
    ]) expect(isChunkLoadError(new TypeError(m))).toBe(true);
    expect(isChunkLoadError(new TypeError('x is undefined'))).toBe(false);
  });
});
