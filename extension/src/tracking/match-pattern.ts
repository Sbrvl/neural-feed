/**
 * True when a page URL falls under a host match pattern such as `https://*\/*` or
 * `https://www.youtube.com/*`. Covers the patterns NeuralFeed requests: a scheme, an exact host
 * or `*`, and any path.
 */
export function matchesPattern(url: string, pattern: string): boolean {
  const page = URL.parse(url);
  const match = /^(https?):\/\/([^/]+)\//.exec(pattern);
  if (page === null || match === null) return false;
  const [, scheme, host] = match;
  return page.protocol === `${scheme ?? ''}:` && (host === '*' || page.hostname === host);
}
