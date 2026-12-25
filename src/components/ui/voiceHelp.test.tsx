import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() => ({ custom: vi.fn(), dismiss: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: toast }));

import { stopSpeaking, SILENT_AFTER_MS } from '../../utils/speech';
import { VoiceHelp, speakOrHelp } from './voiceHelp';

let said: any[];
const phone = (voices: Array<{ lang: string }>) => {
  said = [];
  vi.stubGlobal('window', {
    speechSynthesis: { getVoices: () => voices, cancel: vi.fn(), speak: (u: any) => said.push(u), addEventListener: vi.fn(), removeEventListener: vi.fn() },
  });
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
};
const shown = () => toast.custom.mock.calls.map(([element]) => (element as React.ReactElement<{ trouble: string }>).props.trouble);

beforeEach(() => {
  vi.useFakeTimers();
  toast.custom.mockClear();
  toast.dismiss.mockClear();
});
afterEach(() => {
  stopSpeaking();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('VoiceHelp', () => {
  it('offers the call centre as a button, in both languages', () => {
    for (const lang of ['bn', 'en'] as const) {
      for (const trouble of ['no-voice', 'no-sound'] as const) {
        const html = renderToStaticMarkup(<VoiceHelp trouble={trouble} lang={lang} onClose={() => undefined} />);
        expect(html).toContain('href="tel:16123"');
        expect(html).toContain('role="alert"');
      }
    }
  });
});

describe('speakOrHelp', () => {
  it('shows help on a phone with no Bangla voice', async () => {
    phone([{ lang: 'en-US' }]);
    expect(await speakOrHelp('ধান', 'bn')).toBe('no-voice');
    expect(shown()).toEqual(['no-voice']);
  });

  it('shows help when the phone stays silent, and takes it away if the voice begins late', async () => {
    phone([{ lang: 'bn-BD' }]);
    const onHeard = vi.fn();
    expect(await speakOrHelp('ধান', 'bn', { onHeard })).toBe('started');
    expect(shown()).toEqual([]);
    toast.dismiss.mockClear();
    vi.advanceTimersByTime(SILENT_AFTER_MS);
    expect(shown()).toEqual(['no-sound']);
    expect(onHeard).toHaveBeenLastCalledWith(false);
    said[0].onstart();
    expect(toast.dismiss).toHaveBeenCalledTimes(1);
    expect(onHeard).toHaveBeenLastCalledWith(true);
  });

  it('shows nothing when the browser only wants a tap first', async () => {
    phone([{ lang: 'bn-BD' }]);
    const onHeard = vi.fn();
    await speakOrHelp('ধান', 'bn', { onHeard, tapped: false });
    said[0].onerror({ error: 'not-allowed' });
    expect(shown()).toEqual([]);
    expect(onHeard).toHaveBeenLastCalledWith(false);
  });

  it('shows the help once a visit when the app speaks by itself, but on every tap', async () => {
    phone([{ lang: 'en-US' }]);
    await speakOrHelp('এক', 'bn', { tapped: false });
    await speakOrHelp('দুই', 'bn', { tapped: false });
    expect(shown()).toHaveLength(1);
    await speakOrHelp('তিন', 'bn');
    await speakOrHelp('চার', 'bn');
    expect(shown()).toHaveLength(3);
  });
});
