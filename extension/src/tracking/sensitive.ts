import type { SENSITIVE_CATEGORIES } from '@neuralfeed/core/domain';

export type SensitiveCategory = (typeof SENSITIVE_CATEGORIES)[number];

/** schema.org types that mark a sensitive organisation, in JSON-LD or microdata. */
const SENSITIVE_TYPES: Readonly<Record<string, SensitiveCategory>> = {
  BankOrCreditUnion: 'banking',
  FinancialService: 'banking',
  InsuranceAgency: 'banking',
  MedicalOrganization: 'health',
  Hospital: 'health',
  Physician: 'health',
  MedicalClinic: 'health',
  Pharmacy: 'health',
};

/** Host labels, or hyphen-separated parts of them, that mark a sensitive site. */
const HOST_TOKENS: readonly [SensitiveCategory, readonly string[]][] = [
  ['banking', ['bank', 'banque', 'credit-union', 'cu', 'insurance']],
  ['health', ['mychart', 'patient', 'health', 'clinic', 'hospital', 'pharmacy']],
  ['adult', ['porn', 'xxx', 'adult']],
];
const HOST_PATTERNS = HOST_TOKENS.map(
  ([category, tokens]) =>
    [category, new RegExp(`(?:^|[.-])(?:${tokens.join('|')})(?:[.-]|$)`)] as const,
);

/** The RTA label adult sites put in a `rating` meta tag. */
const RTA_LABEL = 'RTA-5042-1996-1400-1577-RTA';

/** A sensitive category from the hostname's tokens, matched on label and hyphen boundaries. */
export function sensitiveFromHost(hostname: string): SensitiveCategory | null {
  const host = hostname.toLowerCase();
  return HOST_PATTERNS.find(([, pattern]) => pattern.test(host))?.[0] ?? null;
}

function typesIn(value: unknown, into: string[]): void {
  if (Array.isArray(value)) for (const entry of value) typesIn(entry, into);
  else if (typeof value === 'object' && value !== null) {
    const node = value as Record<string, unknown>;
    const type = node['@type'];
    if (typeof type === 'string') into.push(type);
    else if (Array.isArray(type))
      into.push(...type.filter((t): t is string => typeof t === 'string'));
    typesIn(node['@graph'], into);
  }
}

/** schema.org types the page declares, from JSON-LD and microdata `itemtype`. */
function schemaTypes(doc: Document): string[] {
  const types: string[] = [];
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      typesIn(JSON.parse(script.textContent), types);
    } catch {
      // Malformed JSON-LD declares nothing; the other signals still apply.
    }
  }
  for (const el of doc.querySelectorAll('[itemtype]'))
    types.push(...(el.getAttribute('itemtype') ?? '').split(/\s+/));
  return types.map((type) => type.replace(/^https?:\/\/schema\.org\//, ''));
}

/**
 * The sensitive category a page signals about itself: schema.org types, an adult rating meta
 * tag, or its hostname. Computed in memory; only the category leaves the page, as a hint.
 */
export function sensitiveFromPage(doc: Document, hostname: string): SensitiveCategory | null {
  for (const type of schemaTypes(doc)) {
    const category = SENSITIVE_TYPES[type];
    if (category !== undefined) return category;
  }
  for (const meta of doc.querySelectorAll('meta[name]')) {
    if (meta.getAttribute('name')?.toLowerCase() !== 'rating') continue;
    const rating = meta.getAttribute('content')?.trim() ?? '';
    if (rating.toLowerCase() === 'adult' || rating === RTA_LABEL) return 'adult';
  }
  return sensitiveFromHost(hostname);
}
