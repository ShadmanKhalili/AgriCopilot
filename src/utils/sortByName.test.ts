import { describe, expect, it } from 'vitest';
import { sortByName } from './sortByName';

const items = [
  { name: 'Bogura', bn_name: 'বগুড়া' },
  { name: 'Dhaka', bn_name: 'ঢাকা' },
  { name: 'Comilla', bn_name: 'কুমিল্লা' },
  { name: 'Rangpur', bn_name: 'রংপুর' },
];

describe('sortByName', () => {
  it('sorts by Bangla name in bn', () => {
    expect(sortByName(items, 'bn').map((i) => i.bn_name)).toEqual(['কুমিল্লা', 'ঢাকা', 'বগুড়া', 'রংপুর']);
  });
  it('sorts by English name in en and does not mutate', () => {
    expect(sortByName(items, 'en').map((i) => i.name)).toEqual(['Bogura', 'Comilla', 'Dhaka', 'Rangpur']);
    expect(items[0].name).toBe('Bogura');
  });
});
