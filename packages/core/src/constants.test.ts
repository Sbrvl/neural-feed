import { describe, expect, it } from 'vitest';
import { isDomainName } from './constants';
import { DomainSchema } from './domain';

describe('isDomainName', () => {
  it.each(['example.com', 'news.bbc.co.uk', 'xn--bcher-kva.example', 'a-b.io'])(
    'accepts %s',
    (value) => {
      expect(isDomainName(value)).toBe(true);
    },
  );

  it.each([
    'localhost',
    '192.168.1.1',
    'Example.com',
    'example.com/path',
    `${'a'.repeat(250)}.com`,
  ])('refuses %s', (value) => {
    expect(isDomainName(value)).toBe(false);
  });

  it('agrees with DomainSchema', () => {
    for (const value of ['example.com', '10.0.0.1', 'x', 'shop.example.co.uk'])
      expect(isDomainName(value)).toBe(DomainSchema.safeParse(value).success);
  });
});
