/** The paper cup, lying along the x axis: its bottom on the origin, its mouth to the right. Lit from above. */
export function CupDefs() {
  return (
    <defs>
      <linearGradient id="cup-body" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#e3ebfd" />
        <stop offset=".07" stopColor="#f8faff" />
        <stop offset=".24" stopColor="#fff" />
        <stop offset=".48" stopColor="#e4ecfd" />
        <stop offset=".74" stopColor="#b3c7f4" />
        <stop offset=".92" stopColor="#8ea9e8" />
        <stop offset="1" stopColor="#a9c0f4" />
      </linearGradient>
      <linearGradient id="cup-long" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#3f6fe0" stopOpacity=".34" />
        <stop offset=".16" stopColor="#3f6fe0" stopOpacity=".08" />
        <stop offset=".8" stopColor="#fff" stopOpacity="0" />
        <stop offset=".95" stopColor="#3f6fe0" stopOpacity=".2" />
        <stop offset="1" stopColor="#3f6fe0" stopOpacity=".32" />
      </linearGradient>
      <linearGradient id="cup-in" x1="0" y1="0" x2=".25" y2="1">
        <stop offset="0" stopColor="#4c74d8" />
        <stop offset=".45" stopColor="#86a5ea" />
        <stop offset="1" stopColor="#d7e3fd" />
      </linearGradient>
      <linearGradient id="cup-lip" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fff" />
        <stop offset=".5" stopColor="#f2f6ff" />
        <stop offset=".85" stopColor="#b9ccf7" />
        <stop offset="1" stopColor="#9db6ef" />
      </linearGradient>
      <g id="cup" fill="none">
        <path d="M0 -56L184 -80V80L0 56A15 56 0 0 1 0 -56Z" fill="url(#cup-body)" />
        <path d="M0 -56L184 -80V80L0 56A15 56 0 0 1 0 -56Z" fill="url(#cup-long)" />
        {/* The crimp round the bottom, the seam down the side, the shadow under the lip. */}
        <path d="M9 -57.2A15 57.2 0 0 0 9 57.2" stroke="#3f6cd8" strokeOpacity=".28" strokeWidth="1.4" />
        <path d="M10.6 -57.4A15 57.4 0 0 0 10.6 57.4" stroke="#fff" strokeOpacity=".7" strokeWidth="1.2" />
        <path d="M-3 24L162 36" stroke="#3f6cd8" strokeOpacity=".22" strokeWidth="1.3" />
        <path d="M-3 25.4L162 37.4" stroke="#fff" strokeOpacity=".6" />
        <path d="M176 -79A25 79 0 0 0 176 79" stroke="#2f5fd6" strokeOpacity=".24" strokeWidth="5" />
        <ellipse cx="184" rx="25" ry="80" fill="url(#cup-in)" />
        <path d="M184 -75A20 75 0 0 0 184 75A33 90 0 0 1 184 -75Z" fill="#2c57c9" fillOpacity=".2" />
        <ellipse cx="184" rx="25" ry="80" stroke="url(#cup-lip)" strokeWidth="7.5" />
        <path d="M184 -83.5A28.5 83.5 0 0 1 184 83.5" stroke="#fff" strokeOpacity=".75" strokeWidth="1.2" />
      </g>
    </defs>
  );
}

/** One cup with a name on it, in marker. `over`: turned past a quarter, so it's mirrored to keep its light side up. */
export function Cup({ name, over = false }: { name: string; over?: boolean }) {
  return (
    <>
      <use href="#cup" transform={over ? "scale(1 -1)" : undefined} />
      <text className="cup-name" transform={over ? "translate(92 14) rotate(180)" : "translate(88 -10)"} textAnchor="middle" dominantBaseline="central">
        {name}
      </text>
    </>
  );
}

/** A length of twine: the cord and its twist. */
export function Twine({ d, part, id, width }: { d: string; part: string; id?: string; width: number }) {
  return (
    <>
      <path id={id} data-part={`string-${part}`} d={d} fill="none" stroke="#f4f8ff" strokeWidth={width} strokeLinecap="round" />
      <path data-part={`twist-${part}`} d={d} fill="none" stroke="#5f86e6" strokeOpacity=".6" strokeWidth={width} strokeDasharray="1.5 4.5" />
    </>
  );
}
