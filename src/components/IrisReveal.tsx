import { useEffect, useRef, useState } from 'react';
import { REVEAL_SHOTS } from '../data/vesperaContent';
import { computeRevealProgress } from '../utils/scrollMath';

export function IrisReveal() {
  const revealRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [activeShot, setActiveShot] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced && stageRef.current) {
      stageRef.current.style.setProperty('--p', '1');
      return;
    }

    let ticking = false;
    const updateProgress = () => {
      ticking = false;
      if (!revealRef.current || !stageRef.current) return;
      const rect = revealRef.current.getBoundingClientRect();
      const p = computeRevealProgress(rect.top, rect.height, window.innerHeight);
      stageRef.current.style.setProperty('--p', p.toFixed(4));
    };

    const onScrollOrResize = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(updateProgress);
      }
    };

    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    updateProgress();

    return () => {
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, []);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || REVEAL_SHOTS.length < 2) return;

    const el = stageRef.current;
    if (!el) return;

    let timer: number | undefined;
    let visible = false;

    const sync = () => {
      if (timer) window.clearInterval(timer);
      if (visible && !document.hidden) {
        timer = window.setInterval(() => {
          setActiveShot((prev) => (prev + 1) % REVEAL_SHOTS.length);
        }, 4500);
      }
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        sync();
      },
      { threshold: 0.35 }
    );
    observer.observe(el);
    document.addEventListener('visibilitychange', sync);

    return () => {
      if (timer) window.clearInterval(timer);
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  return (
    <section
      ref={revealRef}
      className="reveal"
      id="inside"
      aria-label="The Vespera window"
    >
      <div ref={stageRef} className="reveal-stage">
        <svg className="reveal-iris" viewBox="0 0 1024 1024" aria-hidden="true">
          <use href="#iris-blades" />
        </svg>
        <div
          className="window"
          role="img"
          aria-label="Vespera Home: the film you were watching, ready to resume, and everything you left part way"
        >
          {REVEAL_SHOTS.map((shot, idx) =>
            failedImages[idx] ? (
              <div
                key={shot.src}
                className={`shot art art-tide flex items-end p-8 ${
                  idx === activeShot ? 'is-on' : ''
                }`}
              >
                <span className="text-lg font-semibold text-white">
                  {shot.alt}
                </span>
              </div>
            ) : (
              <img
                key={shot.src}
                className={`shot ${idx === activeShot ? 'is-on' : ''}`}
                src={shot.src}
                alt={shot.alt}
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() =>
                  setFailedImages((prev) => ({ ...prev, [idx]: true }))
                }
              />
            )
          )}
        </div>
        <p className="reveal-caption">Your library, ready when you are.</p>
      </div>
    </section>
  );
}
