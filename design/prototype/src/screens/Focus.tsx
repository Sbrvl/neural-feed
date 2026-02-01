import { useEffect, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { SITE_RULES, SITES, PLATFORMS, PLATFORM_CONTROLS, FOCUS_EFFECTS, FOCUS_WEEK, EFFECT_NOTE, FOCUS_SESSION_LENGTHS, TIMER_SCOPE, TODAY_NOW, clockOf, ruleSummary, type SiteRule, type RuleKind, type PlatformId } from '../data';
import { minutes } from '../format';
import { href, isCapture } from '../router';
import { Icon, Mark } from '../icons';
import { Button, Switch, Dialog, Segmented, useToast, LinkButton, MoreMenu } from '../ui';
import { SiteIcon } from '../logos';
import { GoalMeter } from '../charts';
import { PageHeader, SectionHead } from './shared';

/**
 * Limits (spec sections 15 and 16, D40 and D41): site rules, hidden features and the focus timer. Named
 * Limits so that "focus block" only ever means a measured stretch of work. Everything here is opt-in.
 */
/** `apps` is the Mac app's distraction-app section; the extension's dashboard renders without it. */
export function FocusView({ apps }: { apps?: ReactNode } = {}) {
  const toast = useToast();
  const [rules, setRules] = useState<SiteRule[]>(SITE_RULES);
  const [adding, setAdding] = useState(false);
  const [controls, setControls] = useState(PLATFORM_CONTROLS);
  const flip = (p: PlatformId, group: 'features' | 'hide', id: string, on: boolean) =>
    setControls((c) => ({ ...c, [p]: { ...c[p], [group]: c[p][group].map((x) => (x.id === id ? { ...x, on } : x)) } }));
  return (
    <div className="page">
      <PageHeader
        title="Limits"
        sub={
          apps
            ? 'Limits you set on apps, sites and features, and the focus timer. Hidden apps come back when the timer ends; a blocked page always lets you in for 5 minutes.'
            : 'Limits you set on sites and features, and the focus timer. A blocked page asks for a short pause and always lets you in for 5 minutes.'
        }
      />

      <section className="focus-effects" aria-labelledby="effects-title">
        <h2 id="effects-title" className="visually-hidden">
          What changed
        </h2>
        {FOCUS_EFFECTS.map((e) => (
          <p key={e.id} className="focus-effect">
            <span className="focus-effect-text">{e.sentence}</span>
            <span className="focus-effect-meta">
              Changed {e.since}. {EFFECT_NOTE}
            </span>
          </p>
        ))}
        <div className="focus-week-wrap">
        <p className="focus-week-head">Last week</p>
        <dl className="focus-week">
          <div>
            <dt>Visits that met a rule</dt>
            <dd className="num">{FOCUS_WEEK.blockedVisits}</dd>
          </div>
          <div>
            <dt>Opened for 5 minutes</dt>
            <dd className="num">{FOCUS_WEEK.overrides}</dd>
          </div>
          <div>
            <dt>Focus timers</dt>
            <dd className="num">{FOCUS_WEEK.sessions}</dd>
          </div>
        </dl>
        </div>
      </section>

      {apps}

      <FocusTimer apps={Boolean(apps)} />

      <section className="section" aria-labelledby="rules-title">
        <SectionHead
          id="rules-title"
          title="Site rules"
          sub={`Block a site, give it a daily limit, or block it during set hours. ${rules.every((r) => r.inFocusSessions) ? 'All of them also apply while the focus timer runs.' : 'Rules marked with a dot also apply while the focus timer runs.'}`}
          action={
            <Button icon="plus" onClick={() => setAdding(true)}>
              Add a rule
            </Button>
          }
        />
        <ul className="panel panel-flush rules">
          {rules.map((r) => (
            <li key={r.id} className="rule-row">
              <SiteIcon domain={r.domain} size={32} />
              <div className="rule-text">
                <p className="rule-domain">{r.domain}</p>
                <p className="rule-summary">
                  <span className={`rule-kind rule-kind-${r.kind}`}>{r.kind === 'block' ? 'Block' : r.kind === 'limit' ? 'Limit' : 'Schedule'}</span>
                  <span className="rule-when">{ruleSummary(r)}</span>
                  <span className="rule-since">since {r.since}</span>
                  {r.inFocusSessions && !rules.every((x) => x.inFocusSessions) && <span className="rule-focus-dot" aria-label="Also during the focus timer" />}
                </p>
              </div>
              {r.kind === 'limit' && r.minutes ? (
                <div className="rule-usage">
                  <GoalMeter current={r.usedToday ?? 0} target={r.minutes} unit="min" direction="under" warn={r.warnAt} labels />
                  <span className="rule-usage-text num">
                    {minutes(r.usedToday ?? 0)} of {r.minutes} today{r.warnAt && (r.usedToday ?? 0) >= r.warnAt ? ' · nudged at ' + r.warnAt : ''}
                  </span>
                </div>
              ) : (
                <span className="rule-usage-text">{r.overrides ? `Opened ${r.overrides} ${r.overrides === 1 ? 'time' : 'times'} last week` : 'Not opened last week'}</span>
              )}
              <MoreMenu
                label={`Actions for ${r.domain}`}
                items={[
                  { label: 'Edit', run: () => undefined },
                  {
                    label: 'Remove',
                    danger: true,
                    run: () => {
                      setRules((xs) => xs.filter((x) => x.id !== r.id));
                      toast({ text: `Rule for ${r.domain} removed`, action: { label: 'Undo', run: () => setRules((xs) => [...xs, r]) } });
                    },
                  },
                ]}
              />
              <div className="rule-actions">
                <Button size="sm" variant="quiet">
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() => {
                    setRules((xs) => xs.filter((x) => x.id !== r.id));
                    toast({ text: `Rule for ${r.domain} removed`, action: { label: 'Undo', run: () => setRules((xs) => [...xs, r]) } });
                  }}
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="section" aria-labelledby="platforms-title">
        <SectionHead
          id="platforms-title"
          title="Features and suggestions"
          sub="Hide one feature without blocking the site, or hide the suggestions around it."
          action={
            <LinkButton href={href('/block/reels')} variant="quiet" iconAfter="arrowRight">
              See the block page
            </LinkButton>
          }
        />
        <div className="platform-controls">
          {PLATFORMS.map((p) => {
            const c = controls[p.id];
            // A feed without Chrome access can't be changed, so its switches wait for access.
            const locked = p.permission === 'needs-permission';
            return (
              <article key={p.id} className="pc-card" aria-labelledby={`pc-${p.id}`}>
                <header className="pc-head">
                  <SiteIcon domain={p.host} size={32} tone="brand" />
                  <h3 id={`pc-${p.id}`} className="pc-name">
                    {p.name}
                  </h3>
                  {locked && (
                    <a className="badge badge-attention pc-access" href={href('/feeds/' + p.id)}>
                      Needs access
                    </a>
                  )}
                </header>
                {/* Every switch names what it hides, so on always means hidden. */}
                {c.features.map((f) => (
                  <Switch key={f.id} label={'Hide ' + f.label} description={f.note} checked={f.on && !locked} disabled={locked} onChange={(on) => flip(p.id, 'features', f.id, on)} />
                ))}
                {c.hide.length > 0 && (
                  <>
                    <p className="pc-group">Suggestions</p>
                    {c.hide.map((f) => (
                      <Switch key={f.id} label={'Hide ' + f.label.charAt(0).toLowerCase() + f.label.slice(1)} description={f.note} checked={f.on && !locked} disabled={locked} onChange={(on) => flip(p.id, 'hide', f.id, on)} />
                    ))}
                  </>
                )}
                {locked ? <p className="pc-note">Chrome access was removed on 11 Dec. Turn {p.name} on in Feeds to use these.</p> : c.note && <p className="pc-note">{c.note}</p>}
              </article>
            );
          })}
        </div>
      </section>

      <AddRule
        open={adding}
        onClose={() => setAdding(false)}
        onAdd={(r) => {
          setRules((xs) => [...xs, r]);
          setAdding(false);
          toast({ text: `Rule for ${r.domain} added` });
        }}
      />
    </div>
  );
}

function AddRule({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (r: SiteRule) => void }) {
  const [domain, setDomain] = useState('');
  const [kind, setKind] = useState<RuleKind>('limit');
  const [mins, setMins] = useState('30');
  const [days, setDays] = useState('Weekdays');
  const [from, setFrom] = useState('09:00');
  const [to, setTo] = useState('12:00');
  const [inFocus, setInFocus] = useState(true);
  const [active, setActive] = useState(0);
  const matches = SITES.filter((s) => s.domain.includes(domain.trim().toLowerCase()) && s.domain !== domain).slice(0, 6);
  const valid = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain.trim());
  const rule: SiteRule = { id: 'n' + Date.now(), domain: domain.trim(), kind, minutes: Number(mins), days, from, to, overrides: 0, inFocusSessions: inFocus, since: '19 Dec' };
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
          <Button variant="primary" disabled={!valid} onClick={() => onAdd(rule)}>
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
            aria-activedescendant={matches[active] ? `opt-${matches[active].domain}` : undefined}
            onChange={(e) => {
              setDomain(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(matches.length - 1, i + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
              if (e.key === 'Enter' && matches[active]) { e.preventDefault(); setDomain(matches[active].domain); }
            }}
          />
          {matches.length > 0 && !valid && (
            <ul id="rule-domain-list" className="combo-list" role="listbox" aria-label="Your sites, most used first">
              {matches.map((s, i) => (
                <li key={s.domain} id={`opt-${s.domain}`} role="option" aria-selected={i === active} className={i === active ? 'is-active' : undefined} onMouseDown={(e) => { e.preventDefault(); setDomain(s.domain); }}>
                  <SiteIcon domain={s.domain} size={20} />
                  <span>{s.domain}</span>
                  <span className="combo-meta num">{minutes(s.minutes)} last week</span>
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
            <select className="input select" value={mins} onChange={(e) => setMins(e.target.value)}>
              {['10', '15', '20', '30', '45', '60', '90'].map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
            <span className="field-hint">Counted from time on screen, the same way the readout counts it.</span>
          </label>
        )}
        {kind === 'schedule' && (
          <div className="form-row form-row-3">
            <label className="field">
              <span className="field-label">Days</span>
              <select className="input select" value={days} onChange={(e) => setDays(e.target.value)}>
                <option>Weekdays</option>
                <option>Every day</option>
                <option>Weekends</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">From</span>
              <input className="input clock" type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">To</span>
              <input className="input clock" type="time" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
        )}
        {kind === 'block' && <p className="field-hint">Blocked at all times. The block page still lets you in for 5 minutes after a short pause.</p>}
        <Switch label="Also during the focus timer" description="The focus timer in the popup applies every rule with this on." checked={inFocus} onChange={setInFocus} />
        {valid && (
          <p className="rule-preview">
            <SiteIcon domain={rule.domain} size={20} /> <strong>{rule.domain}</strong> · {ruleSummary(rule)}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/* ---------- The block page ---------- */

const PAUSE_MS = 5000;

/**
 * What a blocked navigation lands on. Calm, never shaming (D40): it names the rule, asks for one
 * breath, then offers both ways out as equals.
 */
/** The focus timer, here as in the popup and the menu bar: one length, Start, and what it covers. */
function FocusTimer({ apps }: { apps: boolean }) {
  const [len, setLen] = useState('50');
  const [running, setRunning] = useState(false);
  return (
    <section className="section" aria-labelledby="timer-title">
      <SectionHead
        id="timer-title"
        title="Focus timer"
        sub={`${TIMER_SCOPE.text}${apps ? ', and hides the apps set to Hide below' : ''}. It ends on its own; End now is always there.`}
      />
      <div className="panel timer-panel">
        {running ? (
          <>
            <p className="timer-running">
              <strong className="num">{len} min left</strong> <span className="muted">until {clockOf(TODAY_NOW + Number(len))}</span>
            </p>
            <Button variant="secondary" onClick={() => setRunning(false)}>
              End now
            </Button>
          </>
        ) : (
          <>
            <Segmented label="Focus length" value={len} onChange={setLen} options={FOCUS_SESSION_LENGTHS.map((m) => ({ value: String(m), label: m + ' min' }))} />
            <Button variant="primary" onClick={() => setRunning(true)}>
              Start timer
            </Button>
          </>
        )}
      </div>
    </section>
  );
}

/** Digits, always: "Opened 1 time last week." */
const openedLine = (n: number) => `Opened ${n} ${n === 1 ? 'time' : 'times'} last week.`;

/** `paused` holds the page at the start of its 5 second pause, so a board can show both states. */
export function BlockPage({ variant, paused = false }: { variant: 'site' | 'reels'; paused?: boolean }) {
  const reduce = useReducedMotion();
  const capture = isCapture();
  const [left, setLeft] = useState(capture && !paused ? 0 : PAUSE_MS);
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (left <= 0 || (paused && capture)) return;
    const start = performance.now() - (PAUSE_MS - left);
    const id = window.setInterval(() => setLeft(Math.max(0, PAUSE_MS - (performance.now() - start))), 100);
    return () => window.clearInterval(id);
  }, []);
  const done = left <= 0;
  const reels = variant === 'reels';
  return (
    <div className="blockpage">
      <div className="blockpage-inner">
        <p className="blockpage-brand">
          <Mark size={18} /> NeuralFeed
        </p>
        <SiteIcon domain={reels ? 'instagram.com' : 'x.com'} size={32} />
        <h1 className="blockpage-title">{reels ? 'Reels are off.' : 'x.com is paused until 12:00.'}</h1>
        <p className="blockpage-body">
          {reels ? 'Your messages and posts still work.' : 'Your weekday morning schedule, set on 30 Nov.'}
        </p>

        <div className="breath" aria-live="polite">
          {reduce ? (
            <span className="breath-bar" aria-hidden="true">
              <span style={{ width: `${(1 - left / PAUSE_MS) * 100}%` }} />
            </span>
          ) : (
            <motion.span
              className="breath-circle"
              aria-hidden="true"
              initial={{ scale: capture ? 1 : 0.55 }}
              animate={done ? { scale: 1 } : { scale: [0.55, 1, 0.55] }}
              transition={done ? { duration: 0.4, ease: [0.37, 0, 0.63, 1] } : { duration: PAUSE_MS / 1000, ease: [0.37, 0, 0.63, 1], times: [0, 0.5, 1] }}
            />
          )}
          <span className="breath-label">{done ? 'Your choice.' : `Your choice in ${Math.ceil(left / 1000)} s`}</span>
        </div>

        {opened ? (
          <p className="blockpage-opened">Open until 18:45. This page comes back after that.</p>
        ) : (
          <div className="blockpage-actions">
            <Button className="blockpage-btn" onClick={() => undefined}>
              {reels ? 'Back to Instagram' : 'Close tab'}
            </Button>
            <Button className="blockpage-btn" disabled={!done} onClick={() => setOpened(true)}>
              {done ? (reels ? 'Open Reels for 5 minutes' : 'Open for 5 minutes') : `Open for 5 minutes in ${Math.ceil(left / 1000)} s`}
            </Button>
          </div>
        )}
        <p className="blockpage-foot">
          {openedLine(reels ? 1 : SITE_RULES.find((r) => r.domain === 'x.com')!.overrides)}{' '}
          <a href={href('/focus')}>Change this rule</a>
        </p>
      </div>
    </div>
  );
}

export function BlockBoard() {
  return (
    <div className="board">
      <div className="board-head">
        <p className="eyebrow">Block page · a 5 second pause, then your choice</p>
        <h1 className="board-title">Calm, named, and always escapable</h1>
      </div>
      <div className="board-row">
        <figure className="board-item board-item-wide">
          <div className="browser-frame">
            <div className="fakefeed-bar" aria-hidden="true">
              <span />
              <span />
              <span />
              <span className="fakefeed-url">x.com</span>
            </div>
            <BlockPage variant="site" paused />
          </div>
          <figcaption>A site rule: schedule, in its 5 second pause</figcaption>
        </figure>
        <figure className="board-item board-item-wide">
          <div className="browser-frame">
            <div className="fakefeed-bar" aria-hidden="true">
              <span />
              <span />
              <span />
              <span className="fakefeed-url">instagram.com/reels</span>
            </div>
            <BlockPage variant="reels" />
          </div>
          <figcaption>A feature block: the rest of Instagram works</figcaption>
        </figure>
      </div>
      <p className="board-note">
        <Icon name="info" size={14} /> Under reduced motion the breathing circle becomes a 5 second bar that fills once.
      </p>
    </div>
  );
}
