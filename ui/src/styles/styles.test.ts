import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const SHEETS = ['tokens.css', 'base.css', 'components.css', 'layout.css'];

describe('styles', () => {
  // light-dark() needs WebKit 17.5; the Mac app's WKWebView on macOS 11 is older.
  it.each(SHEETS)('%s does not use light-dark()', (sheet) => {
    expect(withoutComments(read(sheet))).not.toContain('light-dark(');
  });

  it('gives every dark colour a light default, the same in both dark blocks', () => {
    const tokens = withoutComments(read('tokens.css'));
    // The selector's last block: the first one only sets color-scheme.
    const block = (selector: string) => {
      const start = tokens.lastIndexOf(selector);
      const body = tokens.slice(start, tokens.indexOf('}', start));
      return [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]);
    };
    const explicit = block(":root[data-theme='dark'] {\n");
    const system = block(":root:not([data-theme='light'])");
    expect(explicit.length).toBeGreaterThan(40);
    expect(system).toEqual(explicit);
    const light = tokens.slice(0, tokens.lastIndexOf(":root[data-theme='dark'] {\n"));
    for (const [name] of explicit) expect(light).toContain(`${name ?? ''}:`);
  });
});
