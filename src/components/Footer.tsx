interface FooterProps {
  onOpenLicence: () => void;
}

export function Footer({ onOpenLicence }: FooterProps) {
  return (
    <footer className="foot">
      <div className="foot-brand">
        <svg className="brand-mark" viewBox="0 0 1024 1024" aria-hidden="true">
          <use href="#iris-tile" />
        </svg>
        <span>© 2026 l.soren. All rights reserved.</span>
      </div>
      <p>
        Vespera is proprietary desktop software. Copying, redistributing, or
        reverse engineering the application is not permitted.{' '}
        <button type="button" className="foot-link" onClick={onOpenLicence}>
          Licence agreement
        </button>
      </p>
      <p className="foot-small">
        Vespera recognises film and series metadata locally and syncs only
        matched titles between your own Windows devices.
      </p>
    </footer>
  );
}
