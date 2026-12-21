export default function Artwork() {
  return (
    <svg className="art" viewBox="0 0 320 138" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="paper" x2=".5" y2="1">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#fff6ea" />
        </linearGradient>
        <linearGradient id="blue" x2=".4" y2="1">
          <stop stopColor="#93c7ff" />
          <stop offset="1" stopColor="#4389fd" />
        </linearGradient>
        <linearGradient id="green" x2=".6" y2="1">
          <stop stopColor="#86e4ae" />
          <stop offset="1" stopColor="#24b67b" />
        </linearGradient>
        <linearGradient id="pdf" x2="0" y2="1">
          <stop stopColor="#ff884f" />
          <stop offset="1" stopColor="#ff551e" />
        </linearGradient>
        <filter id="lift" x="-80%" y="-60%" width="260%" height="250%">
          <feDropShadow
            dx="0"
            dy="5"
            stdDeviation="5"
            floodColor="#76350c"
            floodOpacity=".17"
          />
          <feDropShadow
            dx="0"
            dy="1"
            stdDeviation="1"
            floodColor="#8e4b24"
            floodOpacity=".14"
          />
        </filter>
        <path
          id="sheet"
          d="M12 0H52L78 26V86Q78 98 66 98H12Q0 98 0 86V12Q0 0 12 0Z"
        />
        <path id="fold" d="M52 0V16Q52 26 62 26H78Z" />
        <path id="star" d="M0-10Q1-1 9 0Q1 1 0 10Q-1 1-9 0Q-1-1 0-10" />
      </defs>
      <g
        stroke="#ffa472"
        strokeWidth="1.6"
        strokeDasharray="4 5"
        strokeLinecap="round"
      >
        <path d="M4 93Q40 100 42 76C43 58 23 64 33 76Q43 88 82 70" />
        <path d="M242 78Q278 94 288 69C295 49 269 57 281 72Q292 85 316 75" />
      </g>
      <g fill="#ff873c">
        <use href="#star" transform="translate(65 32)" />
        <use href="#star" transform="translate(251 25) scale(.7)" />
        <use href="#star" transform="translate(268 105) scale(.6)" />
        <circle cx="54" cy="108" r="2.4" />
        <circle cx="271" cy="40" r="2.5" />
      </g>
      <g
        transform="translate(62 44) rotate(-15) scale(.86)"
        filter="url(#lift)"
      >
        <use href="#sheet" fill="url(#blue)" stroke="#3988f4" />
        <use href="#fold" fill="#c4e3ff" />
        <rect x="11" y="33" width="52" height="46" rx="7" fill="white" />
        <circle cx="26" cy="47" r="5" fill="#80b9ff" />
        <path
          d="M15 68L25 58Q28 55 31 58L36 63L46 50Q49 47 52 51L59 60V72Q59 75 56 75H18Q15 75 15 72Z"
          fill="#619eff"
        />
      </g>
      <g
        transform="translate(193 26) rotate(15) scale(.86)"
        filter="url(#lift)"
      >
        <use href="#sheet" fill="url(#green)" stroke="#28b272" />
        <use href="#fold" fill="#c4f7da" />
        <rect x="15" y="32" width="48" height="46" rx="5" fill="white" />
        <path
          d="M15 45H63M15 56H63M15 67H63M32 45V78M48 45V78"
          stroke="#4bc78f"
          strokeWidth="3"
        />
      </g>
      <g transform="translate(119 12) scale(1.05)" filter="url(#lift)">
        <use href="#sheet" fill="url(#paper)" stroke="#ffd1ac" />
        <use href="#fold" fill="#ffb881" filter="url(#lift)" />
        <path
          d="M15 21H37M15 30H43M15 39H58"
          stroke="#ffccaa"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <rect x="8" y="52" width="62" height="32" rx="7" fill="url(#pdf)" />
        <text
          x="39"
          y="75"
          fill="white"
          fontSize="19"
          fontWeight="800"
          textAnchor="middle"
        >
          PDF
        </text>
      </g>
    </svg>
  );
}
