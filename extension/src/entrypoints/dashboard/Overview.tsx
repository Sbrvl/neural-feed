import { useMemo } from 'react';
import type { Relative } from '../../baseline';
import { networkDeltas } from '../../sessions';
import { PLATFORM_LABEL, formatDay, formatPercent, formatSigned } from '../../ui/format';
import { describeSession } from '../../ui/sentence';
import type { DashboardModel } from './model';
import { TrendChart } from './TrendChart';

function BigNumber({ relative }: { relative: Relative }) {
  if (relative.state === 'calibrating') {
    return (
      <p className="big-number big-number-calibrating">
        Calibrating{' '}
        <span className="count">
          {relative.clips}/{relative.needed}
        </span>
      </p>
    );
  }
  return (
    <p className="big-number">
      {relative.state === 'ready' ? formatSigned(relative.relative) : '—'}
      <span>vs your usual</span>
    </p>
  );
}

export function Overview({ model }: { model: DashboardModel }) {
  const latest = model.sessions[0];
  const relative: Relative = latest?.relative ?? { state: 'empty' };
  const deltas = latest ? networkDeltas(latest.clips, model.usual) : null;
  return (
    <section id="overview" className="section" aria-labelledby="overview-title">
      <h2 id="overview-title">Overview</h2>
      {latest && (
        <p className="overview-context">
          Last session · {PLATFORM_LABEL[latest.platform]} · {formatDay(latest.startedAt)}
        </p>
      )}
      <BigNumber relative={relative} />
      <p className="section-lead">{describeSession(relative, deltas)}</p>
      <div className="tiles">
        <div className="tile">
          <span>Sessions</span>
          <strong className="mono">{model.sessions.length}</strong>
        </div>
        <div className="tile">
          <span>Clips analysed</span>
          <strong className="mono">{model.clipCount}</strong>
        </div>
        <div className="tile">
          <span>Your usual sensory share</span>
          <strong className="mono">
            {model.usualShare === null ? '—' : formatPercent(model.usualShare)}
          </strong>
        </div>
      </div>
      <p className="caveat">Model estimate, not a measurement.</p>
    </section>
  );
}

export function Trend({ model }: { model: DashboardModel }) {
  const points = useMemo(
    () =>
      [...model.sessions]
        .reverse()
        .flatMap((session) =>
          session.relative.state === 'ready'
            ? [{ label: formatDay(session.startedAt), relative: session.relative.relative }]
            : [],
        ),
    [model],
  );
  return (
    <section id="trend" className="section" aria-labelledby="trend-title">
      <h2 id="trend-title">Trend</h2>
      <p className="section-lead">Predicted sensory share of each session, against your usual.</p>
      {points.length >= 2 ? (
        <TrendChart points={points} />
      ) : (
        <p className="placeholder">The trend appears after two sessions.</p>
      )}
    </section>
  );
}
