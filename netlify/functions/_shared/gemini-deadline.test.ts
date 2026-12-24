import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GEMINI_MIN_DEADLINE_MS, geminiDeadlineMs } from './gemini-deadline.ts';

describe('geminiDeadlineMs', () => {
  it('never tells Google less than the 10 seconds it accepts', () => {
    expect(geminiDeadlineMs(4_200)).toBe(10_000);
    expect(geminiDeadlineMs(1)).toBe(GEMINI_MIN_DEADLINE_MS);
    expect(geminiDeadlineMs(-5)).toBe(GEMINI_MIN_DEADLINE_MS);
    expect(geminiDeadlineMs(Number.NaN)).toBe(GEMINI_MIN_DEADLINE_MS);
  });

  it('keeps a longer limit', () => {
    expect(geminiDeadlineMs(17_400.2)).toBe(17_401);
  });
});

/**
 * A short limit fails only on the live site, where Google answers. So every
 * place that sets one is checked here: it must go through `geminiDeadlineMs`,
 * and the file must also end the call itself with an abort signal.
 */
describe('every Gemini call on the server', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => ({ name, source: readFileSync(join(root, name), 'utf8') }))
    .filter(({ source }) => /new GoogleGenAI\(/.test(source) && /httpOptions:\s*\{\s*timeout:/.test(source));

  it('is found by this test', () => {
    expect(files.map((f) => f.name).sort()).toEqual([
      'ai-proxy.ts',
      'assistant.ts',
      'briefing-daily.ts',
      'live-summary.ts',
    ]);
  });

  it.each(files)('$name gives Google at least 10 seconds and stops on its own limit', ({ source }) => {
    const limits = source.match(/httpOptions:\s*\{\s*timeout:[^}]*\}/g) ?? [];
    expect(limits.length).toBeGreaterThan(0);
    for (const limit of limits) expect(limit).toContain('geminiDeadlineMs(');
    expect(source).toContain('abortSignal');
  });
});
