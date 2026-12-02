import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { LiveCard } from '../../hooks/liveToolsController';

// The words for a card come from the action service, which talks to Firestore; a small stand-in is used here.
vi.mock('../../services/assistantActions', () => ({
  describeProposal: (p: { kind: string }) => ({
    title: p.kind === 'add_reminder' ? 'মনে করিয়ে দেওয়া' : 'সার খরচ',
    lines: ['তারিখ: ৪ ডিসেম্বর ২০২৬'],
  }),
  previousSowingDate: async () => null,
  previousSowingLine: (date: string) => `আগের তারিখ: ${date}`,
  executeProposal: async () => ({ ok: true, savedId: 'x' }),
  lateFailureMessage: () => 'late',
  proposalToolCall: () => ({ name: 'propose_add_reminder', status: 'done' }),
  resultMessage: () => 'ok',
}));
vi.mock('../../services/liveSummary', () => ({ appendLiveAssistantMessage: vi.fn() }));

import { LiveActionCards } from './LiveActionCards';

const reminder = { id: 'rem0001', kind: 'add_reminder', title: 'আবার দেখুন', dueDate: '2026-12-04' } as any;
const cost = { id: 'cost001', kind: 'log_cost', seasonId: 's1', crop: 'potato', category: 'fertilizer', amount: 900, date: '2026-11-29' } as any;

const proposalCard = (proposal: any): LiveCard => ({ id: proposal.id, kind: 'proposal', proposal });
const screenCard = (screen: any): LiveCard => ({ id: `screen_${screen.screen}`, kind: 'screen', screen });
const noop = () => {};

const render = (cards: LiveCard[], over: Partial<React.ComponentProps<typeof LiveActionCards>> = {}) =>
  renderToStaticMarkup(
    <LiveActionCards uid="u1" lang="bn" cards={cards} onDismiss={noop} onOpenScreen={noop} {...over} />,
  );

describe('LiveActionCards', () => {
  it('draws nothing when there are no cards', () => {
    expect(render([])).toBe('');
  });

  it('shows the same yes/no card as the conversation, with the big "হ্যাঁ" and "না" buttons', () => {
    const html = render([proposalCard(reminder)]);
    expect(html).toContain('role="group"');
    expect(html).toContain('মনে করিয়ে দেওয়া');
    expect(html).toContain('সেভ করব?');
    expect(html).toContain('হ্যাঁ, সেভ করুন');
    expect(html).toContain('>না<');
    expect(html).toContain('data-state="idle"');
    // 56 px answers (the card's own), well over 48.
    expect((html.match(/min-h-\[56px\]/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('puts each card on a solid background so it reads over the video, in light and dark', () => {
    const html = render([proposalCard(reminder)]);
    expect(html).toContain('bg-white');
    expect(html).toContain('dark:bg-[#0a1a11]');
    expect(html).toMatch(/shadow-2xl/);
  });

  it('has a close button of 48 px with a Bangla label', () => {
    const html = render([proposalCard(reminder)]);
    expect(html).toContain('aria-label="কার্ডটি বন্ধ করুন"');
    expect(html).toContain('h-12 w-12');
  });

  it('shows a button for a screen to open, with the screen\'s own label', () => {
    const html = render([screenCard({ screen: 'weather' })]);
    expect(html).toContain('আবহাওয়া দেখুন');
    expect(html).toContain('এই স্ক্রিনটি খুলতে পারেন');
    expect(html).toContain('min-h-[48px]');
    expect(html).toContain('aria-label="কার্ডটি বন্ধ করুন"');
  });

  it('shows at most three cards', () => {
    const html = render([
      proposalCard(reminder),
      proposalCard(cost),
      screenCard({ screen: 'weather' }),
      screenCard({ screen: 'gov_schemes' }),
    ]);
    expect((html.match(/data-live-card=/g) ?? []).length).toBe(3);
    expect(html).not.toContain('সরকারি সুবিধা দেখুন');
  });

  it('the wrapper never takes a tap itself, so a stop button beside it stays usable', () => {
    const html = render([proposalCard(reminder)]);
    expect(html).toMatch(/class="pointer-events-none [^"]*"/);
    expect(html).toContain('pointer-events-auto');
  });

  it('is placed where the parent says; the default sits at the top', () => {
    expect(render([proposalCard(reminder)])).toContain('absolute inset-x-0 top-16 z-40 px-3');
    const placed = render([proposalCard(reminder)], { className: 'absolute inset-x-0 bottom-28 z-40 px-3' });
    expect(placed).toContain('bottom-28');
    expect(placed).not.toContain('top-16');
  });

  it('fits a 375 px screen: the list is one column no wider than the screen and scrolls when tall', () => {
    const html = render([proposalCard(reminder)]);
    expect(html).toContain('max-w-md');
    expect(html).toContain('w-full');
    expect(html).toContain('max-h-[60dvh]');
    expect(html).toContain('overflow-y-auto');
  });

  it('announces new cards politely and is a labelled region', () => {
    const html = render([proposalCard(reminder)]);
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-label="লাইভ কার্ড"');
  });

  it('speaks English for an English farmer', () => {
    const html = render([screenCard({ screen: 'weather' })], { lang: 'en' });
    expect(html).toContain('See the weather');
    expect(html).toContain('aria-label="Close this card"');
  });
});
