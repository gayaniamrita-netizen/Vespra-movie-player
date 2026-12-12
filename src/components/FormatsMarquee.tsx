import { SUPPORTED_FORMATS } from '../data/vesperaContent';

export function FormatsMarquee() {
  return (
    <section className="formats" aria-label="Formats Vespera plays">
      <div className="formats-track">
        <ul>
          {SUPPORTED_FORMATS.map((fmt) => (
            <li key={fmt}>{fmt}</li>
          ))}
        </ul>
        <ul aria-hidden="true">
          {SUPPORTED_FORMATS.map((fmt) => (
            <li key={`dup-${fmt}`}>{fmt}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
