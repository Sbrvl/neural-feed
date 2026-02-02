/**
 * Builds the bundled site-category lists from the UT1 web categorisation lists (Universite
 * Toulouse Capitole, CC BY-SA 4.0), keeping the domains Chrome users visit most according to the
 * CrUX top-million list (Chrome UX Report, CC BY 4.0). Hand-curated domains in
 * extension/src/categories/curated.ts win at runtime and are left out here.
 *
 *   pnpm build:categories
 */
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Category } from '../../extension/src/core/domain.ts';
import { CURATED_CATEGORIES } from '../../extension/src/categories/curated.ts';
import type { SensitiveCategory } from '../../extension/src/core/domain.ts';
import { registrableDomain } from '../../extension/src/core/hosts.ts';
import { cachedDownload, EXTENSION_DIR, writeOutput } from '../lib/files.ts';

const UT1 = {
  repo: 'olbat/ut1-blacklists',
  commit: '03501c64d230df9d84124176558d758351027be1',
};
const CRUX = {
  url: 'https://raw.githubusercontent.com/zakird/crux-top-lists/main/data/global/202611.csv.gz',
  sha256: '68ea8076febd92a87c13e7d9f66c00d66e35c8c8359b5ab7dfe3d56cd5f82d66',
};
export const DATA_DIR = join(EXTENSION_DIR, 'src', 'categories', 'lists');

/**
 * UT1 lists per category, in priority order (a domain in several lists takes the first), with
 * how many of the most visited domains to keep. Caps keep the list near 5,000 and balanced.
 */
const CATEGORY_SOURCES: { category: Category; lists: string[]; cap: number }[] = [
  { category: 'ai', lists: ['ai'], cap: 100 },
  { category: 'communication', lists: ['webmail', 'chat'], cap: 250 },
  { category: 'social', lists: ['social_networks', 'forums'], cap: 400 },
  { category: 'video', lists: ['audio-video'], cap: 500 },
  { category: 'reference', lists: ['translation'], cap: 100 },
  { category: 'learning', lists: ['educational_games', 'liste_bu'], cap: 300 },
  { category: 'work', lists: ['remote-control', 'filehosting'], cap: 250 },
  { category: 'longform', lists: ['blog'], cap: 300 },
  { category: 'news', lists: ['press', 'sports', 'financial'], cap: 1450 },
  { category: 'entertainment', lists: ['radio', 'manga', 'celebrity', 'games'], cap: 900 },
  { category: 'shopping', lists: ['shopping'], cap: 1150 },
];
/**
 * Top-1000 domains that UT1 files both as adult and under an ordinary category, reviewed by hand.
 * NOT_ADULT stays out of the adult list (a file host, a video site); REVIEWED_ADULT stays in.
 */
const NOT_ADULT: ReadonlySet<string> = new Set(['mediafire.com', 'rutube.ru']);
const REVIEWED_ADULT: ReadonlySet<string> = new Set(['fetlife.com']);

const SENSITIVE_SOURCES: {
  category: SensitiveCategory;
  lists: string[];
  cap: number;
  skip?: ReadonlySet<string>;
}[] = [
  { category: 'banking', lists: ['bank'], cap: 1500 },
  { category: 'adult', lists: ['adult', 'mixed_adult'], cap: 2500, skip: NOT_ADULT },
];
/** UT1 stores the adult list in parts to stay under GitHub's file size limit. */
const LIST_FILES: Record<string, string[]> = { adult: ['domains.0', 'domains.1', 'domains.2'] };

async function readUt1List(list: string): Promise<string[]> {
  const files = LIST_FILES[list] ?? ['domains'];
  const parts = await Promise.all(
    files.map((name) =>
      cachedDownload(
        `https://raw.githubusercontent.com/${UT1.repo}/${UT1.commit}/blacklists/${list}/${name}`,
        `ut1/${UT1.commit}/${list}/${name}`,
      ),
    ),
  );
  return parts.flatMap((bytes) => new TextDecoder().decode(bytes).split('\n'));
}

/** Registrable domain to its CrUX rank bucket (1000, 5000, 10000, ... 1000000). */
async function readCruxRanks(): Promise<Map<string, number>> {
  const csv = new TextDecoder().decode(
    gunzipSync(await cachedDownload(CRUX.url, 'crux/202611.csv.gz', CRUX.sha256)),
  );
  const ranks = new Map<string, number>();
  for (const line of csv.split('\n').slice(1)) {
    const [origin, rank] = line.split(',');
    if (!origin || !rank) continue;
    // Origins are scheme://host[:port]; registrableDomain rejects anything malformed.
    const domain = registrableDomain(origin.replace(/^https?:\/\//, '').replace(/:\d+$/, ''));
    const bucket = Number(rank);
    if (domain && !(bucket >= (ranks.get(domain) ?? Infinity))) ranks.set(domain, bucket);
  }
  return ranks;
}

/**
 * The entry when it is a registrable domain itself (a leading `www.` aside), else null. UT1 lists
 * many subdomains (an adult page on a big host, one forum on a portal); reducing those to their
 * registrable domain would file the whole site, microsoft.com or yelp.com, under that category.
 */
function exactDomain(entry: string): string | null {
  const host = entry
    .trim()
    .toLowerCase()
    .replace(/^www\./, '');
  return host && registrableDomain(host) === host ? host : null;
}

/** `google` for google.co.uk: the label left of the public suffix. */
const brandOf = (domain: string) => domain.split('.')[0] ?? domain;

/** The capped, most visited registrable domains across `lists`, skipping `taken`. */
async function select(
  lists: string[],
  cap: number,
  ranks: Map<string, number>,
  taken: Set<string>,
  brands: Set<string>,
  skip: ReadonlySet<string> = new Set(),
): Promise<string[]> {
  const found = new Map<string, number>();
  for (const list of lists) {
    for (const entry of await readUt1List(list)) {
      const domain = exactDomain(entry);
      const rank = domain ? ranks.get(domain) : undefined;
      if (
        domain &&
        rank !== undefined &&
        !taken.has(domain) &&
        !skip.has(domain) &&
        !brands.has(brandOf(domain))
      ) {
        found.set(domain, rank);
      }
    }
  }
  const chosen = [...found]
    .sort(([a, rankA], [b, rankB]) => rankA - rankB || a.localeCompare(b))
    .slice(0, cap)
    .map(([domain]) => domain);
  for (const domain of chosen) taken.add(domain);
  return chosen.sort();
}

/**
 * Fails the build when one of Chrome's 1,000 most visited domains is filed as adult while another
 * UT1 list files it elsewhere, unless it has been reviewed above. Such a conflict is how
 * mainstream sites (a file host, a video site) end up hidden from the user's day.
 */
async function checkTopSitesNotAdult(
  adult: readonly string[],
  ranks: Map<string, number>,
): Promise<void> {
  const elsewhere = new Set(Object.keys(CURATED_CATEGORIES));
  for (const { lists } of CATEGORY_SOURCES) {
    for (const list of lists) {
      for (const entry of await readUt1List(list)) {
        const domain = exactDomain(entry);
        if (domain) elsewhere.add(domain);
      }
    }
  }
  const conflicts = adult.filter(
    (domain) => ranks.get(domain) === 1000 && elsewhere.has(domain) && !REVIEWED_ADULT.has(domain),
  );
  if (conflicts.length > 0) {
    throw new Error(
      `Top-1000 domains filed as adult and as something else: ${conflicts.join(', ')}`,
    );
  }
}

async function main(): Promise<void> {
  const ranks = await readCruxRanks();
  const curated = Object.keys(CURATED_CATEGORIES);
  const taken = new Set(curated);
  // Country variants of a curated brand (google.ba, amazon.com.mx) are left to the curated
  // brand's judgement rather than a list's: UT1 files google.* under translation, for one.
  const brands = new Set(curated.filter((host) => registrableDomain(host) === host).map(brandOf));
  // Sensitive lists go first so a bank or adult site is never filed under an ordinary category.
  const sensitive: Partial<Record<SensitiveCategory, string[]>> = {};
  for (const { category, lists, cap, skip } of SENSITIVE_SOURCES) {
    sensitive[category] = await select(lists, cap, ranks, taken, brands, skip);
  }
  await checkTopSitesNotAdult(sensitive.adult ?? [], ranks);
  const categories: Partial<Record<Category, string[]>> = {};
  for (const { category, lists, cap } of CATEGORY_SOURCES) {
    categories[category] = await select(lists, cap, ranks, taken, brands);
  }
  const source = {
    ut1: `https://github.com/${UT1.repo}/tree/${UT1.commit} (CC BY-SA 4.0)`,
    crux: `${CRUX.url} (CC BY 4.0)`,
  };
  await writeOutput(join(DATA_DIR, 'domains.json'), JSON.stringify({ source, categories }) + '\n');
  await writeOutput(join(DATA_DIR, 'sensitive.json'), JSON.stringify({ source, sensitive }) + '\n');
  for (const [name, domains] of Object.entries({ ...sensitive, ...categories })) {
    process.stderr.write(`${name}: ${domains.length}\n`);
  }
}

await main();
