import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TAB_IDS } from '../../nav/tabs';
import { EXPENSE_CATEGORIES } from '../../utils/seasonMath';

// A missing file would leave a farmer who cannot read with an empty square.
const names = [...TAB_IDS, 'all', ...EXPENSE_CATEGORIES.map((c) => `cost-${c}`)];

describe('pictures', () => {
  it.each(names)('has a drawing for %s', (name) => {
    const svg = readFileSync(join(process.cwd(), 'public', 'pictures', `${name}.svg`), 'utf8');
    expect(svg).toContain('viewBox="0 0 64 64"');
  });
});
