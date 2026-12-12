import { QUIET_PROMISES } from '../data/vesperaContent';

export function QuietPromises() {
  return (
    <section className="quiet">
      <h2>Quiet by design.</h2>
      <dl className="promises">
        {QUIET_PROMISES.map((item) => (
          <div key={item.title}>
            <dt>{item.title}</dt>
            <dd>{item.body}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
