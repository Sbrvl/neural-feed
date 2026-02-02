import type { RefObject } from 'react';
import { PLATFORM_LABEL, formatRelativeShort } from '../../ui/format';
import type { PlatformFilter, SessionView } from './model';

const FILTERS: { value: PlatformFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'instagram', label: PLATFORM_LABEL.instagram },
  { value: 'tiktok', label: PLATFORM_LABEL.tiktok },
  { value: 'youtube', label: PLATFORM_LABEL.youtube },
];

interface SessionsSectionProps {
  sessions: SessionView[];
  selectedId: string | undefined;
  query: string;
  platform: PlatformFilter;
  searchRef: RefObject<HTMLInputElement | null>;
  onQuery: (query: string) => void;
  onPlatform: (platform: PlatformFilter) => void;
  onSelect: (sessionId: string) => void;
  onClear: () => void;
}

/** Board: Airbnb (search first, filters as pills). */
export function SessionsSection({
  sessions,
  selectedId,
  query,
  platform,
  searchRef,
  onQuery,
  onPlatform,
  onSelect,
  onClear,
}: SessionsSectionProps) {
  const filtered = query !== '' || platform !== 'all';
  return (
    <section id="sessions" className="section" aria-labelledby="sessions-title">
      <h2 id="sessions-title">Sessions</h2>
      <div className="session-filters">
        <input
          ref={searchRef}
          className="input search"
          type="search"
          placeholder="Search by day, platform or profile"
          aria-label="Search sessions"
          value={query}
          onChange={(event) => {
            onQuery(event.target.value);
          }}
        />
        <div className="pills" role="group" aria-label="Platform">
          {FILTERS.map((filter) => (
            <button
              key={filter.value}
              className="pill"
              aria-pressed={platform === filter.value}
              onClick={() => {
                onPlatform(filter.value);
              }}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>
      <p className="session-count" aria-live="polite">
        {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}
        {filtered && (
          <>
            {' · '}
            <button className="link-button" onClick={onClear}>
              Clear filters
            </button>
          </>
        )}
      </p>
      {sessions.length === 0 ? (
        <p className="placeholder">No sessions match.</p>
      ) : (
        <ul className="session-list">
          <li className="session-head" aria-hidden="true">
            <span>Session</span>
            <span>Clips</span>
            <span>vs usual</span>
          </li>
          {sessions.map((session) => (
            <li key={session.sessionId}>
              <button
                className="session-row"
                aria-current={session.sessionId === selectedId}
                onClick={() => {
                  onSelect(session.sessionId);
                }}
              >
                <span>{session.label}</span>
                <span className="mono session-clips">
                  {session.clips.length}
                  <span className="visually-hidden"> clips</span>
                </span>
                <span
                  className={
                    session.relative.state === 'ready' && session.relative.relative < 0
                      ? 'mono session-value below'
                      : 'mono session-value'
                  }
                >
                  {formatRelativeShort(session.relative)}
                  <span className="visually-hidden"> vs your usual</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
