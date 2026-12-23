import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Set by Vite, Node or Netlify, never by hand. */
const BUILT_IN = new Set(['DEV', 'PROD', 'MODE', 'SSR', 'BASE_URL', 'NODE_ENV', 'SITE_ID']);

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

describe('.env.example', () => {
  const code = [...sources('src'), ...sources('netlify/functions'), 'server.ts', 'vite.config.ts']
    .map((path) => readFileSync(path, 'utf8'))
    .join('\n');
  const example = readFileSync('.env.example', 'utf8');
  /** Optional settings are listed as `# NAME=`. */
  const listed = [...example.matchAll(/^(?:# )?([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]);

  it('lists every setting the code reads', () => {
    const used = new Set([...code.matchAll(/(?:process|import\.meta)\.env\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]));
    expect([...used].filter((name) => !BUILT_IN.has(name) && !listed.includes(name))).toEqual([]);
  });
  it('lists nothing the code no longer reads, and nothing twice', () => {
    expect(listed.filter((name) => !new RegExp(`\\b${name}\\b`).test(code))).toEqual([]);
    expect(new Set(listed).size).toBe(listed.length);
  });
  // AI Studio asks the owner for every name that is not commented out.
  it('leaves only the main keys uncommented', () => {
    expect([...example.matchAll(/^([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1])).toEqual([
      'GEMINI_API_KEY',
      'SENTINEL_HUB_CLIENT_ID',
      'SENTINEL_HUB_CLIENT_SECRET',
      'GOOGLE_MAPS_API_KEY',
      'VITE_GOOGLE_MAPS_API_KEY',
      'VITE_ENABLE_ADS',
    ]);
  });
});
