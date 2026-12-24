import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { plantingRecord } from './plantingRecord';

const answers = { landType: 'High', landSize: '10', irrigation: 'Rainfed', previousCrop: '', budget: 'Medium', targetTime: 'Next Week' };
const record = plantingRecord({
  uid: 'u1', crop: 'Boro Rice', place: { latitude: 23.8, longitude: 90.4 }, answers,
  recommended: ['Boro Rice', undefined, 'Maize'], stage: 'farmer_selected', status: 'intent_registered',
});

describe('plantingRecord', () => {
  it('holds every field the database rules ask for, and no other', () => {
    const rules = readFileSync('firestore.rules', 'utf8');
    const body = rules.slice(rules.indexOf('function isValidPlantingIntent'));
    const listOf = (marker: string) => /\[([^\]]*)\]/.exec(body.slice(body.indexOf(marker)))![1].split(',').map((s) => s.trim().replace(/'/g, ''));
    const keys = Object.keys(record);
    for (const field of listOf('requiredFields =')) expect(keys).toContain(field);
    const allowed = listOf('hasOnly(');
    for (const key of keys) expect(allowed).toContain(key);
  });

  it('never sends an empty answer or a crop that is not a name', () => {
    expect(record.previousCrop).toBe('not given');
    expect(record.recommendedCrops).toEqual(['Boro Rice', 'Maize']);
  });
});
