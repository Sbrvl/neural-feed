import { Icon, type IconName } from '../icons';

/** A page that a later PR fills in, saying plainly what will be there. */
export function Placeholder({
  title,
  icon,
  lead,
  detail,
}: {
  title: string;
  icon: IconName;
  lead: string;
  detail: string;
}) {
  return (
    <>
      <header className="page-head">
        <h1 className="t-title-1">{title}</h1>
      </header>
      <section className="card placeholder">
        <span className="placeholder-icon" aria-hidden="true">
          <Icon name={icon} size={20} />
        </span>
        <p className="placeholder-lead">{lead}</p>
        <p className="placeholder-detail">{detail}</p>
      </section>
    </>
  );
}
