import { useEffect, useState } from 'react';

interface PosterArtProps {
  title: string;
  subtitle?: string;
  artClass: string;
  posterUrl?: string;
  aspect?: 'poster' | 'landscape';
  progressRatio?: number;
  inLibrary?: boolean;
  watched?: boolean;
  isUpcoming?: boolean;
}

export function PosterArt({
  title,
  subtitle,
  artClass,
  posterUrl,
  aspect = 'poster',
  progressRatio = 0,
  inLibrary = false,
  watched = false,
  isUpcoming = false,
}: PosterArtProps) {
  const pct = Math.min(100, Math.max(0, Math.round(progressRatio * 100)));
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [posterUrl]);

  const showImg = Boolean(posterUrl && !imgFailed);

  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl border border-white/10 ${artClass} ${
        aspect === 'poster' ? 'aspect-[2/3]' : 'aspect-video'
      }`}
    >
      {showImg && (
        <img
          src={posterUrl}
          alt={title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}

      {/* Measured contrast scrim for legible bottom metadata */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: showImg
            ? 'linear-gradient(180deg, rgba(14,12,22,0.12) 0%, rgba(14,12,22,0.28) 48%, rgba(10,9,16,0.92) 100%)'
            : 'linear-gradient(180deg, rgba(14,12,22,0.08) 0%, rgba(14,12,22,0.22) 50%, rgba(10,9,16,0.88) 100%)',
        }}
      />

      {isUpcoming && (
        <div className="absolute top-2.5 left-2.5 z-10 rounded-md bg-[#FF9A5C] px-2 py-0.5 text-[11px] font-semibold text-[#0E0C16] shadow">
          Upcoming
        </div>
      )}

      {/* Top corner state text */}
      {(inLibrary || watched) && (
        <div className="absolute top-2.5 right-2.5 z-10 rounded-md bg-[#0E0C16]/85 px-2 py-0.5 text-[11px] font-medium text-[#FFD592] border border-white/10">
          {watched ? 'Watched' : 'In library'}
        </div>
      )}

      {/* Title lockup inside artwork */}
      <div className="absolute inset-x-0 bottom-0 z-10 p-3.5 flex flex-col gap-0.5">
        <span className="font-semibold leading-tight text-[#F3EFF8] text-sm line-clamp-2">
          {title}
        </span>
        {subtitle && (
          <span className="text-xs text-[#B9B2CE]/90 truncate">{subtitle}</span>
        )}
      </div>

      {/* Bottom resume progress strip */}
      {pct > 0 && pct < 98 && (
        <div
          className="absolute inset-x-0 bottom-0 z-20 h-1 bg-white/15"
          aria-label={`${pct}% watched`}
        >
          <div
            className="h-full"
            style={{
              width: `${pct}%`,
              background: 'var(--iris)',
            }}
          />
        </div>
      )}
    </div>
  );
}
