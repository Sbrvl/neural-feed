import { useEffect, useMemo, useState } from 'react';
import { api, errorMessage, type AppInfo } from './api';
import { Icon } from './icons';

const SUGGESTIONS = 6;

interface Props {
  /** Bundle ids picked so far. */
  value: string[];
  onChange: (next: string[]) => void;
  onError: (message: string) => void;
  label: string;
}

/** Chips for picked apps and a search over the app list; a bundle id can be typed too. */
export function AppPicker({ value, onChange, onError, label }: Props) {
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [query, setQuery] = useState('');

  useEffect(() => {
    api.listApps().then(
      (listed) => {
        setApps(listed.filter((app) => app.class === 'track'));
      },
      (caught: unknown) => {
        onError(errorMessage(caught));
      },
    );
  }, [onError]);

  const names = useMemo(
    () => new Map(apps.map((app) => [app.bundleId.toLowerCase(), app.name])),
    [apps],
  );
  const picked = new Set(value.map((id) => id.toLowerCase()));
  const needle = query.trim().toLowerCase();
  const suggestions =
    needle === ''
      ? []
      : apps
          .filter(
            (app) =>
              !picked.has(app.bundleId.toLowerCase()) &&
              (app.name.toLowerCase().includes(needle) ||
                app.bundleId.toLowerCase().includes(needle)),
          )
          .slice(0, SUGGESTIONS);
  const nameOf = (id: string) => names.get(id.toLowerCase()) ?? id;
  const add = (id: string) => {
    if (id !== '' && !picked.has(id.toLowerCase())) onChange([...value, id]);
    setQuery('');
  };

  return (
    <div className="picker">
      {value.length > 0 && (
        <ul className="chips">
          {value.map((id) => (
            <li key={id} className="chip">
              <span title={id}>{nameOf(id)}</span>
              <button
                type="button"
                className="chip-remove"
                aria-label={`Remove ${nameOf(id)}`}
                onClick={() => {
                  onChange(value.filter((other) => other !== id));
                }}
              >
                <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="picker-search"
        onSubmit={(event) => {
          event.preventDefault();
          add(suggestions[0]?.bundleId ?? query.trim());
        }}
      >
        <input
          className="input"
          value={query}
          aria-label={label}
          placeholder="Find an app, or type a bundle id"
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            setQuery(event.target.value);
          }}
        />
        {suggestions.length > 0 && (
          <ul className="suggestions" aria-label="Matching apps">
            {suggestions.map((app) => (
              <li key={app.bundleId}>
                <button
                  type="button"
                  className="suggestion"
                  onClick={() => {
                    add(app.bundleId);
                  }}
                >
                  <Icon name="plus" size={12} />
                  <span>{app.name}</span>
                  <span className="mono muted suggestion-id">{app.bundleId}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </form>
    </div>
  );
}
