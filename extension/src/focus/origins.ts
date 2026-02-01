// Apart from access.ts, which reads the validated focus state, so pages can ask without zod.

/**
 * Host patterns a rule on `domain` needs: with declarativeNetRequestWithHostAccess, redirects
 * only act on hosts the user has granted.
 */
export function originsFor(domain: string): string[] {
  return [
    `https://${domain}/*`,
    `https://*.${domain}/*`,
    `http://${domain}/*`,
    `http://*.${domain}/*`,
  ];
}

/** Asks for host access to `domains`; Chrome only shows the prompt from a user gesture. */
export function requestAccess(domains: readonly string[]): Promise<boolean> {
  return browser.permissions.request({ origins: domains.flatMap(originsFor) });
}
