import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PLATFORM_DOMAINS } from './constants';
import { PLATFORMS } from './domain';
import { isRegistrableDomain, PLATFORM_ORIGINS, platformForHost, registrableDomain } from './hosts';

describe('registrableDomain', () => {
  it('keeps the registrable part of a host', () => {
    expect(registrableDomain('www.example.com')).toBe('example.com');
    expect(registrableDomain('acme-secret-project.slack.com')).toBe('slack.com');
    expect(registrableDomain('news.bbc.co.uk')).toBe('bbc.co.uk');
    expect(registrableDomain('BBC.co.uk.')).toBe('bbc.co.uk');
    expect(registrableDomain('example.com')).toBe('example.com');
  });

  it.each([
    ['someone.github.io', 'someone.github.io'],
    ['docs.someone.github.io', 'someone.github.io'],
    ['my-app.vercel.app', 'my-app.vercel.app'],
    ['shop.example.co.jp', 'example.co.jp'],
    ['a.b.c.example.com.au', 'example.com.au'],
    ['www.city.kawasaki.jp', 'city.kawasaki.jp'], // exception rule !city.kawasaki.jp
    ['foo.bar.kawasaki.jp', 'foo.bar.kawasaki.jp'], // wildcard rule *.kawasaki.jp
    ['xn--bcher-kva.de', 'xn--bcher-kva.de'],
    ['www.example.xn--p1ai', 'example.xn--p1ai'], // IDN suffix, stored as punycode
    ['www.example.unknowntld', 'example.unknowntld'], // default rule *
  ])('follows the Public Suffix List: %s -> %s', (host, expected) => {
    expect(registrableDomain(host)).toBe(expected);
  });

  it('returns null for IPs, single labels and bare public suffixes', () => {
    for (const host of [
      '192.168.1.10',
      '[::1]',
      'localhost',
      'co.uk',
      'com',
      '',
      'a..b',
      'github.io',
      'bar.kawasaki.jp',
      'bücher.de',
    ])
      expect(registrableDomain(host)).toBeNull();
  });

  it('strips any subdomains above name + suffix', async () => {
    const label = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,10}[a-z0-9])?$/);
    const suffix = fc.constantFrom('com', 'org', 'co.uk', 'com.au', 'github.io', 'de');
    await fc.assert(
      fc.property(fc.array(label, { maxLength: 4 }), label, suffix, (subdomains, name, top) => {
        expect(registrableDomain([...subdomains, name, top].join('.'))).toBe(`${name}.${top}`);
      }),
    );
  });

  it('is idempotent on generated hosts', async () => {
    const label = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,10}[a-z0-9])?$/);
    const tld = fc.constantFrom('com', 'org', 'io', 'uk', 'jp', 'de');
    await fc.assert(
      fc.property(fc.array(label, { minLength: 1, maxLength: 4 }), tld, (labels, top) => {
        const domain = registrableDomain([...labels, top].join('.'));
        if (domain !== null) {
          expect(registrableDomain(domain)).toBe(domain);
          expect(isRegistrableDomain(domain)).toBe(true);
        }
      }),
    );
  });
});

describe('isRegistrableDomain', () => {
  it('rejects subdomains', () => {
    expect(isRegistrableDomain('slack.com')).toBe(true);
    expect(isRegistrableDomain('bbc.co.uk')).toBe(true);
    expect(isRegistrableDomain('acme-secret-project.slack.com')).toBe(false);
    expect(isRegistrableDomain('192.168.1.10')).toBe(false);
  });
});

describe('platforms', () => {
  it('list https origins for every platform, including mobile and old variants', () => {
    for (const platform of PLATFORMS) {
      expect(PLATFORM_ORIGINS[platform].length).toBeGreaterThan(0);
      for (const origin of PLATFORM_ORIGINS[platform])
        expect(origin).toMatch(/^https:\/\/[a-z.]+\/\*$/);
    }
    expect(PLATFORM_ORIGINS.youtube).toContain('https://m.youtube.com/*');
    expect(PLATFORM_ORIGINS.reddit).toContain('https://old.reddit.com/*');
  });

  it('map page hosts to their platform', () => {
    expect(platformForHost('www.youtube.com')).toBe('youtube');
    expect(platformForHost('M.YouTube.com')).toBe('youtube');
    expect(platformForHost('old.reddit.com')).toBe('reddit');
    expect(platformForHost('x.com')).toBe('x');
    expect(platformForHost('youtube.com.evil.example')).toBeNull();
    expect(platformForHost('www.chase.com')).toBeNull();
  });

  it('record every origin under its platform’s domain', () => {
    for (const platform of PLATFORMS)
      for (const origin of PLATFORM_ORIGINS[platform])
        expect(registrableDomain(new URL(origin.replace('/*', '/')).hostname)).toBe(
          PLATFORM_DOMAINS[platform],
        );
  });
});
