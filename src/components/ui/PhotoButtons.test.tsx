import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PhotoButtons from './PhotoButtons';

const render = (touch: boolean) => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: touch }) });
  return renderToStaticMarkup(<PhotoButtons lang="bn" onFiles={() => undefined} multiple />);
};
const inputs = (html: string) => html.match(/<input[^>]*>/g) ?? [];

afterEach(() => vi.unstubAllGlobals());

describe('PhotoButtons', () => {
  it('gives a phone both the camera and the gallery', () => {
    const html = render(true);
    expect(html).toContain('ছবি তুলুন');
    expect(html).toContain('গ্যালারি থেকে নিন');
    const [camera, gallery] = inputs(html);
    expect(camera).toContain('capture="environment"');
    expect(gallery).not.toContain('capture');
    expect(gallery).toContain('multiple');
  });

  it('gives a computer one button', () => {
    const html = render(false);
    expect(inputs(html)).toHaveLength(1);
    expect(html).toContain('ছবি বেছে নিন');
    expect(html).not.toContain('capture');
  });
});

const src = fileURLToPath(new URL('../../', import.meta.url));
const screens = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx$/.test(f) && !/\.test\.tsx$/.test(f));

it('is the only place that asks for a photo, so no screen offers just the gallery', () => {
  const asking = screens.filter((f) => /type="file"/.test(readFileSync(join(src, f), 'utf8'))).map((f) => f.replace(/\\/g, '/'));
  expect(asking).toEqual(['components/ui/PhotoButtons.tsx']);
});

it('lets full-screen windows cover the bottom menu: the page content has no layer of its own', () => {
  const layout = readFileSync(join(src, 'components/Layout.tsx'), 'utf8');
  const wrapper = layout.match(/className="(relative[^"]*min-h-full flex flex-col w-full max-w-7xl[^"]*)"/)?.[1];
  expect(wrapper).toBeTruthy();
  expect(wrapper).not.toMatch(/\bz-|isolate|transform|opacity/);
});
