import { useCallback, useEffect, useMemo, useState } from 'react';
import { PLATFORM_LABELS } from '@neuralfeed/core/labels';
import type { Platform } from '@neuralfeed/core/domain';
import { Button, Dialog, Notice, Segmented, Switch, SiteMark } from '@neuralfeed/ui';
import { PageHeader, SectionHead } from '@neuralfeed/ui/dashboard';
import {
  api,
  configOf,
  errorMessage,
  type AppInfo,
  type BrowserConfig,
  type SiteRule,
} from '../api';
import { AppIcon } from '../AppIcon';
import { useLive } from '../useLive';

/**
 * The extension's feature blocks and hide switches, by the ids it stores (extension/src/focus/
 * hide.ts). shortcut: labels are copied, since that list lives in the extension; move it to the
 * core when a third host needs it.
 */
export const FEATURES: readonly { id: string; platform: Platform; label: string }[] = [
  { id: 'hide.youtube', platform: 'youtube', label: 'Recommendations' },
  { id: 'feature.youtube.shorts', platform: 'youtube', label: 'Shorts' },
  { id: 'feature.youtube.home', platform: 'youtube', label: 'Home feed' },
  { id: 'feature.youtube.comments', platform: 'youtube', label: 'Comments' },
  { id: 'hide.instagram', platform: 'instagram', label: 'Suggestions' },
  { id: 'feature.instagram.reels', platform: 'instagram', label: 'Reels' },
  { id: 'feature.instagram.explore', platform: 'instagram', label: 'Explore' },
  { id: 'hide.tiktok', platform: 'tiktok', label: 'For You, opening Following' },
  { id: 'feature.tiktok.foryou', platform: 'tiktok', label: 'For You' },
  { id: 'hide.x', platform: 'x', label: 'Trends and who to follow' },
  { id: 'feature.x.foryou', platform: 'x', label: 'For you' },
  { id: 'feature.x.explore', platform: 'x', label: 'Explore' },
  { id: 'hide.reddit', platform: 'reddit', label: 'Recommended posts' },
  { id: 'feature.reddit.popular', platform: 'reddit', label: 'Popular' },
  { id: 'feature.reddit.all', platform: 'reddit', label: 'r/all' },
  { id: 'feature.linkedin.feed', platform: 'linkedin', label: 'Feed' },
];

type Kind = SiteRule['kind'];
const KIND_LABEL: Readonly<Record<Kind, string>> = {
  block: 'Block',
  limit: 'Limit',
  schedule: 'Schedule',
};

export function ruleSummary(rule: Pick<SiteRule, 'kind' | 'dailyMinutes' | 'schedule'>): string {
  if (rule.kind === 'block') return 'Blocked at all times';
  if (rule.kind === 'limit') return `${String(rule.dailyMinutes ?? 0)} min a day`;
  const s = rule.schedule;
  return s ? `${String(s.days.length)} days a week, ${s.start}–${s.end}` : 'Scheduled';
}

function AppsSection() {
  const settings = useLive(api.getSettings);
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.listApps().then(setApps, (caught: unknown) => {
      setError(errorMessage(caught));
    });
  }, []);
  const names = useMemo(() => new Map(apps.map((a) => [a.bundleId, a])), [apps]);
  const hidden = settings.value?.distractionApps ?? [];
  const save = (next: string[]) => {
    setError(null);
    api.setDistractionApps(next).catch((caught: unknown) => {
      setError(errorMessage(caught));
    });
  };
  const needle = query.trim().toLowerCase();
  const matches = apps
    .filter(
      (a) =>
        a.class === 'track' &&
        !hidden.includes(a.bundleId) &&
        (needle === '' || a.name.toLowerCase().includes(needle)),
    )
    .slice(0, 8);
  return (
    <section className="section" aria-labelledby="apps-title">
      <SectionHead
        id="apps-title"
        title="Apps during the focus timer"
        sub={`An app on this list is hidden while the timer runs, and its notifications wait; ${String(hidden.length)} ${hidden.length === 1 ? 'is' : 'are'} on. They come back when it ends.`}
        action={
          <Button
            icon="plus"
            onClick={() => {
              setAdding(true);
            }}
          >
            Add an app
          </Button>
        }
      />
      {(error ?? settings.error) && (
        <Notice tone="attention" title="The app list could not be changed">
          {error ?? settings.error}
        </Notice>
      )}
      {hidden.length === 0 ? (
        <p className="prose">No apps yet. Add the ones that pull you away.</p>
      ) : (
        <ul className="panel apprules">
          {hidden.map((id) => {
            const app = names.get(id);
            return (
              <li key={id} className="apprule">
                <AppIcon bundleId={id} />
                <span className="apprule-main">
                  <span className="apprule-name">{app?.name ?? id}</span>
                  <span className="apprule-meta">{app?.category ?? id}</span>
                </span>
                <Switch
                  checked
                  onChange={() => {
                    save(hidden.filter((other) => other !== id));
                  }}
                  label={`Hide ${app?.name ?? id} during focus`}
                  hideLabel
                />
              </li>
            );
          })}
        </ul>
      )}
      <Dialog
        open={adding}
        onClose={() => {
          setAdding(false);
        }}
        title="Add an app"
        description="It is hidden while the focus timer runs."
        actions={
          <Button
            onClick={() => {
              setAdding(false);
            }}
          >
            Done
          </Button>
        }
      >
        <input
          className="input"
          value={query}
          aria-label="Find an app"
          placeholder="Find an app"
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            setQuery(e.target.value);
          }}
        />
        <ul className="apprules app-choices">
          {matches.map((a) => (
            <li key={a.bundleId} className="apprule">
              <AppIcon bundleId={a.bundleId} />
              <span className="apprule-name">{a.name}</span>
              <Button
                size="sm"
                onClick={() => {
                  save([...hidden, a.bundleId]);
                }}
              >
                Add
              </Button>
            </li>
          ))}
        </ul>
      </Dialog>
    </section>
  );
}

function AddRule({
  open,
  onClose,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  onAdd: (rule: SiteRule) => Promise<boolean>;
}) {
  const [domain, setDomain] = useState('');
  const [kind, setKind] = useState<Kind>('block');
  const [minutes, setMinutes] = useState('30');
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('17:00');
  const submit = async () => {
    const at = Date.now();
    const base = {
      id: `rule-${String(at)}`,
      domain: domain.trim().toLowerCase(),
      kind,
      enabled: true,
      createdAt: at,
    };
    const rule: SiteRule =
      kind === 'limit'
        ? { ...base, dailyMinutes: Number(minutes) }
        : kind === 'schedule'
          ? { ...base, schedule: { days: [1, 2, 3, 4, 5], start, end } }
          : base;
    if (await onAdd(rule)) {
      setDomain('');
      onClose();
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a rule"
      description="The extension applies it the next time Chrome connects."
      actions={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={domain.trim() === ''} onClick={() => void submit()}>
            Add rule
          </Button>
        </>
      }
    >
      <label className="field">
        <span>Site</span>
        <input
          className="input"
          value={domain}
          placeholder="example.com"
          spellCheck={false}
          onChange={(e) => {
            setDomain(e.target.value);
          }}
        />
      </label>
      <Segmented
        label="Rule"
        value={kind}
        onChange={setKind}
        options={(Object.keys(KIND_LABEL) as Kind[]).map((k) => ({
          value: k,
          label: KIND_LABEL[k],
        }))}
      />
      {kind === 'limit' && (
        <label className="field">
          <span>Minutes a day</span>
          <input
            className="input"
            type="number"
            min={1}
            max={1440}
            value={minutes}
            onChange={(e) => {
              setMinutes(e.target.value);
            }}
          />
        </label>
      )}
      {kind === 'schedule' && (
        <div className="field-row">
          <label className="field">
            <span>Weekdays from</span>
            <input
              className="input"
              type="time"
              value={start}
              onChange={(e) => {
                setStart(e.target.value);
              }}
            />
          </label>
          <label className="field">
            <span>to</span>
            <input
              className="input"
              type="time"
              value={end}
              onChange={(e) => {
                setEnd(e.target.value);
              }}
            />
          </label>
        </div>
      )}
    </Dialog>
  );
}

function ChromeSections() {
  const config = useLive(api.browserConfig);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const current = config.value;
  const save = useCallback(async (next: BrowserConfig) => {
    setError(null);
    try {
      await api.setBrowserConfig(next);
      return true;
    } catch (caught: unknown) {
      setError(errorMessage(caught));
      return false;
    }
  }, []);
  if (current === undefined)
    return config.error ? (
      <Notice tone="attention" title="Chrome's rules could not be read">
        {config.error}
      </Notice>
    ) : null;
  if (current === null)
    return (
      <section className="section" aria-labelledby="rules-title">
        <SectionHead id="rules-title" title="Sites and features in Chrome" />
        <p className="prose">
          Site rules and feature blocks are enforced by the Chrome extension. Connect it from
          Settings, Chrome, and they appear here.
        </p>
      </section>
    );
  const base = configOf(current);
  const setRules = (siteRules: SiteRule[]) => save({ ...base, siteRules });
  return (
    <>
      {error && (
        <div role="alert">
          <Notice tone="attention" title="Chrome would refuse this">
            {error}
          </Notice>
        </div>
      )}
      <section className="section" aria-labelledby="rules-title">
        <SectionHead
          id="rules-title"
          title="Site rules"
          sub="Block a site, give it a daily limit, or block it during set hours. Chrome applies them."
          action={
            <Button
              icon="plus"
              onClick={() => {
                setAdding(true);
              }}
            >
              Add a rule
            </Button>
          }
        />
        {base.siteRules.length === 0 ? (
          <p className="prose">No rules yet. Nothing is blocked or limited until you add one.</p>
        ) : (
          <ul className="panel panel-flush rules">
            {base.siteRules.map((r) => (
              <li key={r.id} className="rule-row">
                <SiteMark domain={r.domain} size={32} />
                <div className="rule-text">
                  <p className="rule-domain">{r.domain}</p>
                  <p className="rule-summary">
                    <span className={`rule-kind rule-kind-${r.kind}`}>{KIND_LABEL[r.kind]}</span>
                    <span className="rule-when">{ruleSummary(r)}</span>
                  </p>
                </div>
                <Switch
                  checked={r.enabled}
                  hideLabel
                  label={`Rule for ${r.domain}`}
                  onChange={(enabled) =>
                    void setRules(
                      base.siteRules.map((o) => (o.id === r.id ? { ...o, enabled } : o)),
                    )
                  }
                />
                <Button
                  size="sm"
                  variant="quiet"
                  aria-label={`Remove the rule for ${r.domain}`}
                  onClick={() => void setRules(base.siteRules.filter((o) => o.id !== r.id))}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
        <AddRule
          open={adding}
          onClose={() => {
            setAdding(false);
          }}
          onAdd={(rule) => setRules([...base.siteRules, rule])}
        />
      </section>
      <section className="section" aria-labelledby="features-title">
        <SectionHead
          id="features-title"
          title="Features"
          sub="Turn one part of a feed off without blocking the site."
        />
        <ul className="panel feature-list">
          {FEATURES.map((f) => (
            <li key={f.id}>
              <Switch
                checked={base.featureBlocks[f.id] === true}
                label={`${PLATFORM_LABELS[f.platform]}: ${f.label}`}
                onChange={(on) =>
                  void save({ ...base, featureBlocks: { ...base.featureBlocks, [f.id]: on } })
                }
              />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default function Limits() {
  return (
    <div className="page">
      <PageHeader title="Limits" sub="Apps, sites and the focus timer." />
      <AppsSection />
      <ChromeSections />
    </div>
  );
}
