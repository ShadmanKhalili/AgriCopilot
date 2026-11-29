import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ChatItem, ProposalCardState } from './assistantView';

// AnswerExtras reads the words for a card from the action service, which talks to Firestore.
// Here it is replaced by a small stand-in so the screens render without a database.
vi.mock('../../services/assistantActions', () => ({
  describeProposal: (p: { kind: string; amount?: number }) => ({
    title: p.kind === 'log_cost' ? 'সার খরচ' : 'অন্য',
    lines: ['পরিমাণ: ৳900', 'তারিখ: ২৯ নভেম্বর ২০২৬'],
  }),
  previousSowingDate: async () => null,
  previousSowingLine: (date: string) => `আগের তারিখ: ${date}`,
}));

import { ProposalCard } from './ProposalCard';
import { OpenScreenButton } from './OpenScreenButton';
import { AnswerExtras } from './AnswerExtras';
import { MessageBubble } from './ChatParts';

const cost = (over: Record<string, unknown> = {}) =>
  ({ id: 'abc123', kind: 'log_cost', seasonId: 's1', crop: 'potato', category: 'fertilizer', amount: 900, date: '2026-11-29', ...over }) as any;

const view = { title: 'সার খরচ', lines: ['পরিমাণ: ৳৯০০', 'তারিখ: ২৯ নভেম্বর ২০২৬'] };
const noop = () => {};

const render = (state: ProposalCardState, over: Partial<React.ComponentProps<typeof ProposalCard>> = {}) =>
  renderToStaticMarkup(
    <ProposalCard proposal={cost()} view={view} lang="bn" state={state} onYes={noop} onNo={noop} onOpenProfit={noop} {...over} />
  );

describe('ProposalCard', () => {
  it('shows what will be saved with a big yes and a no, and a Listen button', () => {
    const html = render({ status: 'idle' });
    expect(html).toContain('সার খরচ');
    expect(html).toContain('৳৯০০');
    expect(html).toContain('সেভ করব?');
    expect(html).toContain('হ্যাঁ, সেভ করুন');
    expect(html).toContain('>না<');
    expect(html).toContain('শুনুন');
    expect(html).toContain('role="group"');
    expect(html).toContain('data-state="idle"');
  });

  it('gives both answers a tap target of at least 48px', () => {
    const html = render({ status: 'idle' });
    expect((html.match(/min-h-\[56px\]/g) ?? []).length).toBe(2);
    expect(html).not.toMatch(/disabled=""/);
  });

  it('has an accessible name for each answer that says what it is about', () => {
    const html = render({ status: 'idle' });
    expect(html).toContain('aria-label="হ্যাঁ, সেভ করুন: সার খরচ"');
    expect(html).toContain('aria-label="না: সার খরচ"');
    expect(html).toContain('aria-labelledby=');
  });

  it('supports dark mode', () => {
    expect(render({ status: 'idle' })).toContain('dark:');
  });

  it('disables both answers while it is saving, and says so', () => {
    const html = render({ status: 'saving' });
    expect((html.match(/disabled=""/g) ?? []).length).toBe(2);
    expect(html).toContain('সেভ হচ্ছে');
    expect(html).toContain('role="status"');
  });

  it('shows a saved tick and no answers after a save', () => {
    const html = render({ status: 'saved' });
    expect(html).toContain('সেভ হয়েছে');
    expect(html).not.toContain('হ্যাঁ, সেভ করুন');
    expect(html).not.toContain('>না<');
    expect(html).not.toContain('সেভ করব?');
    expect(html).toContain('data-state="saved"');
  });

  it('says a save kept on the phone will go through when the signal returns', () => {
    const html = render({ status: 'saved', queued: true });
    expect(html).toContain('ফোনে রাখা হয়েছে, ইন্টারনেট এলে জমা হবে');
    // Not yet confirmed by the server, so it is not called saved.
    expect(html).not.toContain('সেভ হয়েছে');
  });

  it('shows no answers after a no, and says nothing was saved', () => {
    const html = render({ status: 'declined' });
    expect(html).toContain('বাদ দেওয়া হলো');
    expect(html).not.toContain('হ্যাঁ, সেভ করুন');
  });

  it('offers to try again, and a no, after an offline or other failure', () => {
    (['offline', 'error'] as const).forEach((reason) => {
      const html = render({ status: 'failed', reason });
      expect(html).toContain('role="alert"');
      expect(html).toContain('আবার চেষ্টা করুন');
      expect(html).toContain('>না<');
    });
    expect(render({ status: 'failed', reason: 'offline' })).toContain('ইন্টারনেট নেই');
  });

  it('gives the reason and a dismiss button, with no try again, after a failure that trying again cannot fix', () => {
    (['invalid', 'denied'] as const).forEach((reason) => {
      const html = render({ status: 'failed', reason });
      expect(html).toContain('role="alert"');
      expect(html).not.toContain('আবার চেষ্টা করুন');
      expect(html).not.toContain('হ্যাঁ, সেভ করুন');
      expect(html).toContain('বাদ দিন');
      expect(html).toContain('min-h-[56px]');
    });
    expect(render({ status: 'failed', reason: 'denied' }, { lang: 'en', view: { title: 'Fertiliser cost', lines: [] } })).toContain('Dismiss');
    // A closed card has nothing left to dismiss.
    expect(render({ status: 'declined' })).not.toContain('বাদ দিন');
  });

  it('keeps yes off, and says why, while the earlier sowing date is being read', () => {
    const html = render({ status: 'idle' }, { hold: { kind: 'loading' } });
    expect(html).toContain('আগের তারিখ দেখা হচ্ছে');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="হ্যাঁ/);
  });

  it('keeps yes off, and offers another read, when the earlier sowing date could not be read', () => {
    const html = render({ status: 'idle' }, { hold: { kind: 'failed', onRetry: noop } });
    expect(html).toContain('আগের তারিখ দেখা গেল না');
    expect(html).toContain('আবার চেষ্টা করুন');
    expect(html).toContain('>না<');
  });

  it('has no yes when there is no open season, and offers to open the profit screen', () => {
    const html = render({ status: 'idle' }, { proposal: cost({ seasonId: null }) });
    expect(html).toContain('কোনো চালু মৌসুম নেই');
    expect(html).toContain('লাভ-খরচ খুলুন');
    expect(html).not.toContain('হ্যাঁ, সেভ করুন');
    expect(html).toContain('না, থাক');
  });

  it('treats a season that vanished before the save the same way', () => {
    const html = render({ status: 'failed', reason: 'no_season' });
    expect(html).toContain('কোনো চালু মৌসুম নেই');
    expect(html).toContain('লাভ-খরচ খুলুন');
    expect(html).not.toContain('হ্যাঁ, সেভ করুন');
  });

  it('leaves out the profit button when it cannot be opened from here', () => {
    const html = render({ status: 'idle' }, { proposal: cost({ seasonId: null }), onOpenProfit: undefined });
    expect(html).not.toContain('লাভ-খরচ খুলুন');
    expect(html).toContain('না, থাক');
  });

  it('reads in English', () => {
    const html = render(
      { status: 'idle' },
      { lang: 'en', view: { title: 'Fertiliser cost', lines: ['Amount: ৳900'] } }
    );
    expect(html).toContain('Yes, save it');
    expect(html).toContain('Save this?');
    expect(html).toContain('Listen');
    // The taka sign is a Bangla-block character; everything else is English.
    expect(html.replace(/৳/g, '')).not.toMatch(/[ঀ-৿]/);
  });
});

describe('OpenScreenButton', () => {
  it('shows a labelled button of at least 48px for each screen', () => {
    const cases: [any, string][] = [
      [{ screen: 'crop_doctor_camera' }, 'ফসলের ছবি তুলুন'],
      [{ screen: 'dose_calculator' }, 'ডোজ'],
      [{ screen: 'profit' }, 'লাভ-খরচ খুলুন'],
      [{ screen: 'gov_schemes' }, 'সরকারি সুবিধা দেখুন'],
      [{ screen: 'weather' }, 'আবহাওয়া দেখুন'],
      [{ screen: 'expert_request', seed: {} }, 'বিশেষজ্ঞকে জিজ্ঞাসা করুন'],
    ];
    cases.forEach(([screen, label]) => {
      const html = renderToStaticMarkup(<OpenScreenButton screen={screen} lang="bn" onOpen={noop} />);
      expect(html).toContain(label);
      expect(html).toContain('min-h-[48px]');
      expect(html).toContain('<button');
    });
  });

  it('reads in English', () => {
    const html = renderToStaticMarkup(<OpenScreenButton screen={{ screen: 'weather' }} lang="en" onOpen={noop} />);
    expect(html).toContain('See the weather');
  });
});

describe('AnswerExtras', () => {
  const idle = () => ({ status: 'idle' }) as ProposalCardState;

  it('shows a card for each proposal, then a button for each screen', () => {
    const html = renderToStaticMarkup(
      <AnswerExtras
        proposals={[cost({ id: 'aaaaaa' }), cost({ id: 'bbbbbb' })]}
        openScreens={[{ screen: 'weather' }]}
        lang="bn"
        stateOf={idle}
        onAnswer={noop}
        onOpenScreen={noop}
      />
    );
    expect((html.match(/role="group"/g) ?? []).length).toBe(2);
    expect(html).toContain('আবহাওয়া দেখুন');
    expect(html.indexOf('role="group"')).toBeLessThan(html.indexOf('আবহাওয়া দেখুন'));
  });

  it('writes the digits of a card in Bangla numerals', () => {
    const html = renderToStaticMarkup(
      <AnswerExtras proposals={[cost()]} openScreens={[]} lang="bn" stateOf={idle} onAnswer={noop} onOpenScreen={noop} />
    );
    expect(html).toContain('৳৯০০');
    expect(html).not.toContain('৳900');
  });

  it('shows each card in its own state', () => {
    const html = renderToStaticMarkup(
      <AnswerExtras
        proposals={[cost({ id: 'aaaaaa' }), cost({ id: 'bbbbbb' })]}
        openScreens={[]}
        lang="bn"
        stateOf={(id) => (id === 'aaaaaa' ? { status: 'saved' } : { status: 'idle' })}
        onAnswer={noop}
        onOpenScreen={noop}
      />
    );
    expect(html).toContain('data-state="saved"');
    expect(html).toContain('data-state="idle"');
  });

  const sowing = (over: Record<string, unknown> = {}) =>
    ({ id: 'sow123', kind: 'set_sowing_date', seasonId: 's1', crop: 'potato', sowingDate: '2026-11-20', ...over }) as any;

  it('holds a sowing-date card until the date it would replace has been read (no yes before)', () => {
    const html = renderToStaticMarkup(
      <AnswerExtras uid="u1" proposals={[sowing()]} openScreens={[]} lang="bn" stateOf={idle} onAnswer={noop} onOpenScreen={noop} />
    );
    expect(html).toContain('আগের তারিখ দেখা হচ্ছে');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="হ্যাঁ/);
  });

  it('does not hold a card that saves no date, a sowing card with no season, or one already answered', () => {
    const html = renderToStaticMarkup(
      <AnswerExtras uid="u1" proposals={[cost({ id: 'aaaaaa' })]} openScreens={[]} lang="bn" stateOf={idle} onAnswer={noop} onOpenScreen={noop} />
    );
    expect(html).not.toContain('আগের তারিখ দেখা হচ্ছে');
    const noSeason = renderToStaticMarkup(
      <AnswerExtras uid="u1" proposals={[sowing({ seasonId: null })]} openScreens={[]} lang="bn" stateOf={idle} onAnswer={noop} onOpenScreen={noop} />
    );
    expect(noSeason).not.toContain('আগের তারিখ দেখা হচ্ছে');
    const saved = renderToStaticMarkup(
      <AnswerExtras uid="u1" proposals={[sowing()]} openScreens={[]} lang="bn" stateOf={() => ({ status: 'saved' })} onAnswer={noop} onOpenScreen={noop} />
    );
    expect(saved).not.toContain('আগের তারিখ দেখা হচ্ছে');
  });

  it('shows nothing when there is nothing to offer', () => {
    const html = renderToStaticMarkup(
      <AnswerExtras proposals={[]} openScreens={[]} lang="bn" stateOf={idle} onAnswer={noop} onOpenScreen={noop} />
    );
    expect(html).toBe('');
  });
});

describe('MessageBubble extras', () => {
  const answer: ChatItem = { key: 'k', role: 'assistant', text: 'আলুর মৌসুমে সার খরচ হিসেবে ৳৯০০ লিখব?', channel: 'text', createdAt: null, saved: true };

  it('shows the extras under an assistant answer', () => {
    const html = renderToStaticMarkup(<MessageBubble item={answer} lang="bn" extras={<p>EXTRAS-HERE</p>} />);
    expect(html).toContain('EXTRAS-HERE');
    expect(html.indexOf('আলুর মৌসুমে')).toBeLessThan(html.indexOf('EXTRAS-HERE'));
  });

  it('shows nothing extra under the farmer\'s own message', () => {
    const html = renderToStaticMarkup(<MessageBubble item={{ ...answer, role: 'user' }} lang="bn" extras={<p>EXTRAS-HERE</p>} />);
    expect(html).not.toContain('EXTRAS-HERE');
  });
});
