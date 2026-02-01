import { useCallback, useMemo, useRef, useState } from 'react';
import type { StoredClip } from '../../db';
import { sampleHistory } from '../../demo/history';
import { resultsChangedAt } from '../../session';
import { modeSetting } from '../../settings';
import { getRepository, useResults, useStored } from '../../ui/hooks';
import { buildModel, filterSessions, HISTORY_LIMIT } from './model';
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

const SECTIONS = [
  ['overview', 'Overview'],
  ['trend', 'Trend'],
  ['sessions', 'Sessions'],
  ['session', 'Session detail'],
  ['about', 'About the model'],
  ['data', 'Data'],
] as const;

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
  const session = model.sessions.find((s) => s.sessionId === selectedId) ?? model.sessions[0];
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
        Escape: () => {
          setOpenClip(null);
        },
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
        sessions={filterSessions(model.sessions, query, platform)}
        selectedId={session?.sessionId}
        query={query}
        platform={platform}
        searchRef={searchRef}
        onQuery={setQuery}
        onPlatform={setPlatform}
        onSelect={select}
      />
      <SessionDetail session={session} openClip={openClip} onOpenClip={setOpenClip} />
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

/** Board: Notion (a left index of sections, one calm column). */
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
  return (
    <div className="dashboard">
      <nav className="section-index" aria-label="Sections">
        <p className="wordmark">NeuralFeed</p>
        {SECTIONS.map(([id, label]) => (
          <a key={id} href={`#${id}`}>
            {label}
          </a>
        ))}
        <button
          className="button button-quiet index-help"
          onClick={() => help.current?.showModal()}
        >
          Shortcuts <kbd className="kbd">?</kbd>
        </button>
      </nav>
      <main className="dashboard-main">
        {loaded.status === 'loading' && <LoadingState />}
        {loaded.status === 'error' && <ErrorState message={loaded.message} onRetry={retry} />}
        {loaded.status === 'ready' &&
          (clips.length === 0 ? (
            <EmptyState
              demo={mode === 'demo'}
              onLoadSample={() =>
                void changeHistory(async (repo) => {
                  for (const clip of sampleHistory(Date.now())) await repo.add(clip);
                })
              }
            />
          ) : (
            <History clips={clips} />
          ))}
        <AboutModel />
        <DataSection
          clipCount={stored}
          onExport={() => {
            void getRepository()
              .then((repo) => repo.listAll())
              .then(exportJson);
          }}
          onDelete={() => void changeHistory((repo) => repo.deleteAll())}
        />
      </main>
      <ShortcutsDialog dialog={help} />
    </div>
  );
}
