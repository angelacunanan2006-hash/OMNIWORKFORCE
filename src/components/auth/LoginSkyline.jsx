import { useMemo } from "react";
import { motion } from "motion/react";
import { EASE_OUT } from "../shared/MotionPrimitives";

// The picture beside the sign-in form: a city of glass office towers at dusk. It is drawn in code
// (no photo file to download or license) and the same towers are drawn every time, because the
// "random" lit windows come from a fixed seed.

const WIDTH = 900;
const HEIGHT = 1000;
const GROUND = 905;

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
const TOWER_FILL = { 0: "url(#owfTowerFar)", 1: "url(#owfTowerMid)", 2: "url(#owfTowerNear)" };
const TOWER_OPACITY = { 0: 0.55, 1: 0.85, 2: 1 };

function buildTowers() {
  const random = seeded(2026);
  return TOWERS.map(([x, w, top, depth], index) => {
    const floor = FLOOR_HEIGHT[depth];
    const columns = Math.max(3, Math.floor(w / (depth === 0 ? 14 : 18)));
    const rows = Math.floor((GROUND - top) / floor);
    const lit = [];
    const litCount = Math.round(columns * rows * (depth === 0 ? 0.09 : 0.14));
    for (let n = 0; n < litCount; n += 1) {
      const column = Math.floor(random() * columns);
      const row = Math.floor(random() * rows);
      lit.push({
        key: `${index}-${n}`,
        x: x + 6 + column * ((w - 12) / columns),
        y: top + 8 + row * floor,
        w: (w - 12) / columns - 3,
        h: floor - 6,
        warm: random() > 0.45,
        slow: random() > 0.5,
      });
    }
    return { index, x, w, top, depth, floor, lit };
  });
}

export default function LoginSkyline() {
  const towers = useMemo(buildTowers, []);

  return (
    <motion.div
      className="login-art-panel"
      aria-hidden="true"
      initial={{ opacity: 0, scale: 1.03 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.65, ease: EASE_OUT }}
    >
      <svg
        className="login-art-svg"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="xMidYMid slice"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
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
          {[0, 1, 2].map((depth) => (
            <pattern
              key={depth}
              id={`owfFloors${depth}`}
              width="40"
              height={FLOOR_HEIGHT[depth]}
              patternUnits="userSpaceOnUse"
            >
              <rect width="40" height="1.4" fill="#9bbcff" fillOpacity={depth === 0 ? 0.12 : 0.17} />
            </pattern>
          ))}
        </defs>

        <rect width={WIDTH} height={HEIGHT} fill="url(#owfDusk)" />
        <rect y="480" width={WIDTH} height="460" fill="url(#owfGlow)" />

        {/* A few stars, far above the roofs */}
        {[
          [90, 70, 1.6],
          [210, 130, 1.2],
          [330, 60, 1.4],
          [470, 110, 1.1],
          [610, 55, 1.5],
          [760, 120, 1.2],
          [840, 60, 1.6],
          [690, 170, 1],
        ].map(([cx, cy, r]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill="#dbe7ff" fillOpacity="0.7" />
        ))}

        {towers.map((tower) => (
          <g key={tower.index} opacity={TOWER_OPACITY[tower.depth]}>
            <rect x={tower.x} y={tower.top} width={tower.w} height={GROUND - tower.top} fill={TOWER_FILL[tower.depth]} />
            <rect
              x={tower.x}
              y={tower.top}
              width={tower.w}
              height={GROUND - tower.top}
              fill={`url(#owfFloors${tower.depth})`}
            />
            {/* a thin lit edge on the side that faces the sky glow */}
            <rect x={tower.x} y={tower.top} width="2" height={GROUND - tower.top} fill="#8fb4ff" fillOpacity={tower.depth === 2 ? 0.28 : 0.18} />
            {tower.depth === 1 && tower.index % 2 === 0 && (
              <rect x={tower.x + tower.w / 2 - 1} y={tower.top - 26} width="2" height="26" fill="#8fb4ff" fillOpacity="0.5" />
            )}
            {tower.lit.map((window) => (
              <rect
                key={window.key}
                className={`login-window ${window.slow ? "is-slow" : ""}`}
                x={window.x}
                y={window.y}
                width={window.w}
                height={window.h}
                rx="1"
                fill={window.warm ? "#ffd58a" : "#bcd7ff"}
              />
            ))}
          </g>
        ))}

        {/* trees and street level */}
        <g fill="#050b1c">
          <rect x="0" y={GROUND} width={WIDTH} height={HEIGHT - GROUND} />
          {[40, 130, 230, 330, 470, 560, 690, 800, 870].map((cx, i) => (
            <ellipse key={cx} cx={cx} cy={GROUND + 2} rx={34 + (i % 3) * 8} ry={26 + (i % 2) * 10} />
          ))}
        </g>
        <rect y="700" width={WIDTH} height="300" fill="url(#owfFade)" />
      </svg>
    </motion.div>
  );
}
