import { Settings } from '../Settings';

export function SettingsPage({ onError }: { onError: (message: string | null) => void }) {
  return (
    <>
      <header className="page-head">
        <h1 className="t-title-1">Settings</h1>
        <p className="page-sub">Everything here stays on this Mac.</p>
      </header>
      <div className="card settings-card">
        <Settings onError={onError} />
      </div>
    </>
  );
}
