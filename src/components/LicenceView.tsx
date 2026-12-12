interface LicenceViewProps {
  onBackToSite: () => void;
}

export function LicenceView({ onBackToSite }: LicenceViewProps) {
  return (
    <main className="legal-body">
      <h1>Licence agreement</h1>
      <p className="legal-date">Last updated 21 November 2026</p>
      <p>
        Vespera is proprietary software made by l.soren. Copyright © 2026
        l.soren. All rights reserved. Vespera is licensed to you, not sold.
      </p>

      <h2>What you may do</h2>
      <p>
        Install and use Vespera on your own computers for your own personal
        use, as long as you hold a valid licence or have been given preview
        access.
      </p>

      <h2>What you may not do</h2>
      <ul>
        <li>
          Copy, share, rent, sell, publish or redistribute Vespera or any part
          of it.
        </li>
        <li>
          Decompile, disassemble or reverse engineer it, or try to extract its
          source code, keys or assets, except where the law allows this despite
          this agreement.
        </li>
        <li>
          Remove or bypass its licence checks, update checks or copyright
          notices.
        </li>
        <li>Modify it or make derivative works based on it.</li>
      </ul>

      <h2>Ownership</h2>
      <p>
        Vespera, its name, logo, interface and design belong to l.soren.
        Components made by others remain under their own licences, which are
        listed inside the app under Settings, About, Licence and notices.
        Nothing in this agreement limits the rights those licences give you over
        those components.
      </p>

      <h2>No warranty</h2>
      <p>
        Vespera is provided as is, without warranty of any kind. l.soren is not
        liable for any damage arising from its use. You are responsible for what
        you play, stream or watch with it, and for following the laws where you
        live.
      </p>

      <h2>Ending</h2>
      <p>This licence ends automatically if you break these terms.</p>

      <p className="legal-foot">
        <button type="button" className="foot-link" onClick={onBackToSite}>
          Back to the site
        </button>
      </p>
    </main>
  );
}
