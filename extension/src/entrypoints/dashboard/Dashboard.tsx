import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StoredClip } from '../../storage/db';
import { sampleHistory } from '../../demo/history';
import { resultsChangedAt } from '../../session';
import { modeSetting } from '../../settings';
import { getRepository, useResults, useStored } from '../../ui/hooks';
import { buildModel, filterSessions, HISTORY_LIMIT, pickSession } from './model';
import type { PlatformFilter } from './model';
import { Overview, Trend } from './Overview';
import { ClipPanel, SessionDetail } from './SessionDetail';
import { SessionsSection } from './SessionsSection';
import {
  AboutModel,
  DataSection,
  EmptyState,
  ErrorState,
  LoadingState,
  ShortcutsDialog,
} from './StaticSections';
import { useShortcuts } from './use-shortcuts';
import './dashboard.css';

type SectionId = 'overview' | 'trend' | 'sessions' | 'session' | 'about' | 'data';

const LABELS: Record<SectionId, string> = {
  overview: 'Overview',
  trend: 'Trend',
  sessions: 'Sessions',
  session: 'Session detail',
  about: 'About the model',
  data: 'Data',
};

/** Only sections that are on the page get a link. */
export function sectionsShown(history: boolean, empty: boolean, stored: number): SectionId[] {
  const shown: SectionId[] = history
    ? ['overview', 'trend', 'sessions', 'session', 'about']
    : empty
      ? ['overview', 'about']
      : ['about'];
  return stored > 0 ? [...shown, 'data'] : shown;
}

/** The watched band is the top 35% of the viewport, in px: IntersectionObserver percentages are ambiguous across browsers. */
export function spyMargin(viewportHeight: number): string {
  return `0px 0px -${String(Math.round(viewportHeight * 0.65))}px 0px`;
}

/** The first section, in page order, that is in the watched band. */
export function topmostSection(
  ids: readonly SectionId[],
  inBand: ReadonlySet<string>,
): SectionId | undefined {
  return ids.find((id) => inBand.has(id));
}

function useViewportHeight(): number {
  const [height, setHeight] = useState(window.innerHeight);
  useEffect(() => {
    const onResize = () => {
      setHeight(window.innerHeight);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
    };
  }, []);
  return height;
}

/** The section nearest the top of the viewport. Board: Linear (you always know where you are). */
function useActiveSection(ids: readonly SectionId[]): SectionId | undefined {
  const [active, setActive] = useState<SectionId>();
  const viewportHeight = useViewportHeight();
  useEffect(() => {
    // Callbacks report only the sections that changed, so the band's contents are kept here.
    const inBand = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) inBand.add(entry.target.id);
          else inBand.delete(entry.target.id);
        }
        const top = topmostSection(ids, inBand);
        if (top) setActive(top);
      },
      { rootMargin: spyMargin(viewportHeight) },
    );
    for (const id of ids) {
      const section = document.getElementById(id);
      if (section) observer.observe(section);
    }
    return () => {
      observer.disconnect();
    };
  }, [ids, viewportHeight]);
  return active;
}

async function changeHistory(
  change: (repo: Awaited<ReturnType<typeof getRepository>>) => Promise<void>,
) {
  await change(await getRepository());
  await resultsChangedAt.setValue(Date.now());
}

function exportJson(clips: StoredClip[]): void {
  const blob = new Blob([JSON.stringify(clips, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `neuralfeed-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function History({ clips }: { clips: StoredClip[] }) {
  const model = useMemo(() => buildModel(clips), [clips]);
  const [query, setQuery] = useState('');
  const [platform, setPlatform] = useState<PlatformFilter>('all');
  const [selectedId, setSelectedId] = useState<string>();
  const [openClip, setOpenClip] = useState<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const visible = filterSessions(model.sessions, query, platform);
  const session = pickSession(visible, selectedId);
  const last = (session?.clips.length ?? 1) - 1;
  const step = useCallback(
    (by: 1 | -1) => {
      setOpenClip((index) => Math.min(last, Math.max(0, index === null ? 0 : index + by)));
    },
    [last],
  );
  useShortcuts(
    useMemo(
      () => ({
        j: () => {
          step(1);
        },
        k: () => {
          step(-1);
        },
        '/': () => searchRef.current?.focus(),
      }),
      [step],
    ),
  );
  const select = (sessionId: string) => {
    setSelectedId(sessionId);
    setOpenClip(null);
    document.getElementById('session')?.scrollIntoView({ behavior: 'smooth' });
  };
  return (
    <>
      <Overview model={model} />
      <Trend model={model} />
      <SessionsSection
        sessions={visible}
        selectedId={session?.sessionId}
        query={query}
        platform={platform}
        searchRef={searchRef}
        onQuery={setQuery}
        onPlatform={setPlatform}
        onSelect={select}
        onClear={() => {
          setQuery('');
          setPlatform('all');
        }}
      />
      <SessionDetail
        session={session}
        usualShare={model.usualShare}
        openClip={openClip}
        onOpenClip={setOpenClip}
      />
      {session && openClip !== null && (
        <ClipPanel
          clips={session.clips}
          index={openClip}
          usual={model.usual}
          onClose={() => {
            setOpenClip(null);
          }}
          onStep={step}
        />
      )}
    </>
  );
}

/** Board: Notion (a left index of sections, one calm, centred column). */
export function Dashboard() {
  const mode = useStored(modeSetting);
  // Demo and server results never mix: the dashboard shows the current mode's history.
  const [loaded, retry] = useResults(
    async (repo) => ({
      clips: await repo.listRecent(HISTORY_LIMIT, await modeSetting.getValue()),
      // Export and Delete cover every stored clip, of both modes.
      stored: (await repo.listAll()).length,
    }),
    mode ?? '',
  );
  const help = useRef<HTMLDialogElement>(null);
  useShortcuts(useMemo(() => ({ '?': () => help.current?.showModal() }), []));
  const clips = loaded.status === 'ready' ? loaded.value.clips : [];
  const stored = loaded.status === 'ready' ? loaded.value.stored : 0;
  const empty = loaded.status === 'ready' && clips.length === 0;
  const sections = useMemo(
    () => sectionsShown(clips.length > 0, empty, stored),
    [clips.length, empty, stored],
  );
  const active = useActiveSection(sections);
  return (
    <div className="dashboard">
      <nav className="section-index" aria-label="Sections">
        <p className="wordmark">NeuralFeed</p>
        <div className="section-links">
          {sections.map((id) => (
            <a key={id} href={`#${id}`} aria-current={active === id ? 'location' : undefined}>
              {LABELS[id]}
            </a>
          ))}
        </div>
        <button className="index-help" onClick={() => help.current?.showModal()}>
          <span>Shortcuts</span>
          <kbd className="kbd">?</kbd>
        </button>
      </nav>
      <main className="dashboard-main">
        {loaded.status === 'loading' && <LoadingState />}
        {loaded.status === 'error' && <ErrorState message={loaded.message} onRetry={retry} />}
        {empty && (
          <EmptyState
            demo={mode === 'demo'}
            onLoadSample={() =>
              void changeHistory(async (repo) => {
                for (const clip of sampleHistory(Date.now())) await repo.add(clip);
              })
            }
          />
        )}
        {clips.length > 0 && <History clips={clips} />}
        <AboutModel collapsed={clips.length === 0} />
        {stored > 0 && (
          <DataSection
            clipCount={stored}
            onExport={() => {
              void getRepository()
                .then((repo) => repo.listAll())
                .then(exportJson);
            }}
            onDelete={() => void changeHistory((repo) => repo.deleteAll())}
          />
        )}
      </main>
      <ShortcutsDialog dialog={help} />
    </div>
  );
}
