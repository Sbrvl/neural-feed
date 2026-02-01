import { useEffect, useState } from 'react';
import { PLATFORM_ORIGINS, PLATFORMS, type Platform } from '@neuralfeed/core/constants';
import { PLATFORM_LABELS } from '@neuralfeed/core/labels';
import { addDays, dayKey } from '@neuralfeed/core/time';
import {
  Button,
  Dialog,
  Menu,
  Segmented,
  SiteMark,
  Switch,
  duration,
  useData,
  useToast,
} from '@neuralfeed/ui';
import { GoalMeter } from '@neuralfeed/ui/charts';
import { PageHeader, PLATFORM_DOMAINS, SectionHead, siteTimes } from '@neuralfeed/ui/dashboard';
import { readTrackingSettings } from '../../background/tracking-item';
import { FEATURE_BLOCKS, HIDE_SWITCHES, type SwitchId } from '../../focus/hide';
import {
  FOCUS_SESSION_MINUTES,
  focusListItem,
  overrideCountsItem,
  rulesItem,
  sessionItem,
  switchesItem,
  type FocusSessionMinutes,
} from '../../focus/items';
import { requestAccess } from '../../focus/origins';
import type { Schedule, SiteRule } from '../../focus/rules';
import { liveUsage } from '../../focus/usage';
import { useNow, useRuleDomainCheck, useStored } from './useStored';
import {
  removeRule,
  saveRule,
  setFocusList,
  setSwitch,
  startFocusSession,
  stopFocusSession,
} from './writes';

const timeZone = async () =>
  (await readTrackingSettings()).timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

const DAY_SETS = {
  weekdays: { label: 'Weekdays', days: [1, 2, 3, 4, 5] },
  everyday: { label: 'Every day', days: [0, 1, 2, 3, 4, 5, 6] },
  weekends: { label: 'Weekends', days: [0, 6] },
} as const;
type DaySet = keyof typeof DAY_SETS;

const daysLabel = (days: readonly number[]) =>
  Object.values(DAY_SETS).find(
    (s) => s.days.length === days.length && s.days.every((d) => days.includes(d)),
  )?.label ?? `${String(days.length)} days a week`;

export function ruleSummary(rule: Pick<SiteRule, 'kind' | 'dailyMinutes' | 'schedule'>): string {
  if (rule.kind === 'block') return 'Blocked at all times';
  if (rule.kind === 'limit') return `${String(rule.dailyMinutes ?? 0)} min a day`;
  const s = rule.schedule;
  return s ? `${daysLabel(s.days)}, ${s.start}–${s.end}` : 'Scheduled';
}

const KIND_LABEL: Readonly<Record<SiteRule['kind'], string>> = {
  block: 'Block',
  limit: 'Limit',
  schedule: 'Schedule',
};

export default function Limits() {
  const toast = useToast();
  const rules = useStored(rulesItem, []);
  const switches = useStored(switchesItem, []);
  const focusList = useStored(focusListItem, []);
  const counts = useStored(overrideCountsItem, {});
  const [adding, setAdding] = useState(false);
  const [usage, setUsage] = useState<Record<string, number>>({});

  useEffect(() => {
    const run = { live: true };
    void (async () => {
      const tz = await timeZone();
      const limits = rules.filter((r) => r.kind === 'limit');
      const used = await Promise.all(
        limits.map(
          async (r) =>
            [r.domain, await liveUsage.attendedMinutesToday(r.domain, Date.now(), tz)] as const,
        ),
      );
      if (run.live) setUsage(Object.fromEntries(used));
    })();
    return () => {
      run.live = false;
    };
  }, [rules]);

  const now = useNow();
  const today = dayKey(now, Intl.DateTimeFormat().resolvedOptions().timeZone);
  const weekAgo = addDays(today, -7);
  const opened = Object.entries(counts)
    .filter(([day]) => day > weekAgo)
    .reduce((a, [, n]) => a + n, 0);
  const allInFocus = rules.length > 0 && rules.every((r) => focusList.includes(r.domain));

  const remove = async (rule: SiteRule) => {
    await removeRule(rule.id);
    toast({
      text: `Rule for ${rule.domain} removed`,
      action: { label: 'Undo', run: () => void saveRule(rule) },
    });
  };

  return (
    <div className="page">
      <PageHeader
        title="Limits"
        sub="Limits you set on sites and features, and the focus timer. A blocked page asks for a short pause and always lets you in for 5 minutes."
      />

      <section className="focus-effects" aria-labelledby="effects-title">
        <h2 id="effects-title" className="visually-hidden">
          The last 7 days
        </h2>
        <div className="focus-week-wrap">
          <p className="focus-week-head">Last 7 days</p>
          <dl className="focus-week">
            <div>
              <dt>Site rules on</dt>
              <dd className="num">{rules.filter((r) => r.enabled).length}</dd>
            </div>
            <div>
              <dt>Opened for 5 minutes</dt>
              <dd className="num">{opened}</dd>
            </div>
            <div>
              <dt>Features hidden</dt>
              <dd className="num">{switches.length}</dd>
            </div>
          </dl>
        </div>
      </section>

      <FocusTimer />

      <section className="section" aria-labelledby="rules-title">
        <SectionHead
          id="rules-title"
          title="Site rules"
          sub={`Block a site, give it a daily limit, or block it during set hours. ${
            allInFocus
              ? 'All of them also apply while the focus timer runs.'
              : 'Rules marked with a dot also apply while the focus timer runs.'
          }`}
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
        {rules.length === 0 ? (
          <p className="prose">No rules yet. Nothing is blocked or limited until you add one.</p>
        ) : (
          <ul className="panel panel-flush rules">
            {rules.map((r) => (
              <li key={r.id} className="rule-row">
                <SiteMark domain={r.domain} size={32} />
                <div className="rule-text">
                  <p className="rule-domain">{r.domain}</p>
                  <p className="rule-summary">
                    <span className={`rule-kind rule-kind-${r.kind}`}>{KIND_LABEL[r.kind]}</span>
                    <span className="rule-when">{ruleSummary(r)}</span>
                    <span className="rule-since">
                      since{' '}
                      {new Date(r.createdAt).toLocaleDateString('en-GB', {
                        day: 'numeric',
                        month: 'short',
                      })}
                    </span>
                    {focusList.includes(r.domain) && !allInFocus && (
                      <span
                        className="rule-focus-dot"
                        role="img"
                        aria-label="Also during the focus timer"
                      />
                    )}
                  </p>
                </div>
                {r.kind === 'limit' && r.dailyMinutes ? (
                  <div className="rule-usage">
                    <GoalMeter
                      current={usage[r.domain] ?? 0}
                      target={r.dailyMinutes}
                      unit="count"
                      direction="under"
                    />
                    <span className="rule-usage-text num">
                      {duration((usage[r.domain] ?? 0) * 60_000)} of {r.dailyMinutes} min today
                    </span>
                  </div>
                ) : (
                  <span className="rule-usage-text">{r.enabled ? 'On' : 'Off'}</span>
                )}
                <Menu
                  label={`Actions for ${r.domain}`}
                  items={[
                    {
                      label: r.enabled ? 'Turn off' : 'Turn on',
                      run: () => void saveRule({ ...r, enabled: !r.enabled }),
                    },
                    { label: 'Remove', danger: true, run: () => void remove(r) },
                  ]}
                />
                <div className="rule-actions">
                  <Button
                    size="sm"
                    variant="quiet"
                    onClick={() => void saveRule({ ...r, enabled: !r.enabled })}
                  >
                    {r.enabled ? 'Turn off' : 'Turn on'}
                  </Button>
                  <Button size="sm" variant="quiet" onClick={() => void remove(r)}>
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="platforms-title">
        <SectionHead
          id="platforms-title"
          title="Features and suggestions"
          sub="Hide one feature without blocking the site, or hide the suggestions around it."
        />
        <div className="platform-controls">
          {PLATFORMS.map((p) => (
            <FeatureCard key={p} platform={p} on={switches} />
          ))}
        </div>
      </section>

      <AddRule
        open={adding}
        onClose={() => {
          setAdding(false);
        }}
        onAdded={(domain) => {
          setAdding(false);
          toast({ text: `Rule for ${domain} added` });
        }}
      />
    </div>
  );
}

/** Asks for a platform's sites when a switch needs them; Chrome prompts only from a click. */
async function flipSwitch(platform: Platform, id: SwitchId, on: boolean): Promise<boolean> {
  if (on) {
    const origins = [...PLATFORM_ORIGINS[platform]];
    const granted =
      (await browser.permissions.contains({ origins })) ||
      (await browser.permissions.request({ origins }));
    if (!granted) return false;
  }
  await setSwitch(id, on);
  return true;
}

function FeatureCard({ platform, on }: { platform: Platform; on: readonly SwitchId[] }) {
  const toast = useToast();
  const features = FEATURE_BLOCKS.filter((f) => f.platform === platform);
  const hide = HIDE_SWITCHES.filter((h) => h.platform === platform);
  const name = PLATFORM_LABELS[platform];
  const flip = (id: SwitchId, next: boolean) =>
    void flipSwitch(platform, id, next).then((ok) => {
      if (!ok) toast({ text: `Nothing changed: Chrome access to ${name} wasn’t given.` });
    });
  return (
    <article className="pc-card" aria-labelledby={`pc-${platform}`}>
      <header className="pc-head">
        <SiteMark domain={PLATFORM_DOMAINS[platform]} size={32} tone="brand" />
        <h3 id={`pc-${platform}`} className="pc-name">
          {name}
        </h3>
      </header>
      {/* Every switch names what it hides, so on always means hidden. */}
      {features.map((f) => (
        <Switch
          key={f.id}
          label={`Hide ${f.label}`}
          checked={on.includes(f.id)}
          onChange={(next) => {
            flip(f.id, next);
          }}
        />
      ))}
      {hide.length > 0 && (
        <>
          <p className="pc-group">Suggestions</p>
          {hide.map((h) => (
            <Switch
              key={h.id}
              label={`Hide ${h.label.charAt(0).toLowerCase()}${h.label.slice(1)}`}
              checked={on.includes(h.id)}
              onChange={(next) => {
                flip(h.id, next);
              }}
            />
          ))}
        </>
      )}
      {platform === 'linkedin' && (
        <p className="pc-note">LinkedIn’s page is never changed; its feed can only be blocked.</p>
      )}
    </article>
  );
}

/** The focus timer, here as in the popup: one length, Start, and what it covers. */
function FocusTimer() {
  const session = useStored(sessionItem, null);
  const focusList = useStored(focusListItem, []);
  const [len, setLen] = useState<FocusSessionMinutes>(50);
  const now = useNow(15_000);
  const running = session && session.endsAt > now ? session : null;
  const covers =
    focusList.length === 0
      ? 'Add a site rule with “Also during the focus timer” to choose what it blocks'
      : `Blocks ${focusList.slice(0, 3).join(', ')}${focusList.length > 3 ? ` and ${String(focusList.length - 3)} more` : ''}`;
  return (
    <section className="section" aria-labelledby="timer-title">
      <SectionHead
        id="timer-title"
        title="Focus timer"
        sub={`${covers}. It ends on its own; End now is always there.`}
      />
      <div className="panel timer-panel">
        {running ? (
          <>
            <p className="timer-running">
              <strong className="num">{Math.ceil((running.endsAt - now) / 60_000)} min left</strong>{' '}
              <span className="muted">
                until{' '}
                {new Date(running.endsAt).toLocaleTimeString('en-GB', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </p>
            <Button variant="secondary" onClick={() => void stopFocusSession()}>
              End now
            </Button>
          </>
        ) : (
          <>
            <Segmented
              label="Focus length"
              value={String(len)}
              onChange={(v) => {
                setLen(Number(v) as FocusSessionMinutes);
              }}
              options={FOCUS_SESSION_MINUTES.map((m) => ({
                value: String(m),
                label: `${String(m)} min`,
              }))}
            />
            <Button
              variant="primary"
              disabled={focusList.length === 0}
              onClick={() => {
                void startFocusSession(len);
              }}
            >
              Start timer
            </Button>
          </>
        )}
      </div>
    </section>
  );
}

type Kind = SiteRule['kind'];

/** A new rule's id and creation time, given when it is saved. */
const stamped = (rule: SiteRule): SiteRule => ({
  ...rule,
  id: crypto.randomUUID(),
  createdAt: Date.now(),
});

function AddRule({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: (domain: string) => void;
}) {
  const [domain, setDomain] = useState('');
  const [kind, setKind] = useState<Kind>('limit');
  const [mins, setMins] = useState('30');
  const [days, setDays] = useState<DaySet>('weekdays');
  const [from, setFrom] = useState('09:00');
  const [to, setTo] = useState('12:00');
  const [inFocus, setInFocus] = useState(true);
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const isRuleDomain = useRuleDomainCheck();
  // Suggestions: last week's sites, most used first.
  const sites = useData('rule-sites', async (source) => {
    const live = await source.getTodayLive();
    const spans = await source.getSpans({ from: addDays(live.day, -7), to: live.day });
    return siteTimes([...spans.values()].flat()).filter((s) => s.site.includes('.'));
  });
  const typed = domain.trim().toLowerCase();
  const valid = isRuleDomain(typed);
  const matches =
    sites.status === 'ready' && typed
      ? sites.data.filter((s) => s.site.includes(typed) && s.site !== typed).slice(0, 6)
      : [];
  const schedule: Schedule = { days: [...DAY_SETS[days].days], start: from, end: to };
  const rule: SiteRule = {
    id: '',
    domain: typed,
    kind,
    enabled: true,
    createdAt: 0,
    ...(kind === 'limit' ? { dailyMinutes: Number(mins) } : {}),
    ...(kind === 'schedule' ? { schedule } : {}),
  };
  const add = async () => {
    setError(null);
    // Chrome shows its prompt only from the click, so access is asked before anything else.
    const granted = await requestAccess([typed]);
    if (!granted) {
      setError(`Chrome access to ${typed} is needed for the rule to work.`);
      return;
    }
    try {
      await saveRule(stamped(rule));
      const list = await focusListItem.getValue();
      await setFocusList(inFocus ? [...list, typed] : list.filter((d) => d !== typed));
      setDomain('');
      onAdded(typed);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The rule couldn’t be saved.');
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a site rule"
      description="The rule applies from the next page you open on that site."
      actions={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!valid} onClick={() => void add()}>
            Add rule
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <div className="field combo">
          <label className="field-label" htmlFor="rule-domain">
            Site
          </label>
          <input
            id="rule-domain"
            className="input"
            placeholder="Start typing, e.g. youtube"
            value={domain}
            autoComplete="off"
            role="combobox"
            aria-expanded={matches.length > 0 && !valid}
            aria-controls="rule-domain-list"
            aria-activedescendant={matches[active] ? `opt-${matches[active].site}` : undefined}
            onChange={(e) => {
              setDomain(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((i) => Math.min(matches.length - 1, i + 1));
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((i) => Math.max(0, i - 1));
              }
              const pick = matches[active];
              if (e.key === 'Enter' && pick) {
                e.preventDefault();
                setDomain(pick.site);
              }
            }}
          />
          {matches.length > 0 && !valid && (
            <ul
              id="rule-domain-list"
              className="combo-list"
              role="listbox"
              aria-label="Your sites, most used first"
            >
              {matches.map((s, i) => (
                <li
                  key={s.site}
                  id={`opt-${s.site}`}
                  role="option"
                  aria-selected={i === active}
                  className={i === active ? 'is-active' : undefined}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setDomain(s.site);
                  }}
                >
                  <SiteMark domain={s.site} size={20} />
                  <span>{s.site}</span>
                  <span className="combo-meta num">{duration(s.ms)} last week</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Segmented
          label="Kind of rule"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'block', label: 'Block' },
            { value: 'limit', label: 'Limit' },
            { value: 'schedule', label: 'Schedule' },
          ]}
        />
        {kind === 'limit' && (
          <label className="field">
            <span className="field-label">Minutes a day</span>
            <select
              className="input select"
              value={mins}
              onChange={(e) => {
                setMins(e.target.value);
              }}
            >
              {['10', '15', '20', '30', '45', '60', '90'].map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
            <span className="field-hint">
              Counted from time on screen, the same way the readout counts it.
            </span>
          </label>
        )}
        {kind === 'schedule' && (
          <div className="form-row form-row-3">
            <label className="field">
              <span className="field-label">Days</span>
              <select
                className="input select"
                value={days}
                onChange={(e) => {
                  setDays(e.target.value as DaySet);
                }}
              >
                {(Object.keys(DAY_SETS) as DaySet[]).map((k) => (
                  <option key={k} value={k}>
                    {DAY_SETS[k].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">From</span>
              <input
                className="input clock"
                type="time"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span className="field-label">To</span>
              <input
                className="input clock"
                type="time"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                }}
              />
            </label>
          </div>
        )}
        {kind === 'block' && (
          <p className="field-hint">
            Blocked at all times. The block page still lets you in for 5 minutes after a short
            pause.
          </p>
        )}
        <Switch
          label="Also during the focus timer"
          description="The focus timer applies every rule with this on."
          checked={inFocus}
          onChange={setInFocus}
        />
        {valid && (
          <p className="rule-preview">
            <SiteMark domain={typed} size={20} /> <strong>{typed}</strong> · {ruleSummary(rule)}
          </p>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
