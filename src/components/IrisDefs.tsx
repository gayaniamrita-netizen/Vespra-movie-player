export function IrisDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <linearGradient id="g-tile" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1C1929" />
          <stop offset="1" stopColor="#0A0910" />
        </linearGradient>
        <linearGradient
          id="g-b0"
          gradientUnits="userSpaceOnUse"
          x1="400"
          y1="190"
          x2="300"
          y2="740"
        >
          <stop offset="0" stopColor="#FF9C62" />
          <stop offset="1" stopColor="#F2576C" />
        </linearGradient>
        <linearGradient
          id="g-b1"
          gradientUnits="userSpaceOnUse"
          x1="470"
          y1="170"
          x2="800"
          y2="620"
        >
          <stop offset="0" stopColor="#FFD592" />
          <stop offset="1" stopColor="#FF9A5C" />
        </linearGradient>
        <linearGradient
          id="g-b2"
          gradientUnits="userSpaceOnUse"
          x1="820"
          y1="600"
          x2="300"
          y2="780"
        >
          <stop offset="0" stopColor="#F7737A" />
          <stop offset="1" stopColor="#C9325E" />
        </linearGradient>
        <mask
          id="m-cuts"
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="1024"
          height="1024"
        >
          <rect width="1024" height="1024" fill="#fff" />
          <g stroke="#000" strokeWidth="14" strokeLinecap="round" fill="none">
            <path d="M436.0 643.6 A250 250 0 0 1 248.8 751.7" />
            <path d="M436.0 380.4 A250 250 0 0 1 436.0 164.2" />
            <path d="M664.0 512.0 A250 250 0 0 1 851.2 620.1" />
          </g>
        </mask>
        <g id="iris-blades">
          <g mask="url(#m-cuts)">
            <path
              className="blade b1"
              d="M436.0 380.4 A250 250 0 0 1 436.0 164.2 A356 356 0 0 1 851.2 620.1 A250 250 0 0 0 664.0 512.0 Z"
              fill="url(#g-b1)"
            />
            <path
              className="blade b0"
              d="M436.0 643.6 A250 250 0 0 1 248.8 751.7 A356 356 0 0 1 436.0 164.2 A250 250 0 0 0 436.0 380.4 Z"
              fill="url(#g-b0)"
            />
            <path
              className="blade b2"
              d="M664.0 512.0 A250 250 0 0 1 851.2 620.1 A356 356 0 0 1 248.8 751.7 A250 250 0 0 0 436.0 643.6 Z"
              fill="url(#g-b2)"
            />
          </g>
        </g>
        <g id="iris-tile">
          <rect x="40" y="40" width="944" height="944" rx="224" fill="url(#g-tile)" />
          <rect
            x="42"
            y="42"
            width="940"
            height="940"
            rx="222"
            fill="none"
            stroke="#fff"
            strokeOpacity=".08"
            strokeWidth="6"
          />
          <use href="#iris-blades" />
        </g>
      </defs>
    </svg>
  );
}
