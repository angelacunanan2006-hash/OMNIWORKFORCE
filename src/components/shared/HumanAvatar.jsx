import { useId } from "react";

// Deterministic illustrated corporate human avatars.
// Crisp vector portraits at any size (22px–64px), zero external network calls.
const FEMALE_FIRST_NAMES = new Set([
  "maria",
  "jasmine",
  "clarissa",
  "andrea",
  "sofia",
  "angela",
  "camille",
  "patricia",
  "bianca",
  "elaine",
  "grace",
  "michelle",
  "hannah",
  "sarah",
  "bea",
  "beatriz",
  "nicole",
  "karen",
  "anne",
  "anna",
  "joy",
  "lea",
  "nina",
  "mae",
  "ella",
  "chloe",
  "diana",
  "rachel",
  "tricia",
  "katrina",
  "kathleen",
  "kristine",
  "angelica",
  "daniela",
  "janine",
  "isabel",
  "marisol",
  "valerie",
  "hr",
]);

const MALE_FIRST_NAMES = new Set([
  "daniel",
  "carlos",
  "marco",
  "miguel",
  "rafael",
  "gabriel",
  "paolo",
  "kevin",
  "jerome",
  "nathan",
  "mark",
  "john",
  "jose",
  "ryan",
  "luis",
  "christian",
  "kenneth",
  "patrick",
  "joshua",
  "david",
  "diego",
  "alex",
  "eric",
  "adrian",
  "arsen",
  "angelo",
  "bryan",
  "dennis",
  "francis",
  "ian",
  "james",
  "jason",
  "jc",
  "jomar",
  "kyle",
  "lorenzo",
  "martin",
  "neil",
  "oliver",
  "renzo",
  "victor",
  "admin",
]);

const MALE_PRESETS = [
  {
    bg: "#e0ecff",
    skin: "#eab68d",
    skinShade: "#d99e72",
    hair: "#1e293b",
    shirt: "#2563eb",
    collar: "#ffffff",
    hairStyle: "sidePart",
    glasses: false,
  },
  {
    bg: "#e0f2fe",
    skin: "#d89c72",
    skinShade: "#c4845a",
    hair: "#27272a",
    shirt: "#0f766e",
    collar: "#f0fdfa",
    hairStyle: "shortCrop",
    glasses: true,
  },
  {
    bg: "#eef2ff",
    skin: "#f3c6a5",
    skinShade: "#e1ad89",
    hair: "#3b2314",
    shirt: "#3730a3",
    collar: "#eef2ff",
    hairStyle: "wavyShort",
    glasses: false,
  },
  {
    bg: "#f1f5f9",
    skin: "#b97b52",
    skinShade: "#a26640",
    hair: "#18181b",
    shirt: "#1e3a8a",
    collar: "#dbeafe",
    hairStyle: "fade",
    glasses: false,
  },
  {
    bg: "#ecfeff",
    skin: "#e6ae84",
    skinShade: "#d2966b",
    hair: "#334155",
    shirt: "#0369a1",
    collar: "#ffffff",
    hairStyle: "sidePart",
    glasses: true,
  },
];

const FEMALE_PRESETS = [
  {
    bg: "#eef2ff",
    skin: "#f1bfa0",
    skinShade: "#dfa684",
    hair: "#291d18",
    shirt: "#4f46e5",
    collar: "#ffffff",
    hairStyle: "bob",
    glasses: false,
  },
  {
    bg: "#fce7f3",
    skin: "#e3a87e",
    skinShade: "#cf9166",
    hair: "#1e1b18",
    shirt: "#be185d",
    collar: "#fff1f2",
    hairStyle: "longStraight",
    glasses: false,
  },
  {
    bg: "#e0f2fe",
    skin: "#f4cbb0",
    skinShade: "#e2b293",
    hair: "#452719",
    shirt: "#0284c7",
    collar: "#ffffff",
    hairStyle: "ponytail",
    glasses: true,
  },
  {
    bg: "#f3e8ff",
    skin: "#c98b62",
    skinShade: "#b3754d",
    hair: "#1c1917",
    shirt: "#6d28d9",
    collar: "#f5f3ff",
    hairStyle: "bun",
    glasses: false,
  },
  {
    bg: "#ecfdf5",
    skin: "#eab68d",
    skinShade: "#d79e73",
    hair: "#312018",
    shirt: "#047857",
    collar: "#ecfdf5",
    hairStyle: "bob",
    glasses: true,
  },
];

const ALL_PRESETS = [
  MALE_PRESETS[0],
  FEMALE_PRESETS[0],
  MALE_PRESETS[1],
  FEMALE_PRESETS[1],
  MALE_PRESETS[2],
  FEMALE_PRESETS[2],
  MALE_PRESETS[3],
  FEMALE_PRESETS[3],
  MALE_PRESETS[4],
  FEMALE_PRESETS[4],
];

function hashSeed(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function extractFirstToken(raw = "") {
  const cleaned = String(raw || "")
    .trim()
    .toLowerCase()
    .split("@")[0]
    .replace(/[^a-z\s._-]/g, " ");
  const token = cleaned.split(/[\s._-]+/).filter(Boolean)[0] || "";
  return token;
}

function pickPreset(name = "") {
  const normalized = String(name || "User").trim().toLowerCase();
  const first = extractFirstToken(normalized);
  const hash = hashSeed(normalized || "omniworkforce");

  if (FEMALE_FIRST_NAMES.has(first)) {
    return FEMALE_PRESETS[hash % FEMALE_PRESETS.length];
  }
  if (MALE_FIRST_NAMES.has(first)) {
    return MALE_PRESETS[hash % MALE_PRESETS.length];
  }
  return ALL_PRESETS[hash % ALL_PRESETS.length];
}

function renderBackHair(hairStyle, hair) {
  switch (hairStyle) {
    case "longStraight":
      return (
        <path
          d="M17 28 C17 14 24 10 32 10 C40 10 47 14 47 28 L49 52 C49 54 45 55 43 52 L42 36 L22 36 L21 52 C19 55 15 54 15 52 Z"
          fill={hair}
        />
      );
    case "bob":
      return (
        <path
          d="M17 28 C17 13 24 10 32 10 C40 10 47 13 47 28 C48 36 46 43 42 45 L22 45 C18 43 16 36 17 28 Z"
          fill={hair}
        />
      );
    case "ponytail":
      return (
        <g fill={hair}>
          <ellipse cx="47" cy="24" rx="7" ry="10" transform="rotate(18 47 24)" />
          <path d="M18 27 C18 14 25 10 32 10 C39 10 46 14 46 27 L44 35 L20 35 Z" />
        </g>
      );
    case "bun":
      return (
        <g fill={hair}>
          <circle cx="32" cy="9.5" r="6.2" />
          <path d="M18 28 C18 15 24 11 32 11 C40 11 46 15 46 28 L44 35 L20 35 Z" />
        </g>
      );
    default:
      return null;
  }
}

function renderFrontHair(hairStyle, hair) {
  switch (hairStyle) {
    case "sidePart":
      return (
        <path
          d="M19.5 27 C19 17 24 11.5 32.5 11.5 C40.5 11.5 45 16.5 44.5 27 C43.3 22.8 40.8 20.5 36.5 20 C31 19.3 25 21 21 24.5 Z"
          fill={hair}
        />
      );
    case "shortCrop":
      return (
        <path
          d="M20 26.5 C20 16.5 25 12 32 12 C39 12 44 16.5 44 26.5 C42.8 22 39 19.5 32 19.5 C25 19.5 21.2 22 20 26.5 Z"
          fill={hair}
        />
      );
    case "wavyShort":
      return (
        <path
          d="M19 27.5 C18.5 17 23 11 32 11 C40.5 11 45.5 16.5 45 27.5 C43.5 22.5 40 20 36 20.4 C32 20.8 29 18.8 25 20.5 C22 21.8 20.2 24.2 19 27.5 Z"
          fill={hair}
        />
      );
    case "fade":
      return (
        <path
          d="M20.5 24 C20.5 16 25.5 12.2 32 12.2 C38.5 12.2 43.5 16 43.5 24 C42.2 19.6 38.5 18 32 18 C25.5 18 21.8 19.6 20.5 24 Z"
          fill={hair}
        />
      );
    case "bob":
    case "longStraight":
      return (
        <path
          d="M19.5 27 C20 17 25 12 32 12 C39 12 44 17 44.5 27 C42 22 38 19.5 33.5 19.5 C28 19.5 23 22 19.5 27 Z"
          fill={hair}
        />
      );
    case "ponytail":
    case "bun":
      return (
        <path
          d="M20 26.5 C20.5 17 25 12.5 32 12.5 C39 12.5 43.5 17 44 26.5 C41.5 21.2 37.5 18.8 32 18.8 C26.5 18.8 22.5 21.2 20 26.5 Z"
          fill={hair}
        />
      );
    default:
      return null;
  }
}

export default function HumanAvatar({ name = "", className = "", style }) {
  const uid = useId().replace(/:/g, "");
  const clipId = `human-av-clip-${uid}`;
  const preset = pickPreset(name);

  return (
    <svg
      viewBox="0 0 64 64"
      width="100%"
      height="100%"
      className={className}
      aria-hidden="true"
      focusable="false"
      style={{
        display: "block",
        borderRadius: "inherit",
        overflow: "hidden",
        ...style,
      }}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="0" width="64" height="64" />
        </clipPath>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        {/* Soft tinted backdrop */}
        <rect x="0" y="0" width="64" height="64" fill={preset.bg} />

        {/* Subtle ambient halo */}
        <circle cx="32" cy="27" r="21" fill="#ffffff" fillOpacity="0.38" />

        {/* Back hair layer for longer styles */}
        {renderBackHair(preset.hairStyle, preset.hair)}

        {/* Shoulders / corporate top */}
        <path
          d="M10 64 C11.5 50.5 19.5 44.5 32 44.5 C44.5 44.5 52.5 50.5 54 64 Z"
          fill={preset.shirt}
        />

        {/* Collar V-accent */}
        <path
          d="M25.5 45 L32 53 L38.5 45 L35.5 44.2 L32 48.5 L28.5 44.2 Z"
          fill={preset.collar}
          fillOpacity="0.92"
        />

        {/* Neck */}
        <rect x="27.5" y="37" width="9" height="10" rx="4" fill={preset.skinShade} />

        {/* Ears */}
        <circle cx="20.2" cy="29.5" r="2.7" fill={preset.skinShade} />
        <circle cx="43.8" cy="29.5" r="2.7" fill={preset.skinShade} />

        {/* Face */}
        <rect x="20.5" y="16" width="23" height="25.5" rx="11.5" fill={preset.skin} />

        {/* Subtle warm cheeks */}
        <ellipse cx="25.2" cy="32.5" rx="2.3" ry="1.2" fill="#e11d48" fillOpacity="0.14" />
        <ellipse cx="38.8" cy="32.5" rx="2.3" ry="1.2" fill="#e11d48" fillOpacity="0.14" />

        {/* Eyes */}
        <circle cx="27.4" cy="28.6" r="1.45" fill="#1e293b" />
        <circle cx="36.6" cy="28.6" r="1.45" fill="#1e293b" />
        <circle cx="27.9" cy="28.1" r="0.45" fill="#ffffff" />
        <circle cx="37.1" cy="28.1" r="0.45" fill="#ffffff" />

        {/* Eyebrows */}
        <path
          d="M25.2 25.5 Q27.4 24.4 29.6 25.4"
          fill="none"
          stroke={preset.hair}
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        <path
          d="M34.4 25.4 Q36.6 24.4 38.8 25.5"
          fill="none"
          stroke={preset.hair}
          strokeWidth="1.2"
          strokeLinecap="round"
        />

        {/* Friendly smile */}
        <path
          d="M28.6 34.4 Q32 37.1 35.4 34.4"
          fill="none"
          stroke="#7c4a35"
          strokeWidth="1.45"
          strokeLinecap="round"
        />

        {/* Optional eyeglasses */}
        {preset.glasses && (
          <g fill="none" stroke="#1e293b" strokeWidth="1.25">
            <rect x="23.6" y="26.2" width="7.2" height="5" rx="2.2" fill="#ffffff" fillOpacity="0.22" />
            <rect x="33.2" y="26.2" width="7.2" height="5" rx="2.2" fill="#ffffff" fillOpacity="0.22" />
            <line x1="30.8" y1="28.4" x2="33.2" y2="28.4" />
          </g>
        )}

        {/* Front hair */}
        {renderFrontHair(preset.hairStyle, preset.hair)}
      </g>
    </svg>
  );
}
