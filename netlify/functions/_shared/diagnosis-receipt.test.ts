import { describe, expect, it, vi } from 'vitest';
import { diseaseKeyFor, listDiseaseEntries } from '../../../src/utils/diseaseKey';
import { diseaseKeysIn, claimDiagnosisReceipt, saveDiagnosisReceipts } from './diagnosis-receipt.ts';
import { claimAreaPush } from './area-store.ts';

describe('diseaseKeysIn', () => {
  it('covers every key the app can match, from the English or the Bangla name', () => {
    for (const entry of listDiseaseEntries()) {
      for (const name of [entry.disease, entry.diseaseBn]) {
        const text = JSON.stringify({ disease: name });
        const key = diseaseKeyFor({ crop: entry.cropId, text });
        if (key) expect(diseaseKeysIn(text), `${entry.key} from ${name}`).toContain(key);
      }
    }
  });
  it('finds nothing in an answer that names no known disease', () => {
    expect(diseaseKeysIn('The leaf looks healthy.')).toEqual([]);
  });
});

describe('receipts', () => {
  it('writes the server time per disease, and nothing when none is named', async () => {
    const fetcher = vi.fn(async (_path: string, _init?: any) => new Response('{}'));
    await saveDiagnosisReceipts(fetcher, 'u1', 'healthy');
    expect(fetcher).not.toHaveBeenCalled();
    await saveDiagnosisReceipts(fetcher, 'u1', '{"disease":"Rice blast"}');
    const { writes } = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(writes.some((w: any) => w.update.name.endsWith('diagnosis_receipts/u1__paddy:rice-blast'))).toBe(true);
    expect(writes[0].updateTransforms[0].setToServerValue).toBe('REQUEST_TIME');
  });
  it('never throws when the write fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await saveDiagnosisReceipts(async () => { throw new Error('down'); }, 'u1', 'Rice blast');
    warn.mockRestore();
  });
  it('keeps the first three diseases of an answer that lists many', () => {
    const names = [...new Set(listDiseaseEntries().map((e) => e.disease))];
    const listed = diseaseKeysIn(names.join('. '));
    const found = new Set(listDiseaseEntries().filter((e) => listed.includes(e.key)).map((e) => e.disease));
    expect(names.length).toBeGreaterThan(10);
    expect(found.size).toBeLessThanOrEqual(3);
  });

  const now = Date.parse('2026-12-22T00:00:00Z');
  const store = (at: string, area?: string, commitStatus = 200) =>
    vi.fn(async (path: string, _init?: any) =>
      path.endsWith(':commit')
        ? new Response('{}', { status: commitStatus })
        : Response.json({ updateTime: at, fields: { at: { timestampValue: at }, ...(area ? { area: { stringValue: area } } : {}) } })
    );
  const claim = (fetcher: any, area = 'pabna__ishurdi') => claimDiagnosisReceipt(fetcher, 'u1', 'paddy:rice-blast', area, now);

  it('accepts a receipt for 14 days and refuses a missing or old one', async () => {
    expect(await claim(store('2026-12-10T00:00:00Z'))).toBe(true);
    expect(await claim(store('2026-12-01T00:00:00Z'))).toBe(false);
    expect(await claim(async () => new Response('', { status: 404 }))).toBe(false);
    await expect(claim(async () => new Response('', { status: 500 }))).rejects.toThrow();
  });

  it('proves one area only, and a retry for that area still passes', async () => {
    const fresh = store('2026-12-20T00:00:00Z');
    expect(await claim(fresh)).toBe(true);
    expect(JSON.parse(fresh.mock.calls[1][1].body).writes[0].currentDocument).toEqual({ updateTime: '2026-12-20T00:00:00Z' });
    expect(await claim(store('2026-12-20T00:00:00Z', 'pabna__ishurdi'))).toBe(true);
    expect(await claim(store('2026-12-20T00:00:00Z', 'dhaka__savar'))).toBe(false);
    // Lost the race with a parallel report.
    expect(await claim(store('2026-12-20T00:00:00Z', undefined, 409))).toBe(false);
  });
});

describe('claimAreaPush', () => {
  it('is won once: the marker must not exist yet', async () => {
    const seen: any[] = [];
    const deps = (status: number) => ({
      documentName: (p: string) => p,
      adminFetch: async (_p: string, init?: RequestInit) => {
        seen.push(JSON.parse(String(init?.body)));
        return new Response('{}', { status });
      },
    });
    expect(await claimAreaPush(deps(200), 'pabna__ishurdi', '2026-12-22')).toBe(true);
    expect(await claimAreaPush(deps(409), 'pabna__ishurdi', '2026-12-22')).toBe(false);
    expect(seen[0].writes[0].currentDocument).toEqual({ exists: false });
    expect(seen[0].writes[0].update.name).toBe('area_reporters/push__pabna__ishurdi__2026-12-22');
  });
});
