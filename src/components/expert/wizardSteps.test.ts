import { describe, expect, it } from 'vitest';
import { WIZARD_QUESTIONS, wizardSteps } from './wizardSteps';

describe('wizardSteps', () => {
  it('asks for the place only when the profile has none', () => {
    expect(wizardSteps(true, 'topic')).toContain('place');
    expect(wizardSteps(false, 'topic')).not.toContain('place');
  });

  it('keeps the place screen while the farmer is on it', () => {
    expect(wizardSteps(false, 'place')).toContain('place');
  });

  it('has a question in both languages for every screen, with consent before the expert', () => {
    const steps = wizardSteps(true, 'topic');
    for (const step of steps) expect(WIZARD_QUESTIONS[step].bn && WIZARD_QUESTIONS[step].en).toBeTruthy();
    expect(steps.slice(-2)).toEqual(['consent', 'expert']);
  });
});
