import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CATEGORIES, DomainSchema, SENSITIVE_CATEGORIES } from '@neuralfeed/core/domain';
import { registrableDomain } from '@neuralfeed/core/hosts';
import { CURATED_BY_CATEGORY, CURATED_CATEGORIES } from './curated';
import domainsJson from './lists/domains.json';
import sensitiveJson from './lists/sensitive.json';
import { categorizeSite, categoryFromSignals, type PageSignals } from './index';

describe('the bundled lists', () => {
  const listed = Object.values(domainsJson.categories).flat();
  const sensitive = Object.values(sensitiveJson.sensitive).flat();

  it('hold about 5,000 categorised domains, all valid and unique', () => {
    const all = [...listed, ...Object.keys(CURATED_CATEGORIES)];
    expect(all.length).toBeGreaterThan(4_500);
    expect(all.length).toBeLessThan(6_000);
    expect(new Set(all).size).toBe(all.length);
    for (const domain of listed) expect(DomainSchema.safeParse(domain).success, domain).toBe(true);
  });

  it('keep sensitive domains out of the ordinary list', () => {
    const ordinary = new Set(listed);
    expect(sensitive.filter((domain) => ordinary.has(domain))).toEqual([]);
  });

  it('give each curated host one category, and every curated host can be visited', () => {
    const hosts = Object.values(CURATED_BY_CATEGORY).flat();
    expect(new Set(hosts).size).toBe(hosts.length);
    // A curated key may be a private suffix such as blogspot.com, so test a site under it.
    for (const host of hosts) {
      expect(registrableDomain(`site.${host}`), host).not.toBeNull();
    }
  });

  it('only use known categories', () => {
    for (const category of Object.keys(domainsJson.categories))
      expect(CATEGORIES).toContain(category);
  });
});

describe('the generated lists', () => {
  // A UT1 subdomain entry (an adult page on a big host) once filed whole sites under its category.
  it.each([
    'microsoft.com',
    'live.com',
    'google.com',
    'aol.com',
    'azure.com',
    'yelp.com',
    'mediafire.com',
  ])('do not file %s as adult or banking', (host) => {
    expect(['adult', 'banking']).not.toContain(categorizeSite(`www.${host}`)?.category);
  });

  it.each(['pornhub.com', 'xvideos.com'])('still file %s as adult', (host) => {
    expect(categorizeSite(host)?.category).toBe('adult');
  });
});

describe('categorizeSite', () => {
  it('prefers the most specific curated host', () => {
    expect(categorizeSite('mail.google.com')).toMatchObject({
      domain: 'google.com',
      category: 'communication',
      source: 'curated',
    });
    expect(categorizeSite('docs.google.com')?.category).toBe('work');
    expect(categorizeSite('www.google.com')?.category).toBe('other');
    expect(categorizeSite('en.wikipedia.org')).toMatchObject({
      category: 'reference',
      source: 'curated',
    });
    expect(categorizeSite('www.linkedin.com')?.category).toBe('social');
  });

  it('falls back to the generated list', () => {
    const [category, domains] = Object.entries(domainsJson.categories)[0] ?? [];
    const domain = domains?.[0] ?? '';
    expect(categorizeSite(`www.${domain}`)).toEqual({
      domain,
      category,
      source: 'list',
    });
  });

  it('files sensitive sites under their sensitive category', () => {
    expect(categorizeSite('www.nhs.uk')?.category).toBe('health');
    expect(categorizeSite('www.chase.com')).toMatchObject({
      category: 'banking',
      source: 'curated',
    });
    const bank = sensitiveJson.sensitive.banking[0] ?? '';
    expect(categorizeSite(bank)).toMatchObject({ category: 'banking', source: 'list' });
    const adult = sensitiveJson.sensitive.adult[0] ?? '';
    expect(categorizeSite(adult)).toMatchObject({ category: 'adult', source: 'list' });
    expect(SENSITIVE_CATEGORIES).not.toContain(categorizeSite('www.nytimes.com')?.category);
  });

  it('extends curated private suffixes to their users', () => {
    expect(categorizeSite('someone.blogspot.com')).toMatchObject({
      domain: 'someone.blogspot.com',
      category: 'longform',
      source: 'curated',
    });
  });

  it('uses page signals for unknown sites, else other', () => {
    const signals: PageSignals = {
      hasArticleElement: true,
      wordCount: 1_200,
      hasEditor: false,
      videoCount: 0,
    };
    expect(categorizeSite('blog.unlisted-example-site.com', signals)).toEqual({
      domain: 'unlisted-example-site.com',
      category: 'longform',
      source: 'signals',
    });
    expect(categorizeSite('unlisted-example-site.com')).toMatchObject({
      category: 'other',
      source: 'default',
    });
  });

  it('is null for hosts that are never tracked', () => {
    expect(categorizeSite('127.0.0.1')).toBeNull();
    expect(categorizeSite('localhost')).toBeNull();
  });
});

describe('categoryFromSignals', () => {
  const page = (overrides: Partial<PageSignals>): PageSignals => ({
    hasArticleElement: false,
    wordCount: 0,
    hasEditor: false,
    videoCount: 0,
    ...overrides,
  });

  it.each<[string, Partial<PageSignals>, string]>([
    ['an editor', { hasEditor: true, wordCount: 5_000, videoCount: 1 }, 'work'],
    ['og:type video', { ogType: 'video.other' }, 'video'],
    ['a main video with little text', { videoCount: 1, wordCount: 120 }, 'video'],
    [
      'a video beside a long article',
      { videoCount: 1, wordCount: 900, hasArticleElement: true },
      'longform',
    ],
    ['long main content', { wordCount: 600 }, 'longform'],
    ['a short article', { ogType: ' Article ', wordCount: 300 }, 'news'],
    ['an article element', { hasArticleElement: true, wordCount: 80 }, 'news'],
    ['an app page', { ogType: 'website', wordCount: 40 }, 'other'],
  ])('%s', (_, overrides, expected) => {
    expect(categoryFromSignals(page(overrides))).toBe(expected);
  });

  it('always returns a known category, and work whenever there is an editor', async () => {
    await fc.assert(
      fc.property(
        fc.record({
          ogType: fc.option(fc.string(), { nil: undefined }),
          hasArticleElement: fc.boolean(),
          wordCount: fc.nat(),
          hasEditor: fc.boolean(),
          videoCount: fc.nat(5),
        }),
        (signals) => {
          const category = categoryFromSignals(signals);
          expect(CATEGORIES).toContain(category);
          if (signals.hasEditor) expect(category).toBe('work');
        },
      ),
    );
  });
});
