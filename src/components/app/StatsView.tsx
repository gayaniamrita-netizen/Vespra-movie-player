import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  computeWatchStats,
  formatMinutesHuman,
  WatchSession,
} from '../../utils/libraryEngine';

interface StatsViewProps {
  sessions: WatchSession[];
  onClearHistory: () => void;
}

export function StatsView({ sessions, onClearHistory }: StatsViewProps) {
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);
  const stats = useMemo(() => computeWatchStats(sessions), [sessions]);

  const maxDaily = Math.max(
    60,
    ...stats.dailySeries.map((d) => d.minutes)
  );

  // Group sessions by dayLabel
  const grouped = useMemo(() => {
    const map = new Map<string, WatchSession[]>();
    for (const s of sessions) {
      const existing = map.get(s.dayLabel) ?? [];
      existing.push(s);
      map.set(s.dayLabel, existing);
    }
    return Array.from(map.entries());
  }, [sessions]);

  const hoveredEntry =
    hoveredDay !== null
      ? stats.dailySeries.find((d) => d.dayOffset === hoveredDay)
      : null;

  return (
    <div className="space-y-8 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#F3EFF8]">
            Watch history & stats
          </h1>
          <p className="text-sm text-[#B9B2CE]">
            Every evening remembered: what you watched, when, and for how long.
          </p>
        </div>

        {sessions.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="px-3.5 py-2 rounded-lg border border-white/10 bg-white/5 text-xs font-medium text-[#B9B2CE] hover:text-white flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear history
          </button>
        )}
      </div>

      {/* Summary Metric Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Tonight" value={formatMinutesHuman(stats.todayMinutes)} />
        <StatCard label="This week" value={formatMinutesHuman(stats.weekMinutes)} />
        <StatCard label="This month" value={formatMinutesHuman(stats.monthMinutes)} />
        <StatCard
          label="Completed"
          value={`${stats.completedCount} title${stats.completedCount === 1 ? '' : 's'}`}
        />
      </div>

      {/* 30-Day Activity Chart */}
      <div className="rounded-2xl border border-white/10 bg-[#1C1929]/55 p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-6">
          <div>
            <h2 className="text-base font-semibold text-[#F3EFF8]">
              Last 30 days
            </h2>
            <p className="text-xs text-[#B9B2CE]">
              Daily watch duration across films and episodes
            </p>
          </div>
          <span className="text-xs font-medium text-[#FFD592] tabular-nums">
            {hoveredEntry
              ? `${
                  hoveredEntry.dayOffset === 0
                    ? 'Today'
                    : `${hoveredEntry.dayOffset}d ago`
                }: ${formatMinutesHuman(hoveredEntry.minutes)}`
              : 'Hover a day to inspect'}
          </span>
        </div>

        <div className="h-44 flex items-end gap-1.5">
          {stats.dailySeries.map((day) => {
            const pct = Math.max(4, Math.round((day.minutes / maxDaily) * 100));
            const isActive = day.minutes > 0;
            return (
              <button
                key={day.dayOffset}
                type="button"
                aria-label={`${day.dayOffset === 0 ? 'Today' : `${day.dayOffset} days ago`}: ${day.minutes} minutes`}
                onMouseEnter={() => setHoveredDay(day.dayOffset)}
                onFocus={() => setHoveredDay(day.dayOffset)}
                onMouseLeave={() => setHoveredDay(null)}
                className="flex-1 h-full flex items-end group focus:outline-none"
              >
                <span
                  className="w-full rounded-t transition-opacity group-hover:opacity-100"
                  style={{
                    height: `${isActive ? pct : 4}%`,
                    background: isActive
                      ? 'linear-gradient(180deg, #FFD592 0%, #FF9A5C 48%, #C9325E 100%)'
                      : 'rgba(243, 239, 248, 0.08)',
                    opacity: hoveredDay === day.dayOffset ? 1 : isActive ? 0.85 : 0.6,
                  }}
                />
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex justify-between text-[11px] text-[#B9B2CE]/70 tabular-nums">
          <span>30 days ago</span>
          <span>15 days ago</span>
          <span>Today</span>
        </div>
      </div>

      {/* Watch History Timeline */}
      {grouped.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#1C1929]/50 p-10 text-center">
          <p className="text-base font-medium text-[#F3EFF8]">
            No watch sessions recorded yet
          </p>
          <p className="mt-1 text-sm text-[#B9B2CE]">
            Play any film or episode from your library and your evenings will
            appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map(([day, entries]) => (
            <div key={day} className="space-y-2.5">
              <h3 className="text-sm font-semibold text-[#F3EFF8]">{day}</h3>
              <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-[#1C1929]/45 overflow-hidden">
                {entries.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-4 px-4 py-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-8 h-11 rounded-md shrink-0 ${entry.artClass}`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F3EFF8] truncate">
                          {entry.title}
                        </p>
                        <p className="text-xs text-[#B9B2CE] truncate tabular-nums">
                          {entry.subtitle ? `${entry.subtitle} · ` : ''}
                          {entry.timeRange}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-semibold tabular-nums shrink-0 ${
                        entry.finished ? 'text-[#FFD592]' : 'text-[#B9B2CE]'
                      }`}
                    >
                      {entry.finished
                        ? 'Finished'
                        : `${entry.watchedMinutes} min`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#1C1929]/55 p-5">
      <p className="text-xs font-medium text-[#B9B2CE]">{label}</p>
      <p className="mt-2 text-2xl sm:text-3xl font-semibold text-[#F3EFF8] tabular-nums">
        {value}
      </p>
    </div>
  );
}
