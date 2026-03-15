import type { ReactNode } from 'react';

/**
 * Success or problem message. Problems are an amber callout with an icon and text: red is kept
 * for recording.
 */
export function Notice({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <div
      className={ok ? 'notice notice-success' : 'notice notice-error'}
      role={ok ? 'status' : 'alert'}
    >
      <span className="notice-icon" aria-hidden="true">
        {ok ? '✓' : '!'}
      </span>
      <div className="notice-body">{children}</div>
    </div>
  );
}
