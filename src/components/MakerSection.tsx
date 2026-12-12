export function MakerSection() {
  return (
    <section className="maker" id="maker">
      <p className="maker-lead">Designed and built, every screen and every line, by</p>
      <h2 className="maker-name" aria-label="l.soren">
        <span aria-hidden="true">l.s</span>
        <svg className="maker-o" viewBox="0 0 1024 1024" aria-hidden="true">
          <use href="#iris-blades" />
        </svg>
        <span aria-hidden="true">ren</span>
      </h2>
      <p className="maker-note">
        Vespera is an independent piece of software, made by one person who
        watches too many films at night and wanted a better place to keep them.
      </p>
    </section>
  );
}
