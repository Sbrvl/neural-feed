import { NOTIFICATIONS, REMINDERS } from '../data';
import { Mark, Icon } from '../icons';
import { AppIcon } from '../mac/AppIcon';
import { Button } from '../ui';

/**
 * A macOS notification. From the extension, Chrome is the sending app and our mark is the content
 * image; from the Mac app (D44), NeuralFeed sends it under its own icon. One line of behaviour, never guilt.
 */
export function MacNotification({
  title,
  body,
  time = 'now',
  source = 'chrome',
  actions,
}: {
  title: string;
  body: string;
  time?: string;
  source?: 'chrome' | 'app';
  actions?: string[];
}) {
  const app = source === 'app';
  return (
    <div className={`macnote${app ? ' macnote-native' : ''}`} role="img" aria-label={`Notification from NeuralFeed: ${title}. ${body}`}>
      <span className="macnote-app" aria-hidden="true">
        {app ? <AppIcon size={32} /> : <Icon name="external" size={14} />}
      </span>
      <div className="macnote-text">
        <p className="macnote-head">
          <span>{app ? 'NeuralFeed' : 'Google Chrome · NeuralFeed'}</span>
          <span className="macnote-time">{time}</span>
        </p>
        <p className="macnote-title">{title}</p>
        <p className="macnote-body">{body}</p>
      </div>
      {!app && (
        <span className="macnote-image" aria-hidden="true">
          <Mark size={36} />
        </span>
      )}
      {actions && (
        <span className="macnote-actions" aria-hidden="true">
          {actions.map((a) => (
            <span key={a} className="macnote-action">
              {a}
            </span>
          ))}
        </span>
      )}
    </div>
  );
}

/** A behaviour reminder delivered as the in-page card, where a platform allows it. */
export function ReminderCard({ text, when }: { text: string; when: string }) {
  return (
    <aside className="nudge nudge-static reminder-card" role="status" aria-label="NeuralFeed reminder">
      <header className="nudge-head">
        <Mark size={16} />
        <span>Your reminder · {when.toLowerCase()}</span>
        <button type="button" className="nudge-close" aria-label="Dismiss">
          <Icon name="close" size={14} />
        </button>
      </header>
      <p className="nudge-title">{text}</p>
      <div className="nudge-actions">
        {REMINDER_ACTIONS.map((a) => (
          <Button key={a} className="nudge-answer">
            {a}
          </Button>
        ))}
      </div>
    </aside>
  );
}

/** The one action pair every reminder carries, in the browser and on the Mac. */
export const REMINDER_ACTIONS = ['Done', 'Snooze 30 min'];

const RULES = [
  'One line about what happened. No exclamation marks, no emoji.',
  'Behaviour only: minutes, modes, sites. Never a judgement of the person.',
  'Nothing for a missed day or a missed goal. No streaks.',
  'Every notification is opt-in except the Sunday readout, and each can be turned off from the notification.',
  'At most one reminder every 10 minutes; nudges at most one every 15.',
];

export function NotificationsBoard() {
  const behaviour = REMINDERS.find((r) => r.kind === 'behaviour')!;
  return (
    <div className="board">
      <div className="board-head">
        <p className="eyebrow">Notifications · macOS, as Chrome delivers them</p>
        <h1 className="board-title">One line, then out of the way</h1>
      </div>
      <div className="board-row board-row-notes">
        <div className="board-col">
          <figure className="board-item">
            <MacNotification title={NOTIFICATIONS.evening.title} body={NOTIFICATIONS.evening.body} time="Preview" />
            <figcaption>Evening wrap-up · opt-in, at a time you choose</figcaption>
          </figure>
          <figure className="board-item">
            <MacNotification title={NOTIFICATIONS.weekly.title} body={NOTIFICATIONS.weekly.body} time="Sunday" />
            <figcaption>Sunday readout · opens the week with one suggested goal</figcaption>
          </figure>
          <figure className="board-item">
            <MacNotification title={NOTIFICATIONS.goal.title} body={NOTIFICATIONS.goal.body} time="16:02" />
            <figcaption>Goal met · opt-in, once; nothing is sent when a goal is missed</figcaption>
          </figure>
          <figure className="board-item">
            <MacNotification title={NOTIFICATIONS.focusEnd.title} body={NOTIFICATIONS.focusEnd.body} time={NOTIFICATIONS.focusEnd.time} />
            <figcaption>Focus timer ended</figcaption>
          </figure>
          <figure className="board-item">
            <MacNotification title="Reminder" body="14:00 weekdays: what is the plan for the afternoon?" time="14:00" actions={REMINDER_ACTIONS} />
            <figcaption>Time reminder, in your words</figcaption>
          </figure>
        </div>
        <div className="board-col">
          <figure className="board-item">
            <ReminderCard text={behaviour.text.endsWith('?') ? behaviour.text : behaviour.text + '.'} when={behaviour.when} />
            <figcaption>Behaviour reminder as a card on the page (never on LinkedIn)</figcaption>
          </figure>
          <section className="rules-card" aria-labelledby="rules-title">
            <h2 id="rules-title" className="panel-title">
              Copy rules
            </h2>
            <ul className="ticks">
              {RULES.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
