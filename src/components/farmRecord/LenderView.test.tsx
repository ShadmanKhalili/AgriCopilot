import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import LenderView from './LenderView';
import FarmRecordPrint from './FarmRecordPrint';

// index.css hides every <header> (and <nav>) in print, so a printed sheet must
// not put its title, farmer name or dates inside one.
describe('printed farm record sheets', () => {
  it('the lender view keeps its title block out of a <header>', () => {
    const html = renderToStaticMarkup(
      <LenderView
        lang="bn"
        record={{ plots: [], seasons: [] }}
        score={null}
        farmerName="রহিম"
        district="Bogura"
        upazila="Sherpur"
        onClose={() => undefined}
      />
    );
    expect(html).toContain('ঋণের জন্য হিসাব');
    expect(html).toContain('রহিম');
    expect(html).not.toMatch(/<header[\s>]/);
  });

  it('the farm record print keeps its title block out of a <header>', () => {
    const html = renderToStaticMarkup(
      <FarmRecordPrint lang="bn" record={{ plots: [], seasons: [] }} score={null} farmerName="রহিম" district="" upazila="" />
    );
    expect(html).not.toMatch(/<header[\s>]/);
  });
});
