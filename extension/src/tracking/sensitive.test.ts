// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { sensitiveFromHost, sensitiveFromPage } from './sensitive';

afterEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('sensitiveFromHost', () => {
  it.each([
    ['mychart.example-hospital.org', 'health'],
    ['online.first-credit-union.org', 'banking'],
    ['my.cu.example', 'banking'],
    ['www.bank.example', 'banking'],
    ['patient.portal.example', 'health'],
    ['free-xxx.example', 'adult'],
    ['www.bankrupt-blog.example', null],
    ['healthy-recipes.example', null],
    ['cucumber.example', null],
    ['blog.example.org', null],
  ])('%s is %s', (host, expected) => {
    expect(sensitiveFromHost(host)).toBe(expected);
  });
});

describe('sensitiveFromPage', () => {
  it('reads schema.org types from JSON-LD, graphs included, and microdata', () => {
    document.head.innerHTML =
      '<script type="application/ld+json">{"@context":"https://schema.org","@type":"BankOrCreditUnion"}</script>';
    expect(sensitiveFromPage(document, 'www.lakeside.example')).toBe('banking');
    document.head.innerHTML =
      '<script type="application/ld+json">{"@graph":[{"@type":["WebSite"]},{"@type":["Organization","Pharmacy"]}]}</script>';
    expect(sensitiveFromPage(document, 'www.lakeside.example')).toBe('health');
    document.head.innerHTML = '';
    document.body.innerHTML = '<div itemscope itemtype="https://schema.org/Physician"></div>';
    expect(sensitiveFromPage(document, 'www.lakeside.example')).toBe('health');
  });

  it('reads adult rating tags', () => {
    document.head.innerHTML = '<meta name="RATING" content="RTA-5042-1996-1400-1577-RTA">';
    expect(sensitiveFromPage(document, 'www.lakeside.example')).toBe('adult');
    document.head.innerHTML = '<meta name="rating" content="adult">';
    expect(sensitiveFromPage(document, 'www.lakeside.example')).toBe('adult');
  });

  it('ignores malformed JSON-LD and ordinary pages, then falls back to the host', () => {
    document.head.innerHTML =
      '<script type="application/ld+json">{not json</script><script type="application/ld+json">{"@type":"BlogPosting"}</script>';
    expect(sensitiveFromPage(document, 'blog.example.org')).toBeNull();
    expect(sensitiveFromPage(document, 'mychart.example-hospital.org')).toBe('health');
  });
});
