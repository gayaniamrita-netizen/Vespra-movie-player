import { useState } from 'react';
import { Pause, Play, RefreshCw, Smartphone } from 'lucide-react';
import { MediaItem } from '../../utils/libraryEngine';
import { formatTimecode, nextPairingCode } from '../../utils/scrollMath';

interface PhoneCompanionViewProps {
  sharingEnabled: boolean;
  onToggleSharing: () => void;
  activeResumeItem: MediaItem | undefined;
  onAdvancePhoneProgress: (mediaId: string, nextSeconds: number) => void;
}

const QR_CELLS: Array<[number, number]> = [
  [0,0],[1,0],[2,0],[3,0],[4,0],[5,0],[6,0],
  [0,1],[6,1],[0,2],[2,2],[3,2],[4,2],[6,2],
  [0,3],[2,3],[3,3],[4,3],[6,3],[0,4],[2,4],[3,4],[4,4],[6,4],
  [0,5],[6,5],[0,6],[1,6],[2,6],[3,6],[4,6],[5,6],[6,6],
  [14,0],[15,0],[16,0],[17,0],[18,0],[19,0],[20,0],
  [14,1],[20,1],[14,2],[16,2],[17,2],[18,2],[20,2],
  [14,3],[16,3],[17,3],[18,3],[20,3],[14,4],[16,4],[17,4],[18,4],[20,4],
  [14,5],[20,5],[14,6],[15,6],[16,6],[17,6],[18,6],[19,6],[20,6],
  [0,14],[1,14],[2,14],[3,14],[4,14],[5,14],[6,14],
  [0,15],[6,15],[0,16],[2,16],[3,16],[4,16],[6,16],
  [0,17],[2,17],[3,17],[4,17],[6,17],[0,18],[2,18],[3,18],[4,18],[6,18],
  [0,19],[6,19],[0,20],[1,20],[2,20],[3,20],[4,20],[5,20],[6,20],
  [8,0],[10,0],[12,0],[9,1],[11,1],[8,2],[10,2],[11,2],[12,2],
  [9,3],[12,3],[8,4],[10,4],[11,4],[8,6],[10,6],[12,6],
  [0,8],[2,8],[4,8],[6,8],[8,8],[9,8],[11,8],[13,8],[15,8],[17,8],[19,8],
  [1,9],[5,9],[7,9],[10,9],[12,9],[14,9],[16,9],[18,9],[20,9],
  [0,10],[3,10],[6,10],[8,10],[11,10],[13,10],[15,10],[19,10],
  [2,11],[4,11],[7,11],[9,11],[12,11],[16,11],[18,11],[20,11],
  [0,12],[1,12],[5,12],[6,12],[8,12],[10,12],[12,12],[14,12],[17,12],[19,12],
  [9,13],[11,13],[13,13],[15,13],[18,13],[20,13],
  [8,14],[10,14],[12,14],[14,14],[16,14],[17,14],[19,14],
  [9,15],[11,15],[13,15],[16,15],[18,15],[20,15],
  [8,16],[10,16],[14,16],[15,16],[16,16],[19,16],
  [9,17],[12,17],[13,17],[17,17],[20,17],
  [8,18],[11,18],[14,18],[16,18],[18,18],[19,18],
  [10,19],[12,19],[15,19],[17,19],
  [8,20],[9,20],[11,20],[13,20],[15,20],[18,20],[20,20],
];

export function PhoneCompanionView({
  sharingEnabled,
  onToggleSharing,
  activeResumeItem,
  onAdvancePhoneProgress,
}: PhoneCompanionViewProps) {
  const [pairingCode, setPairingCode] = useState('418 207');
  const [phonePlaying, setPhonePlaying] = useState(false);

  const resumeTitle = activeResumeItem?.title ?? 'The Long Tide';
  const resumeSeconds = activeResumeItem?.progressSeconds ?? 3492;
  const resumeArt = activeResumeItem?.artClass ?? 'art-tide';

  return (
    <div className="space-y-8 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#F3EFF8]">
            Phone & tablet sharing
          </h1>
          <p className="text-sm text-[#B9B2CE]">
            Stream your library across your home Wi-Fi and pick up right where
            you paused on the PC.
          </p>
        </div>

        <button
          type="button"
          aria-pressed={sharingEnabled}
          onClick={onToggleSharing}
          className={`px-4 py-2 rounded-lg text-sm font-semibold border transition-colors ${
            sharingEnabled
              ? 'bg-[#F3EFF8] text-[#0E0C16] border-[#F3EFF8]'
              : 'bg-[#1C1929] text-[#B9B2CE] border-white/10 hover:text-white'
          }`}
        >
          {sharingEnabled ? 'Home sharing on' : 'Home sharing off'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
        {/* Pairing Controls */}
        <div className="rounded-2xl border border-white/10 bg-[#1C1929]/55 p-6 space-y-6">
          <div className="flex flex-col sm:flex-row items-center gap-6">
            <div className="w-40 h-40 shrink-0 rounded-xl overflow-hidden border border-white/10">
              <svg
                viewBox="-2 -2 25 25"
                shapeRendering="crispEdges"
                className="w-full h-full"
                aria-label="Local Wi-Fi pairing QR code"
              >
                <rect x="-2" y="-2" width="25" height="25" fill="#F3EFF8" />
                <g fill="#0E0C16">
                  {QR_CELLS.map(([x, y]) => (
                    <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" />
                  ))}
                </g>
              </svg>
            </div>

            <div className="space-y-3 text-center sm:text-left">
              <p className="text-xs font-medium text-[#B9B2CE]">
                Local Wi-Fi pairing code
              </p>
              <p className="text-3xl font-semibold text-[#F3EFF8] tracking-widest tabular-nums">
                {sharingEnabled ? pairingCode : '--- ---'}
              </p>
              <button
                type="button"
                disabled={!sharingEnabled}
                onClick={() => setPairingCode((prev) => nextPairingCode(prev))}
                className="px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-[#F3EFF8] hover:bg-white/10 disabled:opacity-40 inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Generate new code
              </button>
            </div>
          </div>

          <div className="border-t border-white/10 pt-4 space-y-2 text-sm text-[#B9B2CE]">
            <div className="flex items-center gap-2 text-[#F3EFF8] font-medium">
              <Smartphone className="w-4 h-4 text-[#FFD592]" />
              <span>Paired devices on local network</span>
            </div>
            <p className="text-xs">
              {sharingEnabled
                ? '1 device connected · Living Room Tablet (192.168.1.42) · Playback sync active'
                : 'Turn on Home sharing to allow phones and tablets on your Wi-Fi to connect.'}
            </p>
          </div>
        </div>

        {/* Live Handset Companion Sync Preview */}
        <div className="rounded-2xl border border-white/10 bg-[#1C1929]/55 p-6 flex flex-col items-center">
          <p className="text-xs font-medium text-[#B9B2CE] mb-4">
            Live mobile companion sync (updates PC resume timestamp)
          </p>
          <div className="w-64 rounded-[34px] p-2.5 bg-[#15121F] border border-white/15 shadow-2xl">
            <div className="rounded-[26px] bg-[#0B0A12] p-3.5 space-y-3">
              <div
                className={`relative h-44 rounded-xl overflow-hidden p-4 flex flex-col justify-end ${resumeArt}`}
              >
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
                <div className="relative z-10">
                  <p className="text-base font-semibold text-[#F3EFF8]">
                    {resumeTitle}
                  </p>
                  <p className="text-xs text-[#FFD592] tabular-nums">
                    Resume {formatTimecode(resumeSeconds)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={!sharingEnabled || !activeResumeItem}
                onClick={() => {
                  const nextState = !phonePlaying;
                  setPhonePlaying(nextState);
                  if (activeResumeItem) {
                    onAdvancePhoneProgress(
                      activeResumeItem.id,
                      resumeSeconds + 45
                    );
                  }
                }}
                className="w-full py-2.5 rounded-lg bg-[#F3EFF8] text-[#0E0C16] text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-40 hover:bg-white transition-colors"
              >
                {phonePlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    Pause & save to PC (+45s)
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Continue on phone (+45s)
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
