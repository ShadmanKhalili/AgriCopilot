import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SILENT_AFTER_MS, canListen, canSpeak, hasVoiceForLang, plainSpeechText, speakChecked, speakWithBrowser, startListening, stopSpeaking } from './speech';

describe('plainSpeechText', () => {
  it('removes markdown marks so they are not read out', () => {
    expect(plainSpeechText('## Blast\n- **Spray** in the `evening`')).toBe('Blast Spray in the evening');
  });

  it('keeps the words of a link and drops its address', () => {
    expect(plainSpeechText('Call [the helpline](tel:16123) now')).toBe('Call the helpline now');
  });

  it('keeps Bangla text and hyphens inside words', () => {
    expect(plainSpeechText('**ধানের ব্লাস্ট** রোগ, ১০-১২ দিন')).toBe('ধানের ব্লাস্ট রোগ, ১০-১২ দিন');
  });

  it('returns an empty string for nothing', () => {
    expect(plainSpeechText('')).toBe('');
    expect(plainSpeechText(undefined as unknown as string)).toBe('');
  });
});

describe('without a browser', () => {
  it('reports that it cannot speak or listen instead of throwing', () => {
    expect(canSpeak()).toBe(false);
    expect(canListen()).toBe(false);
    expect(speakWithBrowser('hello', 'en')).toBe(false);
    expect(startListening('bn', { onResult: () => undefined })).toBeNull();
  });
});

describe('hasVoiceForLang', () => {
  it('finds a Bangla voice by its language tag', () => {
    expect(hasVoiceForLang([{ lang: 'en-US' }, { lang: 'bn-BD' }], 'bn')).toBe(true);
    expect(hasVoiceForLang([{ lang: 'bn_IN' }], 'bn')).toBe(true);
    expect(hasVoiceForLang([{ lang: 'BN-bd' }], 'bn')).toBe(true);
  });

  it('says no when only other languages are installed', () => {
    expect(hasVoiceForLang([{ lang: 'en-US' }, { lang: 'hi-IN' }], 'bn')).toBe(false);
    expect(hasVoiceForLang([], 'bn')).toBe(false);
    expect(hasVoiceForLang([{}], 'bn')).toBe(false);
  });

  it('does not check English', () => {
    expect(hasVoiceForLang([], 'en')).toBe(true);
  });
});

describe('speakChecked with a fake speech engine', () => {
  const install = (voices: Array<{ lang: string }>) => {
    const speak = vi.fn();
    const synth = {
      getVoices: () => voices,
      cancel: vi.fn(),
      speak,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal('window', { speechSynthesis: synth });
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
    return speak;
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('speaks Bangla when a Bangla voice is installed', async () => {
    const speak = install([{ lang: 'bn-BD' }]);
    expect(await speakChecked('ধান', 'bn')).toBe('started');
    expect(speak).toHaveBeenCalledTimes(1);
  });

  it('does not read Bangla with an English voice', async () => {
    const speak = install([{ lang: 'en-US' }]);
    expect(await speakChecked('ধান', 'bn')).toBe('no-voice');
    expect(speak).not.toHaveBeenCalled();
    expect(speakWithBrowser('ধান', 'bn')).toBe(false);
  });

  it('still speaks English with only an English voice', async () => {
    const speak = install([{ lang: 'en-US' }]);
    expect(await speakChecked('rice', 'en')).toBe('started');
    expect(speak).toHaveBeenCalledTimes(1);
  });
});

describe('noticing that nothing is heard', () => {
  let said: any[];
  beforeEach(() => {
    vi.useFakeTimers();
    said = [];
    vi.stubGlobal('window', {
      speechSynthesis: { getVoices: () => [{ lang: 'bn-BD' }], cancel: vi.fn(), speak: (u: any) => said.push(u), addEventListener: vi.fn(), removeEventListener: vi.fn() },
    });
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  });
  afterEach(() => {
    stopSpeaking();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const speak = (text = 'ধান') => {
    const seen = { onProblem: vi.fn(), onEnd: vi.fn(), onStart: vi.fn() };
    expect(speakWithBrowser(text, 'bn', seen)).toBe(true);
    return { ...seen, utterance: said[said.length - 1] };
  };

  it('says so when no sound has begun in time, and lets a slow voice still begin', () => {
    const { onProblem, onStart, utterance } = speak();
    vi.advanceTimersByTime(SILENT_AFTER_MS - 1);
    expect(onProblem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onProblem).toHaveBeenCalledWith('silent');
    utterance.onstart();
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('says nothing when the voice began', () => {
    const { onProblem, onEnd, utterance } = speak();
    utterance.onstart();
    vi.advanceTimersByTime(60000);
    utterance.onend();
    expect(onProblem).not.toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('says so when the phone "finishes" at once without beginning', () => {
    const { onProblem, onEnd, utterance } = speak();
    vi.advanceTimersByTime(20);
    utterance.onend();
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onProblem).toHaveBeenCalledWith('silent');
  });

  it('tells a broken voice from a browser that wants a tap first', () => {
    const broken = speak();
    broken.utterance.onerror({ error: 'synthesis-failed' });
    expect(broken.onProblem).toHaveBeenCalledWith('failed');
    const blocked = speak();
    blocked.utterance.onerror({ error: 'not-allowed' });
    expect(blocked.onProblem).toHaveBeenCalledWith('blocked');
  });

  it('is quiet when the farmer stops it, or another text takes over', () => {
    const stopped = speak();
    stopSpeaking();
    stopped.utterance.onerror({ error: 'canceled' });
    const first = speak('এক');
    const second = speak('দুই');
    first.utterance.onerror({ error: 'interrupted' });
    second.utterance.onstart();
    vi.advanceTimersByTime(60000);
    [stopped, first, second].forEach(({ onProblem }) => expect(onProblem).not.toHaveBeenCalled());
    expect(first.onEnd).toHaveBeenCalledTimes(1);
  });

  it('sends prices to the voice as words', () => {
    expect(speak('**টমেটো** ৳৮০–৯০/কেজি').utterance.text).toBe('টমেটো প্রতি কেজি ৮০ থেকে ৯০ টাকা');
  });
});

describe('startListening with a fake recogniser', () => {
  let instance: any;
  class FakeRecognition {
    interimResults = true;
    started = false;
    onresult: ((e: any) => void) | null = null;
    onend: (() => void) | null = null;
    onerror: ((e: any) => void) | null = null;
    constructor() {
      instance = this;
    }
    start() {
      this.started = true;
    }
    stop() {}
  }

  const heard = (transcript: string, isFinal: boolean) => ({ results: [Object.assign([{ transcript }], { isFinal })] });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps interim results off and delivers the phrase as before when no interim handler is given', () => {
    vi.stubGlobal('window', { SpeechRecognition: FakeRecognition });
    const onResult = vi.fn();
    expect(startListening('bn', { onResult })).toBeTypeOf('function');
    expect(instance.interimResults).toBe(false);
    instance.onresult(heard(' আলুর দাম ', true));
    expect(onResult).toHaveBeenCalledWith('আলুর দাম');
  });

  it('sends unfinished text to onInterim only, and the finished phrase to onResult', () => {
    vi.stubGlobal('window', { SpeechRecognition: FakeRecognition });
    const onResult = vi.fn();
    const onInterim = vi.fn();
    startListening('en', { onResult, onInterim });
    expect(instance.interimResults).toBe(true);
    instance.onresult(heard('can I', false));
    instance.onresult(heard('can I spray', false));
    expect(onInterim.mock.calls).toEqual([['can I'], ['can I spray']]);
    expect(onResult).not.toHaveBeenCalled();
    instance.onresult(heard('can I spray today', true));
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith('can I spray today');
    expect(onInterim).toHaveBeenCalledTimes(2);
  });
});
