import { describe, expect, it } from 'vitest';
import { taskListSpeech } from './taskListView';

describe('taskListSpeech', () => {
  it('reads the weather warning before the task detail', () => {
    const text = taskListSpeech([{ when: 'আজ', title: 'সার দিন', detail: 'ইউরিয়া', warning: 'আজ সার দেবেন না' }], 'bn');
    expect(text).toBe('আজ: সার দিন। আজ সার দেবেন না। ইউরিয়া।');
  });

  it('skips empty parts and keeps existing full stops', () => {
    expect(taskListSpeech([{ when: 'Today', title: 'Check the crop.', detail: '', warning: '' }], 'en')).toBe('Today: Check the crop.');
    expect(taskListSpeech([], 'en')).toBe('');
  });
});
