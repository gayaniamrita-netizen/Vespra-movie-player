import { useCallback, useEffect, useRef, useState } from 'react';
import { LOOK_SCREENS } from '../data/vesperaContent';
import { wrapIndex } from '../utils/scrollMath';

const CYCLE_MS = 6500;

export function CloserLook() {
  const [current, setCurrent] = useState(0);
  const [fill, setFill] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const stageRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pausedRef = useRef(false);
  const visibleRef = useRef(false);
  const startedRef = useRef(performance.now());
  const fillRef = useRef(0);
  const currentRef = useRef(0);

  const selectScreen = useCallback((nextIndex: number, shouldFocus: boolean) => {
    const wrapped = wrapIndex(nextIndex, LOOK_SCREENS.length);
    currentRef.current = wrapped;
    fillRef.current = 0;
    startedRef.current = performance.now();
    setCurrent(wrapped);
    setFill(0);
    if (shouldFocus) {
      tabRefs.current[wrapped]?.focus();
    }
  }, []);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setFill(1);
      return;
    }

    const el = stageRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        visibleRef.current = entry.isIntersecting;
        if (visibleRef.current) {
          startedRef.current = performance.now() - fillRef.current * CYCLE_MS;
        }
      },
      { threshold: 0.3 }
    );
    observer.observe(el);

    let rafId = 0;
    const tick = (now: number) => {
      if (pausedRef.current || !visibleRef.current || document.hidden) {
        startedRef.current = now - fillRef.current * CYCLE_MS;
      } else {
        const nextFill = Math.min(1, (now - startedRef.current) / CYCLE_MS);
        fillRef.current = nextFill;
        setFill(nextFill);
        if (nextFill >= 1) {
          selectScreen(currentRef.current + 1, false);
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [selectScreen]);

  return (
    <section className="look" id="look" aria-label="A closer look">
      <div className="section-head">
        <h2>See it the way you'll use it.</h2>
        <p>Real screens from Vespera, running on a real library.</p>
      </div>
      <div
        ref={stageRef}
        className="look-stage"
        onPointerEnter={() => {
          pausedRef.current = true;
        }}
        onPointerLeave={() => {
          pausedRef.current = false;
          startedRef.current = performance.now() - fillRef.current * CYCLE_MS;
        }}
        onFocusCapture={() => {
          pausedRef.current = true;
        }}
        onBlurCapture={() => {
          pausedRef.current = false;
        }}
      >
        <div className="look-frame">
          {LOOK_SCREENS.map((screen, idx) =>
            failedImages[screen.id] ? (
              <div
                key={screen.id}
                className={`look-shot art art-harbour flex flex-col justify-end p-8 ${
                  idx === current ? 'is-on' : ''
                }`}
              >
                <strong className="text-xl text-white">{screen.title}</strong>
                <p className="text-sm text-[#B9B2CE]">{screen.description}</p>
              </div>
            ) : (
              <img
                key={screen.id}
                className={`look-shot ${idx === current ? 'is-on' : ''}`}
                src={screen.image}
                alt={screen.alt}
                loading={idx === 0 ? 'eager' : 'lazy'}
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() =>
                  setFailedImages((prev) => ({ ...prev, [screen.id]: true }))
                }
              />
            )
          )}
        </div>

        <div className="look-tabs" role="tablist" aria-label="Screens">
          {LOOK_SCREENS.map((screen, idx) => {
            const isSelected = idx === current;
            return (
              <button
                key={screen.id}
                ref={(node) => {
                  tabRefs.current[idx] = node;
                }}
                type="button"
                role="tab"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                style={
                  isSelected
                    ? ({ '--fill': fill.toFixed(4) } as React.CSSProperties)
                    : undefined
                }
                onClick={() => selectScreen(idx, false)}
                onKeyDown={(e) => {
                  const delta = {
                    ArrowRight: 1,
                    ArrowDown: 1,
                    ArrowLeft: -1,
                    ArrowUp: -1,
                  }[e.key];
                  if (delta !== undefined) {
                    e.preventDefault();
                    selectScreen(current + delta, true);
                  }
                }}
              >
                <strong>{screen.title}</strong>
                <span>{screen.description}</span>
                <i className="look-bar" aria-hidden="true">
                  <i />
                </i>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
