import { useState } from 'react';
import { ACTIVE_MODES, type Category } from '@neuralfeed/core/constants';
import { addDays } from '@neuralfeed/core/time';
import { useData, type DataSource } from '../data';
import { duration, share } from '../format';
import { Icon } from '../icons';
import { MODE_INFO, MODES, modeColor } from '../modes';
import { Button } from '../primitives/Button';
import { Definition } from '../primitives/Definition';
import { Dialog } from '../primitives/Dialog';
import { Menu } from '../primitives/Menu';
import { Segmented } from '../primitives/Segmented';
import { useToast } from '../primitives/Toast';
import { useHost } from '../dashboard/host';
import { CATEGORY_LABELS } from '../dashboard/labels';
import { coverageOf, isoWeek, rangeLabel, type SiteTime } from '../dashboard/model';
import { PageHeader, PlaceMark, SectionHead, WeekActions } from '../dashboard/parts';
import { useRoute } from '../dashboard/router';
import { Loaded } from '../dashboard/states';
import { chosenWeek, siteTimesOf } from './week-data';

type Filter = 'all' | 'active' | 'other';
/** Rows in the table; the rest are summed in its footer. */
const SHOWN = 20;

async function loadSites(source: DataSource, param: string | null) {
  const [live, settings] = await Promise.all([source.getTodayLive(), source.getSettings()]);
  const start = chosenWeek(param, live.day);
  const end = addDays(start, 6);
  const range = { from: start, to: end };
  const [spans, desktop] = await Promise.all([
    source.getSpans(range),
    source.getRollups(range, 'desktop'),
  ]);
  return {
    live,
    settings: { ...settings, coverage: coverageOf(desktop) },
    start,
    end,
    sites: await siteTimesOf(source, range, spans),
  };
}
type SitesData = Awaited<ReturnType<typeof loadSites>>;

export default function SitesScreen() {
  const param = useRoute().query.get('w');
  const state = useData(`sites:${param ?? ''}`, (source) => loadSites(source, param));
  return (
    <Loaded state={state} label="Loading sites" tiles={0}>
      {(data) => <Sites data={data} reload={state.reload} />}
    </Loaded>
  );
}

const activeShare = (s: SiteTime) => ACTIVE_MODES.reduce((a, m) => a + (s.modes[m] ?? 0), 0);
const modeList = (s: SiteTime) => MODES.filter((m) => s.modes[m]);

function Sites({ data, reload }: { data: SitesData; reload: () => void }) {
  const host = useHost();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [confirm, setConfirm] = useState<string | null>(null);
  const { start, end, settings, live } = data;
  const current = live.day <= end;
  const rows = data.sites
    .filter((s) =>
      filter === 'all' ? true : filter === 'active' ? activeShare(s) >= 0.5 : activeShare(s) < 0.5,
    )
    .slice(0, SHOWN);
  const total = data.sites.reduce((a, s) => a + s.ms, 0);
  const shownMs = data.sites.slice(0, SHOWN).reduce((a, s) => a + s.ms, 0);
  const top = data.sites.slice(0, SHOWN);
  const byCategory = new Map<Category, number>();
  for (const s of top) {
    const c = s.category ?? 'other';
    byCategory.set(c, (byCategory.get(c) ?? 0) + s.ms);
  }
  const categories = [...byCategory].sort((a, b) => b[1] - a[1]);
  const catMax = categories[0]?.[1] ?? 1;
  const exclude = async (domain: string) => {
    if (!host.excludeSite) return;
    try {
      await host.excludeSite(domain);
    } catch (error) {
      console.error('NeuralFeed could not exclude a site', error);
      toast({ text: `${domain} couldn’t be excluded. Try again.` });
      return;
    } finally {
      // Read again either way: a failed step may still have changed what is stored.
      reload();
    }
    const undo = host.includeSite;
    toast({
      text: `${domain} excluded`,
      ...(undo ? { action: { label: 'Undo', run: () => void undo(domain) } } : {}),
    });
  };
  return (
    <div className="page">
      <PageHeader
        eyebrow={`${current ? 'This week' : 'Week'} · Week ${String(isoWeek(start))} · ${rangeLabel(start, end)}`}
        title={settings.coverage === 'mac' ? 'Sites and apps' : 'Sites'}
        sub="Where your time on screen went, by site and mode. Only the domain is kept: never addresses, page titles or text."
        actions={
          <WeekActions
            prev={`/sites?w=${addDays(start, -7)}`}
            next={current ? undefined : `/sites?w=${addDays(start, 7)}`}
          />
        }
      />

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
          {rows.length > 0 ? (
            <table className="sites">
              <caption className="visually-hidden">Top sites this week</caption>
              <thead>
                <tr>
                  <th scope="col">Site</th>
                  <th scope="col" className="col-hide-sm">
                    Category
                  </th>
                  <th scope="col" className="col-hide-sm">
                    Modes
                  </th>
                  <th scope="col" className="num">
                    Time
                  </th>
                  {host.excludeSite && (
                    <th scope="col">
                      <span className="visually-hidden">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const mix = modeList(s)
                    .map((m) => `${MODE_INFO[m].name} ${share(s.modes[m] ?? 0)}`)
                    .join(', ');
                  // An app: by its name, or by its category when recorded without one.
                  const web = s.bundleId === undefined && s.site.includes('.');
                  const name = web || s.bundleId ? s.site : CATEGORY_LABELS[s.category ?? 'other'];
                  return (
                    <tr key={s.site}>
                      <th scope="row">
                        <span className="sites-domain">
                          <PlaceMark site={s.site} category={s.category} bundleId={s.bundleId} />
                          <span className="sites-domain-text">
                            {name}
                            <span className="sites-modes sites-modes-inline" aria-hidden="true">
                              {modeList(s).map((m) => (
                                <span
                                  key={m}
                                  style={{ flexGrow: s.modes[m], background: modeColor(m) }}
                                />
                              ))}
                            </span>
                          </span>
                        </span>
                      </th>
                      <td className="col-hide-sm muted">
                        {web ? CATEGORY_LABELS[s.category ?? 'other'] : 'App'}
                      </td>
                      <td className="col-hide-sm">
                        <span className="sites-modes" role="img" aria-label={mix}>
                          {modeList(s).map((m) => (
                            <span
                              key={m}
                              style={{ flexGrow: s.modes[m], background: modeColor(m) }}
                            />
                          ))}
                        </span>
                      </td>
                      <td className="num">{duration(s.ms)}</td>
                      {host.excludeSite && (
                        <td className="sites-action">
                          {web && (
                            <>
                              <button
                                type="button"
                                className="text-btn sites-exclude"
                                onClick={() => {
                                  setConfirm(s.site);
                                }}
                                aria-label={`Exclude ${s.site}`}
                              >
                                Exclude
                              </button>
                              <Menu
                                label={`Actions for ${s.site}`}
                                items={[
                                  {
                                    label: 'Stop tracking this site',
                                    run: () => {
                                      setConfirm(s.site);
                                    },
                                  },
                                ]}
                              />
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p className="prose panel-foot-pad">Nothing recorded this week yet.</p>
          )}
          {data.sites.length > SHOWN && (
            <p className="panel-foot panel-foot-pad">
              {SHOWN} of {data.sites.length} sites shown. The rest add up to{' '}
              {duration(total - shownMs)}, so the table and the rest make the week’s{' '}
              {duration(total)}.
            </p>
          )}
        </section>

        <aside className="sites-side" aria-label="Categories and sites never tracked">
          {categories.length > 0 && (
            <section className="panel" aria-labelledby="cat-title">
              <h2 id="cat-title" className="panel-title">
                Top {top.length} sites by category{' '}
                <Definition term="Categories">
                  Each site gets one category from a list bundled with NeuralFeed. Unknown sites are
                  judged from the page’s shape, such as article length.
                </Definition>
              </h2>
              <ul className="cats">
                {categories.map(([c, ms]) => (
                  <li key={c}>
                    <span className="cats-name">{CATEGORY_LABELS[c]}</span>
                    <span className="cats-bar">
                      <span style={{ width: `${String((ms / catMax) * 100)}%` }} />
                    </span>
                    <span className="cats-min num">{duration(ms)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="panel" aria-labelledby="excl-title">
            <SectionHead
              id="excl-title"
              title="Never tracked"
              sub="Nothing is recorded on these, not even the time."
            />
            <ul className="excluded">
              {settings.excludedCategories.map((c) => (
                <li key={c}>
                  <Icon name="eyeOff" size={14} />
                  <span className="excluded-name">{CATEGORY_LABELS[c]}</span>
                  <span className="excluded-note">Category</span>
                </li>
              ))}
              {settings.excludedDomains.map((d) => (
                <li key={d}>
                  <Icon name="eyeOff" size={14} />
                  <span className="excluded-name">{d}</span>
                  {host.includeSite && (
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => void host.includeSite?.(d)}
                    >
                      Track again
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      <Dialog
        open={confirm !== null}
        onClose={() => {
          setConfirm(null);
        }}
        title={`Stop tracking ${confirm ?? ''}?`}
        description="Nothing on this site will be recorded from now on. Time already recorded there is deleted too, and this week’s numbers are worked out again."
        actions={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                setConfirm(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                const d = confirm;
                setConfirm(null);
                if (d) void exclude(d);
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
