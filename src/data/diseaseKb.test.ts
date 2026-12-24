import { describe, expect, it } from 'vitest';
import { translations } from '../utils/translations';
import { buildCropKnowledge, CROP_KNOWLEDGE } from './diseaseKb';

const all = Object.entries(CROP_KNOWLEDGE).flatMap(([crop, k]) => k.diseases.map((d) => ({ crop, d })));

/** Insect killers. They do nothing against a fungus, a bacterium or a virus. */
const INSECTICIDES = /chlorantraniliprole|cartap|imidacloprid|thiamethoxam|emamectin|cypermethrin|chlorpyrifos|ক্লোরান্ট্রানিলিপ্রল|কার্টাপ|ইমিডাক্লোপ্রিড/i;

describe('disease notes', () => {
  it('names an insect killer only for an insect', () => {
    for (const { crop, d } of all) {
      const isInsect = /borer|worm|aphid|hopper|fly$/i.test(d.disease);
      if (isInsect) continue;
      expect(`${d.managementEn} ${d.managementBn}`, `${crop} / ${d.disease}`).not.toMatch(INSECTICIDES);
    }
  });

  it('never gives two diseases of one crop the same Bangla name', () => {
    for (const [crop, k] of Object.entries(CROP_KNOWLEDGE)) {
      const names = k.diseases.flatMap((d) => [d.diseaseBn, ...(d.alsoBn ?? [])]);
      expect(new Set(names).size, crop).toBe(names.length);
    }
  });
});

describe('buildCropKnowledge', () => {
  it('has notes for every crop the picker offers', () => {
    for (const name of Object.values(translations.en.crops)) {
      expect(buildCropKnowledge(name, 'bn'), name).toContain('FIELD REFERENCE');
    }
  });

  it('sends a short list of every crop when none is chosen', () => {
    for (const none of ['', '  ', undefined as unknown as string]) {
      const text = buildCropKnowledge(none, 'bn');
      for (const { crop, d } of all) {
        expect(text).toContain(`${crop}:`);
        expect(text).toContain(d.disease);
      }
      // Symptoms only: which medicine depends on the crop, and that is not known yet.
      expect(text).not.toMatch(/Management:|carbendazim|mancozeb/i);
      expect(text.length).toBeLessThan(9000);
    }
  });
});
