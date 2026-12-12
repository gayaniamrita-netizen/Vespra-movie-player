interface NavbarProps {
  solid: boolean;
  isLicenceView: boolean;
  onOpenApp?: () => void;
  onBackToSite: () => void;
}

export function Navbar({
  solid,
  isLicenceView,
  onOpenApp,
  onBackToSite,
}: NavbarProps) {
  return (
    <header className="nav" data-solid={solid || isLicenceView ? 'true' : 'false'}>
      <a
        className="brand"
        href="#top"
        aria-label="Vespera, back to top"
        onClick={(e) => {
          if (isLicenceView) {
            e.preventDefault();
            onBackToSite();
          }
        }}
      >
        <svg className="brand-mark" viewBox="0 0 1024 1024" aria-hidden="true">
          <use href="#iris-tile" />
        </svg>
        <span>Vespera</span>
      </a>

      {isLicenceView ? (
        <>
          <nav className="nav-links" aria-label="Sections">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                onBackToSite();
              }}
            >
              Overview
            </a>
          </nav>
          <button type="button" className="nav-cta" onClick={onBackToSite}>
            Back to site
          </button>
        </>
      ) : (
        <>
          <nav className="nav-links" aria-label="Sections">
            <a href="#look">Tour</a>
            <a href="#features">Features</a>
            <a href="#phone">Phone</a>
            <a href="#maker">Maker</a>
          </nav>
          {onOpenApp ? (
            <button type="button" className="nav-cta" onClick={onOpenApp}>
              Open player
            </button>
          ) : (
            <a className="nav-cta" href="#inside">
              Look inside
            </a>
          )}
        </>
      )}
    </header>
  );
}
