import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  COUCH_TITLES,
  FEATURE_TABS,
  FeatureTabId,
  LIBRARY_SAMPLES,
  STATS_SCREENSHOT,
  SUBTITLE_SAMPLES,
  WATCH_HISTORY,
} from '../data/vesperaContent';
import { formatTimecode, wrapIndex } from '../utils/scrollMath';

const TOTAL_SECONDS = 6870; // 1:54:30
const CHAPTER_MARKS = [18, 41, 63, 82];

export function FeatureTour() {
  const [activeTab, setActiveTab] = useState<FeatureTabId>('library');
  const [highlightedSample, setHighlightedSample] = useState<string>('tide');
  const [seekPercent, setSeekPercent] = useState<number>(51);
  const [activeSubtitleId, setActiveSubtitleId] = useState<string>('si');
  const [couchIndex, setCouchIndex] = useState<number>(0);
  const [statsImageError, setStatsImageError] = useState(false);

  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectTabByIndex = (idx: number, focus: boolean) => {
    const wrapped = wrapIndex(idx, FEATURE_TABS.length);
    setActiveTab(FEATURE_TABS[wrapped].id);
    if (focus) {
      tabRefs.current[wrapped]?.focus();
    }
  };

  const currentSeconds = Math.round((seekPercent / 100) * TOTAL_SECONDS);
  const activeSubtitle =
    SUBTITLE_SAMPLES.find((s) => s.id === activeSubtitleId) ?? SUBTITLE_SAMPLES[0];
  const activeCouchTitle = COUCH_TITLES[couchIndex];

  return (
    <section className="features" id="features">
      <div className="section-head">
        <h2>Made for the hour after the lights go down.</h2>
        <p>Everything a night in needs, and nothing that gets in the way of it.</p>
      </div>

      <div className="tour">
        <div
          className="tour-list"
          role="tablist"
          aria-label="Features"
          aria-orientation="vertical"
        >
          {FEATURE_TABS.map((tab, idx) => {
            const isSelected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                ref={(node) => {
                  tabRefs.current[idx] = node;
                }}
                type="button"
                role="tab"
                id={`t-${tab.id}`}
                aria-controls={`p-${tab.id}`}
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => selectTabByIndex(idx, false)}
                onKeyDown={(e) => {
                  const delta = {
                    ArrowDown: 1,
                    ArrowRight: 1,
                    ArrowUp: -1,
                    ArrowLeft: -1,
                  }[e.key];
                  if (delta !== undefined) {
                    e.preventDefault();
                    selectTabByIndex(idx + delta, true);
                  } else if (e.key === 'Home') {
                    e.preventDefault();
                    selectTabByIndex(0, true);
                  } else if (e.key === 'End') {
                    e.preventDefault();
                    selectTabByIndex(FEATURE_TABS.length - 1, true);
                  }
                }}
              >
                <strong>{tab.title}</strong>
                <span>
                  <em>{tab.summary}</em>
                </span>
              </button>
            );
          })}
        </div>

        <div className="tour-stage">
          {/* Library Panel */}
          <div
            className="panel"
            role="tabpanel"
            id="p-library"
            aria-labelledby="t-library"
            hidden={activeTab !== 'library'}
          >
            <div className="match">
              <div className="match-files" aria-label="File names on disk">
                {LIBRARY_SAMPLES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="match-file-btn"
                    data-active={highlightedSample === item.id ? 'true' : 'false'}
                    onClick={() => setHighlightedSample(item.id)}
                  >
                    {item.filename}
                  </button>
                ))}
              </div>
              <div className="match-arrow" aria-hidden="true" />
              <div className="match-cards" aria-label="What Vespera shows">
                {LIBRARY_SAMPLES.map((item) => (
                  <div
                    key={item.id}
                    className="mcard"
                    data-active={highlightedSample === item.id ? 'true' : 'false'}
                  >
                    <i className={`art ${item.artClass}`} aria-hidden="true" />
                    <span>
                      <b>{item.title}</b>
                      {item.meta}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Player Panel */}
          <div
            className="panel"
            role="tabpanel"
            id="p-player"
            aria-labelledby="t-player"
            hidden={activeTab !== 'player'}
          >
            <div className="screen art art-tide">
              <div className="badges">4K · Dolby Vision · Atmos</div>
              <div className="hud">
                <div className="seek">
                  <div
                    className="seek-thumb art art-tide"
                    style={{ left: `${Math.min(86, Math.max(14, seekPercent))}%` }}
                  >
                    <span className="tabular-nums">
                      {formatTimecode(currentSeconds)}
                    </span>
                  </div>
                  <div className="seek-track">
                    <i
                      className="seek-fill"
                      style={{ width: `${seekPercent}%` }}
                    />
                    {CHAPTER_MARKS.map((mark) => (
                      <i
                        key={mark}
                        className="ch"
                        style={{ left: `${mark}%` }}
                      />
                    ))}
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={95}
                    value={seekPercent}
                    aria-label="Scrub player timeline"
                    onChange={(e) => setSeekPercent(Number(e.target.value))}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>
                <div className="hud-row">
                  <span>The Long Tide</span>
                  <span className="tabular-nums">
                    {formatTimecode(currentSeconds)} / {formatTimecode(TOTAL_SECONDS)}
                  </span>
                </div>
              </div>
            </div>
            <div className="panel-controls" aria-label="Jump to chapter">
              {CHAPTER_MARKS.map((mark, idx) => (
                <button
                  key={mark}
                  type="button"
                  className="seg-btn"
                  aria-pressed={Math.abs(seekPercent - mark) <= 2}
                  onClick={() => setSeekPercent(mark)}
                >
                  Chapter {idx + 1}
                </button>
              ))}
            </div>
          </div>

          {/* Subtitles Panel */}
          <div
            className="panel"
            role="tabpanel"
            id="p-subs"
            aria-labelledby="t-subs"
            hidden={activeTab !== 'subs'}
          >
            <div className="screen art art-rain">
              <div className="sub-note">{activeSubtitle.note}</div>
              <div className="sub-lines">
                <span className="sub-en">{activeSubtitle.original}</span>
                <span className="sub-si" lang={activeSubtitle.langCode}>
                  {activeSubtitle.translated}
                </span>
              </div>
            </div>
            <div className="panel-controls" aria-label="Subtitle language">
              {SUBTITLE_SAMPLES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  className="seg-btn"
                  aria-pressed={sample.id === activeSubtitleId}
                  onClick={() => setActiveSubtitleId(sample.id)}
                >
                  {sample.language}
                </button>
              ))}
            </div>
          </div>

          {/* Couch Panel */}
          <div
            className="panel"
            role="tabpanel"
            id="p-couch"
            aria-labelledby="t-couch"
            hidden={activeTab !== 'couch'}
          >
            <div className={`screen art ${activeCouchTitle.artClass} couch`}>
              <div className="title-card">
                <span>{activeCouchTitle.kicker}</span>
                <strong>{activeCouchTitle.title}</strong>
                <small>{activeCouchTitle.runtime}</small>
              </div>
              <div className="pad">
                <button
                  type="button"
                  className="pad-btn"
                  aria-label="Previous title on couch queue"
                  onClick={() =>
                    setCouchIndex((prev) => wrapIndex(prev - 1, COUCH_TITLES.length))
                  }
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  className="pad-btn"
                  aria-label="Next title on couch queue"
                  onClick={() =>
                    setCouchIndex((prev) => wrapIndex(prev + 1, COUCH_TITLES.length))
                  }
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Stats Panel */}
          <div
            className="panel"
            role="tabpanel"
            id="p-stats"
            aria-labelledby="t-stats"
            hidden={activeTab !== 'stats'}
          >
            <div className="history">
              <div className="history-shot">
                {statsImageError ? (
                  <div className="art art-ember p-6">
                    <strong className="text-base text-white">
                      30-day watch history
                    </strong>
                    <p className="text-xs text-[#B9B2CE]">
                      Watch time today, this week, and this month across your library.
                    </p>
                  </div>
                ) : (
                  <img
                    src={STATS_SCREENSHOT}
                    alt="Vespera Stats: watch time today, this week and this month, a 30-day chart and when you usually watch"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setStatsImageError(true)}
                  />
                )}
              </div>
              <div className="history-day">Tonight</div>
              {WATCH_HISTORY.map((entry) => (
                <div key={entry.id} className="history-row">
                  <i className={`art ${entry.artClass}`} aria-hidden="true" />
                  <span>
                    <b>{entry.title}</b>
                    {entry.detail}
                  </span>
                  <em data-done={entry.done ? 'true' : 'false'}>{entry.status}</em>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
