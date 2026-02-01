import type { Today } from '../api';
import { dateLabel } from '../format';
import { ModeSummary } from '../ModeSummary';

export function TodayPage({ today }: { today: Today | null }) {
  return (
    <>
      <header className="page-head">
        <h1 className="t-title-1">Today</h1>
        <p className="page-sub">{dateLabel(new Date())} · the day starts at 04:00</p>
      </header>
      <div className="grid">
        <section className="card" aria-labelledby="apps-title">
          <h2 id="apps-title" className="card-title">
            Apps on this Mac
          </h2>
          {today === null ? <div aria-busy="true" /> : <ModeSummary today={today} />}
        </section>
        <section className="card card-quiet" aria-labelledby="browser-title">
          <h2 id="browser-title" className="card-title">
            In Chrome
          </h2>
          <p className="card-text">
            Sites, feeds and reading in the browser come from the NeuralFeed extension. Once it is
            connected, its day joins this one here, and nothing is counted twice.
          </p>
          <a className="btn btn-secondary" href="#/settings">
            Connect in Settings
          </a>
        </section>
      </div>
    </>
  );
}
