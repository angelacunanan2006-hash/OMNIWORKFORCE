import { useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { EASE_OUT } from "../shared/MotionPrimitives";

// The picture beside the sign-in form: a city of glass office towers, drawn in code (no photo file to
// download or license). The same towers are drawn every time, because the "random" lit windows come
// from a fixed seed.
//
// It has two looks, night and day. It starts with the one that matches the clock of the person's own
// device (day from 6:00 to 17:59) and a small button switches it; the choice lasts for that browser tab.
// It also reacts to the sign-in: more windows light up as the e-mail, the password and the human check
// are filled in, the sun or moon glows brighter when everything is ready, a wrong password makes the
// city shake with a short red flash, and the towers drift a little as the mouse moves. A person who
// asked their device for less motion gets the same picture without the movement.

const WIDTH = 900;
const HEIGHT = 1000;
const GROUND = 905;
// Towers are drawn a little below the ground line so they never show a gap when they drift.
const TOWER_BOTTOM = GROUND + 40;

export const SCENE_STORAGE_KEY = "owf_scene";

/** Day from 6:00 up to (not including) 18:00, night the rest of the time. */
export function sceneForHour(hour) {
  return hour >= 6 && hour < 18 ? "day" : "night";
}

function firstScene() {
  try {
    const saved = window.sessionStorage.getItem(SCENE_STORAGE_KEY);
    if (saved === "day" || saved === "night") return saved;
  } catch {
    // Storage can be blocked; the clock decides then.
  }
  return sceneForHour(new Date().getHours());
}

/** 0 to 3: how many of the e-mail, the password and the human check the person has filled in. */
export function lightLevel({ email, password, captchaToken }) {
  return [String(email || "").trim(), password, captchaToken].filter(Boolean).length;
}

/** A tiny repeatable random number generator, so the skyline never changes between visits. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// x, width, top, depth (0 = far away and faint, 2 = close and dark)
const TOWERS = [
  [-30, 150, 360, 0],
  [90, 80, 250, 0],
  [165, 110, 430, 0],
  [275, 70, 300, 0],
  [340, 120, 200, 0],
  [455, 90, 390, 0],
  [540, 80, 270, 0],
  [615, 130, 340, 0],
  [740, 100, 230, 0],
  [835, 120, 420, 0],
  [20, 120, 470, 1],
  [150, 100, 330, 1],
  [255, 140, 520, 1],
  [400, 95, 285, 1],
  [495, 130, 450, 1],
  [620, 105, 170, 1],
  [720, 150, 400, 1],
  [-40, 250, 150, 2],
  [600, 90, 600, 2],
  [770, 190, 560, 2],
];

const FLOOR_HEIGHT = { 0: 14, 1: 17, 2: 20 };

// Colours of each look. "fill" names a gradient defined below; the rest are plain colours.
const LOOKS = {
  night: {
    fill: { 0: "url(#owfTowerFar)", 1: "url(#owfTowerMid)", 2: "url(#owfTowerNear)" },
    opacity: { 0: 0.55, 1: 0.85, 2: 1 },
    floors: "owfFloorsNight",
    edge: "#8fb4ff",
    edgeOpacity: { 0: 0.18, 1: 0.18, 2: 0.28 },
    antenna: "#8fb4ff",
    warm: "#ffd58a",
    cool: "#bcd7ff",
    ground: "#050b1c",
  },
  day: {
    fill: { 0: "url(#owfDayFar)", 1: "url(#owfDayMid)", 2: "url(#owfDayNear)" },
    opacity: { 0: 0.7, 1: 0.92, 2: 1 },
    floors: "owfFloorsDay",
    edge: "#ffffff",
    edgeOpacity: { 0: 0.45, 1: 0.5, 2: 0.55 },
    antenna: "#2f5385",
    warm: "#fff1c2",
    cool: "#ffffff",
    ground: "#183a2f",
  },
};

function buildTowers() {
  const random = seeded(2026);
  return TOWERS.map(([x, w, top, depth], index) => {
    const floor = FLOOR_HEIGHT[depth];
    const columns = Math.max(3, Math.floor(w / (depth === 0 ? 14 : 18)));
    const rows = Math.floor((GROUND - top) / floor);
    const windowAt = (key, extra) => {
      const column = Math.floor(random() * columns);
      const row = Math.floor(random() * rows);
      return {
        key,
        x: x + 6 + column * ((w - 12) / columns),
        y: top + 8 + row * floor,
        w: (w - 12) / columns - 3,
        h: floor - 6,
        warm: random() > 0.45,
        slow: random() > 0.5,
        // 0 = always lit; 1 to 3 = lit once that many sign-in steps are filled in
        tier: extra ? 1 + Math.floor(random() * 3) : 0,
      };
    };
    const baseCount = Math.round(columns * rows * (depth === 0 ? 0.09 : 0.14));
    const lit = [];
    for (let n = 0; n < baseCount; n += 1) lit.push(windowAt(`${index}-${n}`, false));
    const extraCount = Math.round(baseCount * 0.75);
    for (let n = 0; n < extraCount; n += 1) lit.push(windowAt(`${index}-x${n}`, true));
    return { index, x, w, top, depth, floor, lit };
  });
}

const STARS = [
  [90, 70, 1.6],
  [210, 130, 1.2],
  [330, 60, 1.4],
  [470, 110, 1.1],
  [610, 55, 1.5],
  [760, 120, 1.2],
  [840, 60, 1.6],
  [690, 170, 1],
  [150, 210, 1],
  [545, 205, 1.1],
];

const CLOUDS = [
  { x: 120, y: 150, scale: 1.1, drift: "a" },
  { x: 430, y: 95, scale: 0.8, drift: "b" },
  { x: 640, y: 260, scale: 1, drift: "a" },
];

function Cloud({ x, y, scale, drift }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <g className={`login-cloud drift-${drift}`} fill="#ffffff">
        <ellipse cx="0" cy="0" rx="62" ry="20" fillOpacity="0.9" />
        <ellipse cx="-30" cy="-12" rx="34" ry="18" fillOpacity="0.92" />
        <ellipse cx="24" cy="-18" rx="40" ry="22" fillOpacity="0.92" />
      </g>
    </g>
  );
}

/** One full look (sky, sun or moon, towers, trees). Both looks are always drawn; one is shown. */
function Scene({ look, towers }) {
  const c = LOOKS[look];
  return (
    <g className={`login-scene login-scene-${look}`}>
      {look === "night" ? (
        <>
          <rect width={WIDTH} height={HEIGHT} fill="url(#owfDusk)" />
          <rect y="480" width={WIDTH} height="460" fill="url(#owfGlow)" />
          <g className="login-layer layer-sky">
            {STARS.map(([cx, cy, r]) => (
              <circle key={`${cx}-${cy}`} className="login-star" cx={cx} cy={cy} r={r} fill="#dbe7ff" fillOpacity="0.7" />
            ))}
            <g className="login-celestial">
              <circle className="login-celestial-glow" cx="700" cy="160" r="150" fill="url(#owfMoonGlow)" />
              <circle cx="700" cy="160" r="30" fill="#eaf1ff" />
              <circle cx="690" cy="152" r="6" fill="#c3d2f2" fillOpacity="0.7" />
              <circle cx="712" cy="170" r="4" fill="#c3d2f2" fillOpacity="0.7" />
              <circle cx="706" cy="146" r="3" fill="#c3d2f2" fillOpacity="0.7" />
            </g>
          </g>
        </>
      ) : (
        <>
          <rect width={WIDTH} height={HEIGHT} fill="url(#owfSky)" />
          <rect y="480" width={WIDTH} height="460" fill="url(#owfDayGlow)" />
          <g className="login-layer layer-sky">
            <g className="login-celestial">
              <circle className="login-celestial-glow" cx="690" cy="190" r="230" fill="url(#owfSunGlow)" />
              <circle cx="690" cy="190" r="46" fill="#fff6c2" />
            </g>
          </g>
          <g className="login-layer layer-cloud">
            {CLOUDS.map((cloud) => (
              <Cloud key={`${cloud.x}-${cloud.y}`} {...cloud} />
            ))}
          </g>
        </>
      )}

      {[0, 1, 2].map((depth) => (
        <g key={depth} className={`login-layer layer-d${depth}`}>
          {towers
            .filter((tower) => tower.depth === depth)
            .map((tower) => (
              <g key={tower.index} className="login-tower" opacity={c.opacity[depth]}>
                <rect x={tower.x} y={tower.top} width={tower.w} height={TOWER_BOTTOM - tower.top} fill={c.fill[depth]} />
                <rect
                  x={tower.x}
                  y={tower.top}
                  width={tower.w}
                  height={TOWER_BOTTOM - tower.top}
                  fill={`url(#${c.floors}${depth})`}
                />
                {/* a thin lit edge on the side that faces the light */}
                <rect
                  className="login-tower-edge"
                  x={tower.x}
                  y={tower.top}
                  width="2"
                  height={TOWER_BOTTOM - tower.top}
                  fill={c.edge}
                  fillOpacity={c.edgeOpacity[depth]}
                />
                {depth === 1 && tower.index % 2 === 0 && (
                  <rect x={tower.x + tower.w / 2 - 1} y={tower.top - 26} width="2" height="26" fill={c.antenna} fillOpacity="0.5" />
                )}
                {tower.lit.map((window) => (
                  <rect
                    key={window.key}
                    className={`login-window${window.slow ? " is-slow" : ""}${window.tier ? ` is-extra tier-${window.tier}` : ""}`}
                    x={window.x}
                    y={window.y}
                    width={window.w}
                    height={window.h}
                    rx="1"
                    fill={window.warm ? c.warm : c.cool}
                  />
                ))}
              </g>
            ))}
        </g>
      ))}

      {/* trees and street level */}
      <g fill={c.ground}>
        <rect x="0" y={GROUND} width={WIDTH} height={HEIGHT - GROUND} />
        {[40, 130, 230, 330, 470, 560, 690, 800, 870].map((cx, i) => (
          <ellipse key={cx} cx={cx} cy={GROUND + 2} rx={34 + (i % 3) * 8} ry={26 + (i % 2) * 10} />
        ))}
      </g>
      <rect y="700" width={WIDTH} height="300" fill={look === "night" ? "url(#owfFade)" : "url(#owfDayFade)"} />
    </g>
  );
}

function SceneButtonIcon({ scene }) {
  // Shows the look the button switches TO.
  return scene === "night" ? (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
  );
}

export default function LoginSkyline({ lights = 0, alertText = "" }) {
  const towers = useMemo(buildTowers, []);
  const [scene, setScene] = useState(firstScene);
  // Counts wrong sign-in answers, so each one replays the red flash and the shake.
  const [alertCount, setAlertCount] = useState(0);
  const [seenAlert, setSeenAlert] = useState(alertText);
  const panelRef = useRef(null);
  const frame = useRef(0);

  if (alertText !== seenAlert) {
    setSeenAlert(alertText);
    if (alertText) setAlertCount((count) => count + 1);
  }

  const otherScene = scene === "night" ? "day" : "night";

  const switchScene = () => {
    setScene(otherScene);
    try {
      window.sessionStorage.setItem(SCENE_STORAGE_KEY, otherScene);
    } catch {
      // Not saving the choice is fine.
    }
  };

  // The towers drift a little toward the mouse; each layer by its own amount (CSS does the moving).
  const followPointer = (event) => {
    const panel = panelRef.current;
    if (!panel) return;
    const { clientX, clientY } = event;
    window.cancelAnimationFrame(frame.current);
    frame.current = window.requestAnimationFrame(() => {
      const box = panel.getBoundingClientRect();
      if (!box.width || !box.height) return;
      panel.style.setProperty("--px", ((clientX - box.left) / box.width - 0.5).toFixed(3));
      panel.style.setProperty("--py", ((clientY - box.top) / box.height - 0.5).toFixed(3));
    });
  };

  const resetPointer = () => {
    window.cancelAnimationFrame(frame.current);
    panelRef.current?.style.setProperty("--px", "0");
    panelRef.current?.style.setProperty("--py", "0");
  };

  return (
    <motion.div
      ref={panelRef}
      className="login-art-panel"
      data-scene={scene}
      data-lights={lights}
      data-alerts={alertCount}
      // odd and even counts use two copies of the same animation, so every wrong answer replays it
      data-alert-phase={alertCount ? (alertCount % 2 ? "a" : "b") : "none"}
      onPointerMove={followPointer}
      onPointerLeave={resetPointer}
      initial={{ opacity: 0, scale: 1.03 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.65, ease: EASE_OUT }}
    >
      <svg
        className="login-art-svg"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="xMidYMid slice"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          {/* night */}
          <linearGradient id="owfDusk" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#070d1f" />
            <stop offset="55%" stopColor="#14264f" />
            <stop offset="100%" stopColor="#2f4f8f" />
          </linearGradient>
          <linearGradient id="owfTowerFar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#34508c" />
            <stop offset="100%" stopColor="#1d3263" />
          </linearGradient>
          <linearGradient id="owfTowerMid" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#223c74" />
            <stop offset="100%" stopColor="#0f1d42" />
          </linearGradient>
          <linearGradient id="owfTowerNear" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#13244f" />
            <stop offset="60%" stopColor="#0a1636" />
            <stop offset="100%" stopColor="#060e26" />
          </linearGradient>
          <linearGradient id="owfGlow" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor="#6aa0ff" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#6aa0ff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="owfFade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#050a1a" stopOpacity="0" />
            <stop offset="100%" stopColor="#050a1a" stopOpacity="0.85" />
          </linearGradient>
          <radialGradient id="owfMoonGlow">
            <stop offset="0%" stopColor="#9dbcff" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#9dbcff" stopOpacity="0" />
          </radialGradient>

          {/* day */}
          <linearGradient id="owfSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3f9bf2" />
            <stop offset="55%" stopColor="#8fcdf8" />
            <stop offset="100%" stopColor="#f5e9cf" />
          </linearGradient>
          <linearGradient id="owfDayFar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#b2caea" />
            <stop offset="100%" stopColor="#8aa8d3" />
          </linearGradient>
          <linearGradient id="owfDayMid" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#7499c9" />
            <stop offset="100%" stopColor="#4a6fa3" />
          </linearGradient>
          <linearGradient id="owfDayNear" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#456a9d" />
            <stop offset="60%" stopColor="#2f4d7c" />
            <stop offset="100%" stopColor="#233c63" />
          </linearGradient>
          <linearGradient id="owfDayGlow" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor="#fff7df" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#fff7df" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="owfDayFade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#183a2f" stopOpacity="0" />
            <stop offset="100%" stopColor="#183a2f" stopOpacity="0.55" />
          </linearGradient>
          <radialGradient id="owfSunGlow">
            <stop offset="0%" stopColor="#fff3b0" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#fff3b0" stopOpacity="0" />
          </radialGradient>

          {[0, 1, 2].map((depth) => (
            <pattern
              key={`n${depth}`}
              id={`owfFloorsNight${depth}`}
              width="40"
              height={FLOOR_HEIGHT[depth]}
              patternUnits="userSpaceOnUse"
            >
              <rect width="40" height="1.4" fill="#9bbcff" fillOpacity={depth === 0 ? 0.12 : 0.17} />
            </pattern>
          ))}
          {[0, 1, 2].map((depth) => (
            <pattern
              key={`d${depth}`}
              id={`owfFloorsDay${depth}`}
              width="40"
              height={FLOOR_HEIGHT[depth]}
              patternUnits="userSpaceOnUse"
            >
              <rect width="40" height="1.4" fill="#ffffff" fillOpacity={depth === 0 ? 0.22 : 0.3} />
            </pattern>
          ))}
        </defs>

        <g className="login-shake">
          <Scene look="night" towers={towers} />
          <Scene look="day" towers={towers} />
          <rect className="login-alert-flash" width={WIDTH} height={HEIGHT} fill="#ff3b30" />
        </g>
      </svg>

      <button type="button" className="login-scene-btn" onClick={switchScene} aria-label={`Switch to ${otherScene} view`}>
        <SceneButtonIcon scene={scene} />
        <span>{otherScene === "day" ? "Day view" : "Night view"}</span>
      </button>
    </motion.div>
  );
}
