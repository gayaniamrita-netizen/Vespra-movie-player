import { useEffect, useRef, useState } from 'react';
import { REVEAL_SHOTS } from '../data/vesperaContent';

export function Hero() {
  const [ready, setReady] = useState(false);
  const irisRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer = window.matchMedia('(pointer: fine)').matches;

    if (reduced || !finePointer) {
      return () => cancelAnimationFrame(id);
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!irisRef.current) return;
      const x = e.clientX / window.innerWidth - 0.5;
      irisRef.current.style.setProperty('--tilt', `${(x * 14).toFixed(2)}deg`);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, []);

  return (
    <section className="hero">
      <div className="hero-ambient" aria-hidden="true">
        <img
          src={REVEAL_SHOTS[0].src}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
        />
      </div>
      <div className="hero-copy">
        <h1 className="hero-title">Every film you own, in one quiet place.</h1>
        <p className="hero-lede">
          Vespera is a video library and player for Windows. Point it at your
          folders and it finds your films and shows, dresses them in artwork,
          plays almost anything and remembers exactly where you stopped.
        </p>
        <div className="hero-actions">
          <a className="button" href="#inside">
            Look inside
          </a>
          <p className="hero-status">
            In private preview · Opening to everyone soon
          </p>
        </div>
      </div>
      <div className={`hero-iris ${ready ? 'ready' : ''}`} aria-hidden="true">
        <svg ref={irisRef} className="iris" viewBox="0 0 1024 1024">
          <use href="#iris-blades" />
        </svg>
        <div className="iris-glow" />
      </div>
    </section>
  );
}
