import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import SatelliteReading from './SatelliteReading';

const render = (over: Partial<React.ComponentProps<typeof SatelliteReading>> = {}) =>
  renderToStaticMarkup(
    <SatelliteReading ndvi={0.25} ndmi={0.01} stage={null} onStage={() => {}} lang="bn" {...over} />
  );

describe('SatelliteReading', () => {
  it('says first that the picture covers other plots too', () => {
    const html = render();
    expect(html).toContain('প্রায় ২০০ মিটার');
    expect(html.indexOf('আশপাশের জমি')).toBeLessThan(html.indexOf('পাতলা সবুজ'));
  });

  it('asks what is in the field before saying what the reading means', () => {
    const html = render();
    expect(html).toContain('data-tone="neutral"');
    expect(html).toContain('জমিতে এখন কী অবস্থা?');
    expect(html).not.toContain('aria-pressed="true"');
  });

  it('puts the message right under the stage buttons, where the farmer just tapped', () => {
    const html = render({ stage: 'ripe' });
    expect(html.indexOf('data-tone')).toBeGreaterThan(html.lastIndexOf('aria-pressed'));
    expect(html.indexOf('data-tone')).toBeLessThan(html.indexOf('জমিতে গিয়ে যা দেখবেন'));
  });

  it('names its source', () => {
    expect(render()).toContain('উৎস: সেন্টিনেল-২ স্যাটেলাইট');
  });

  it('changes its message with the stage', () => {
    expect(render({ stage: 'young' })).toContain('data-tone="fine"');
    expect(render({ stage: 'growing' })).toContain('data-tone="look"');
    expect(render({ stage: 'growing' })).toContain('aria-pressed="true"');
  });

  it('leaves irrigation to the farmer and offers a person to call', () => {
    const html = render({ stage: 'growing' });
    expect(html).toContain('সেচ লাগবে কি না, এই ছবি থেকে বলা যায় না');
    expect(html).toContain('href="tel:16123"');
    expect(html).not.toMatch(/ইউরিয়া|অসুস্থ|জরুরি/);
  });

  it('keeps text at 14px or more and targets at 48px', () => {
    const html = render({ stage: 'growing' });
    expect(html).not.toMatch(/text-xs|text-\[1[0-3]px\]/);
    for (const button of html.match(/<(button|a) [^>]*>/g) || []) expect(button).toContain('min-h-[48px]');
  });

  it('reads in English', () => {
    expect(render({ lang: 'en', stage: 'ripe' })).not.toMatch(/[ঀ-৿]/);
  });
});
