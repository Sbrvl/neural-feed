import { useMemo, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { SITES, SITE_TOTALS, EXCLUDED, MODES, modeColor, modeLabel, type Mode, type SiteCategory } from '../data';
import { minutes, percent } from '../format';
import { Button, Segmented, Dialog, useToast, Definition, MoreMenu } from '../ui';
import { Icon } from '../icons';
import { SiteIcon } from '../logos';
import { PageHeader, SectionHead, WeekActions } from './shared';

const longest = Math.max(...SITES.map((s) => s.minutes));

type Filter = 'all' | 'active' | 'other';

export function SitesView() {
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [excluded, setExcluded] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<string | null>(null);
  const activeShare = (modes: Partial<Record<Mode, number>>) =>
    MODES.filter((m) => m.active).reduce((a, m) => a + (modes[m.id] ?? 0), 0);
  const rows = useMemo(
    () =>
      SITES.filter((s) => !excluded.includes(s.domain))
        .filter((s) => (filter === 'all' ? true : filter === 'active' ? activeShare(s.modes) >= 0.5 : activeShare(s.modes) < 0.5))
        .sort((a, b) => b.minutes - a.minutes),
    [filter, excluded],
  );
  const total = SITES.reduce((a, s) => a + s.minutes, 0);
  const categories = useMemo(() => {
    const m = new Map<SiteCategory, number>();
    for (const s of SITES) m.set(s.category, (m.get(s.category) ?? 0) + s.minutes);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, []);
  const catMax = categories[0]?.[1] ?? 1;

  return (
    <div className="page">
      <PageHeader eyebrow="Last week · Week 50 · 7 – 13 Dec" title="Sites" sub="Where your time on screen went, by site and mode. Only the domain is kept: never addresses, page titles or text." actions={<WeekActions />} />

      <div className="sites-layout">
        <section className="panel panel-flush" aria-labelledby="sites-table-title">
          <div className="panel-head panel-head-pad">
            <h2 id="sites-table-title" className="panel-title">
              Top sites
            </h2>
            <Segmented
              size="sm"
              label="Filter sites"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'active', label: 'Mostly active' },
                { value: 'other', label: 'Mostly not' },
              ]}
            />
          </div>
          <table className="sites">
            <caption className="visually-hidden">Top sites that week</caption>
            <thead>
              <tr>
                <th scope="col">Site</th>
                <th scope="col" className="col-hide-sm">
                  Category
                </th>
                <th scope="col" className="col-hide-sm">
                  Time by mode
                </th>
                <th scope="col" className="num">
                  Time
                </th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <AnimatePresence initial={false}>
                {rows.map((s) => (
                  <motion.tr
                    key={s.domain}
                    layout="position"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.12 } }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <th scope="row">
                      <span className="sites-domain">
                        <SiteIcon domain={s.domain} size={24} />
                        <span className="sites-domain-text">
                          {s.domain}
                          {/* Narrow screens: the same bar as the desktop column, its length the site's time, its colours the mode mix. */}
                          <span className="sites-modes sites-modes-inline" aria-hidden="true" style={{ '--share': s.minutes / longest } as CSSProperties}>
                            {Object.entries(s.modes).map(([m, v]) => (
                              <span key={m} style={{ flexGrow: v, background: modeColor(m as Mode) }} />
                            ))}
                          </span>
                        </span>
                      </span>
                    </th>
                    <td className="col-hide-sm muted">{s.category}</td>
                    <td className="col-hide-sm">
                      <span className="sites-modes" role="img" style={{ '--share': s.minutes / longest } as CSSProperties} aria-label={Object.entries(s.modes).map(([m, v]) => `${modeLabel(m as Mode)} ${percent(v)}`).join(', ')}>
                        {Object.entries(s.modes).map(([m, v]) => (
                          <span key={m} style={{ flexGrow: v, background: modeColor(m as Mode) }} title={`${modeLabel(m as Mode)} ${percent(v)}`} />
                        ))}
                      </span>
                    </td>
                    <td className="num">{minutes(s.minutes)}</td>
                    <td className="sites-action">
                      <button type="button" className="text-btn sites-exclude" onClick={() => setConfirm(s.domain)} aria-label={`Exclude ${s.domain}`}>
                        Exclude
                      </button>
                      <MoreMenu label={`Actions for ${s.domain}`} items={[{ label: 'Stop tracking this site', run: () => setConfirm(s.domain) }]} />
                    </td>
                  </motion.tr>
                ))}
              </AnimatePresence>
            </tbody>
          </table>
          <p className="panel-foot panel-foot-pad">
            {SITES.length} of {SITE_TOTALS.count} sites shown. The rest add up to {minutes(SITE_TOTALS.restMinutes)}, so the table and the rest make the week’s {minutes(SITE_TOTALS.restMinutes + total)}.
          </p>
        </section>

        <aside className="sites-side">
          <section className="panel" aria-labelledby="cat-title">
            <h2 id="cat-title" className="panel-title">
              Top {SITES.length} sites by category <Definition term="Categories">Each site gets one category from a list bundled with the extension. Unknown sites are judged from the page’s shape, such as article length.</Definition>
            </h2>
            <ul className="cats">
              {categories.map(([c, m]) => (
                <li key={c}>
                  <span className="cats-name">{c}</span>
                  <span className="cats-bar">
                    <span style={{ width: `${(m / catMax) * 100}%` }} />
                  </span>
                  <span className="cats-min num">{minutes(m)}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="panel" aria-labelledby="excl-title">
            <SectionHead id="excl-title" title="Never tracked" sub="Nothing is recorded on these, not even the time." />
            <ul className="excluded">
              {EXCLUDED.map((e) => (
                <li key={e.label}>
                  <Icon name="eyeOff" size={14} />
                  <span className="excluded-name">{e.label}</span>
                  <span className="excluded-note">{e.note}</span>
                </li>
              ))}
              {excluded.map((d) => (
                <li key={d}>
                  <Icon name="eyeOff" size={14} />
                  <span className="excluded-name">{d}</span>
                  <button type="button" className="text-btn" onClick={() => setExcluded((x) => x.filter((y) => y !== d))}>
                    Track again
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      <Dialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={`Stop tracking ${confirm ?? ''}?`}
        description="Nothing on this site will be recorded from now on. Time already recorded there is deleted too, and the numbers are worked out again."
        actions={
          <>
            <Button variant="quiet" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                const d = confirm;
                if (!d) return;
                setExcluded((x) => [...x, d]);
                setConfirm(null);
                toast({ text: `${d} excluded`, action: { label: 'Undo', run: () => setExcluded((x) => x.filter((y) => y !== d)) } });
              }}
            >
              Exclude and delete its time
            </Button>
          </>
        }
      />
    </div>
  );
}
