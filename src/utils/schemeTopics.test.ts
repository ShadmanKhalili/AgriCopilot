import { describe, expect, it } from 'vitest';
import { onePerTopic, schemeTopic } from './schemeTopics';

const list = (...titles: string[]) => titles.map((en, i) => ({ id: `s${i}`, title: { en } }));
const titles = (schemes: { title: { en: string } }[]) => schemes.map((s) => s.title.en);

describe('onePerTopic', () => {
  it('shows a scheme once however many names the search gave it', () => {
    const all = list(
      'National Agricultural Mechanization Subsidy Programme',
      'National Agricultural Mechanization Scheme 2026',
      'Agricultural Machinery Subsidy',
      'Bangladesh Bank Special Agricultural Credit for Crop Diversification 2026',
      'Concessional Agricultural Loan for Crop Diversification 2026'
    );
    expect(titles(onePerTopic(all, new Set(['s2'])))).toEqual([
      'Agricultural Machinery Subsidy',
      'Bangladesh Bank Special Agricultural Credit for Crop Diversification 2026',
    ]);
  });

  it('keeps a subsidy, a service and a loan about the same thing apart, and two banks', () => {
    const all = list(
      'Irrigation Subsidy',
      'Irrigation Scheme Service',
      'Agricultural Machinery Subsidy',
      'Agricultural Machinery Loan',
      'Krishi Bank Agricultural Credit',
      'Bangladesh Bank Agricultural Credit'
    );
    expect(onePerTopic(all, new Set())).toHaveLength(all.length);
  });

  it('keeps schemes about different things apart', () => {
    const all = list(
      'Easy-Term Agricultural Credit at 4% Concessional Interest Rate',
      'Rebate on Agricultural Loans for Small and Marginal Farmers',
      'Small Agri-Loan Waiver',
      'Bangladesh Bank Special Agricultural Credit for Crops and Greenhouses 2026',
      'Bangladesh Bank Special Agricultural Credit for Crop Diversification 2026',
      'Fertilizer Price Subsidy',
      'Agricultural Subsidy on Fertilizer and Electricity',
      'Smart Card Based Fertilizer and Seed Subsidy 2026',
      'Agricultural Input Assistance Card and Fertilizer Subsidy',
      'Disaster Recovery Seed Support',
      'Krishi Call Centre (16123)',
      'Irrigation Scheme Service',
      'Government Paddy/Rice Procurement',
      "Farmers' Card"
    );
    expect(onePerTopic(all, new Set())).toHaveLength(all.length);
  });

  it('knows the same helpline and the same paddy buying under another spelling', () => {
    expect(schemeTopic('Krishi Call Center 16123')).toBe(schemeTopic('Krishi Call Centre (16123)'));
    expect(schemeTopic('Paddy Procurement')).toBe(schemeTopic('Government Paddy/Rice Procurement'));
  });
});
