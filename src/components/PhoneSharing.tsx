import { useState } from 'react';
import { nextPairingCode } from '../utils/scrollMath';

const QR_MATRIX: Array<[number, number]> = [
  // Top-left finder
  [0,0],[1,0],[2,0],[3,0],[4,0],[5,0],[6,0],
  [0,1],[6,1],
  [0,2],[2,2],[3,2],[4,2],[6,2],
  [0,3],[2,3],[3,3],[4,3],[6,3],
  [0,4],[2,4],[3,4],[4,4],[6,4],
  [0,5],[6,5],
  [0,6],[1,6],[2,6],[3,6],[4,6],[5,6],[6,6],
  // Top-right finder
  [14,0],[15,0],[16,0],[17,0],[18,0],[19,0],[20,0],
  [14,1],[20,1],
  [14,2],[16,2],[17,2],[18,2],[20,2],
  [14,3],[16,3],[17,3],[18,3],[20,3],
  [14,4],[16,4],[17,4],[18,4],[20,4],
  [14,5],[20,5],
  [14,6],[15,6],[16,6],[17,6],[18,6],[19,6],[20,6],
  // Bottom-left finder
  [0,14],[1,14],[2,14],[3,14],[4,14],[5,14],[6,14],
  [0,15],[6,15],
  [0,16],[2,16],[3,16],[4,16],[6,16],
  [0,17],[2,17],[3,17],[4,17],[6,17],
  [0,18],[2,18],[3,18],[4,18],[6,18],
  [0,19],[6,19],
  [0,20],[1,20],[2,20],[3,20],[4,20],[5,20],[6,20],
  // Timing & data pattern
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

export function PhoneSharing() {
  const [pairingCode, setPairingCode] = useState('418 207');

  return (
    <section className="phone" id="phone">
      <div className="phone-copy">
        <h2>The film you started on the big screen, now in bed.</h2>
        <p>
          Turn on phone and tablet sharing and your PC becomes a small private
          cinema for the house. Scan a code once, and every phone on your Wi-Fi
          can browse your library and play it, picking up where the PC left
          off.
        </p>
        <ul className="plain">
          <li>The PC prepares the video, so the phone just plays it.</li>
          <li>Nothing leaves your home network.</li>
          <li>Pausing on the phone saves your place on the PC.</li>
        </ul>
      </div>

      <div className="phone-art">
        <div className="pair">
          <svg
            viewBox="-2 -2 25 25"
            shapeRendering="crispEdges"
            className="w-full aspect-square rounded-[10px]"
            aria-label="Local Wi-Fi pairing QR code"
          >
            <rect x="-2" y="-2" width="25" height="25" fill="#F3EFF8" />
            <g fill="#0E0C16">
              {QR_MATRIX.map(([x, y]) => (
                <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" />
              ))}
            </g>
          </svg>
          <span className="pair-label">Pairing code</span>
          <b className="pair-code tabular-nums">{pairingCode}</b>
          <button
            type="button"
            className="pair-refresh"
            onClick={() => setPairingCode((prev) => nextPairingCode(prev))}
          >
            New pairing code
          </button>
        </div>

        <div className="handset" aria-hidden="true">
          <div className="handset-screen">
            <div className="hs-hero art art-tide">
              <b>The Long Tide</b>
              <em className="tabular-nums">Resume 1:12:40</em>
            </div>
            <div className="hs-row">
              <i className="art art-rain" />
              <i className="art art-moons" />
              <i className="art art-glass" />
            </div>
            <div className="hs-row">
              <i className="art art-ember" />
              <i className="art art-orchard" />
              <i className="art art-harbour" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
