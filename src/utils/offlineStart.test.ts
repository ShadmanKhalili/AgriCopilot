import { describe, expect, it } from 'vitest';
import { builtFiles } from './offlineStart';

describe('builtFiles', () => {
  it('keeps only the app’s own built files, once each', () => {
    expect(
      builtFiles(
        [
          'https://app.test/assets/index-AbCd1234.js',
          'https://app.test/assets/index-AbCd1234.js?v=1',
          'https://app.test/assets/style-AbCd1234.css',
          'https://app.test/api/daily-forecast',
          'https://other.test/assets/index-AbCd1234.js',
        ],
        'https://app.test'
      )
    ).toEqual(['https://app.test/assets/index-AbCd1234.js', 'https://app.test/assets/style-AbCd1234.css']);
  });
});
