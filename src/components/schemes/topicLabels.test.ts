import { describe, expect, it } from 'vitest';
import { topicLabel, topicsOf } from './topicLabels';
import { CURRENT_PDF_SCHEMES } from '../../data/seedSchemes';

describe('scheme topics', () => {
  it('shows only topics with a Bangla name, each once', () => {
    expect(topicsOf(['Seeds', 'Inputs', 'Support', 'Climate', 'Tools', 'Machinery'])).toEqual(['Inputs', 'Machinery']);
    expect(topicsOf(undefined)).toEqual([]);
  });

  it('gives every checked scheme at least one topic, and every label is different', () => {
    const topics = new Set<string>();
    for (const scheme of CURRENT_PDF_SCHEMES) {
      const own = topicsOf((scheme as { tags?: string[] }).tags);
      expect(own.length, scheme.id).toBeGreaterThan(0);
      own.forEach((t) => topics.add(t));
    }
    const labels = [...topics].map((t) => topicLabel(t, true));
    expect(new Set(labels).size).toBe(labels.length);
    labels.forEach((label) => expect(label).not.toMatch(/[a-z]/i));
  });
});
