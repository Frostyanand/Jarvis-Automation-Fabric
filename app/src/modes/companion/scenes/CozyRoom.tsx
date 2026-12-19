import { memo, useMemo, type CSSProperties } from "react";
import type { CompanionPhase, HairStyle, IdleActivity, TimeOfDay, Weather } from "../../../state/types";
import { PALETTES, SKIN_TONES, type Palette, type SkinTone } from "../palettes";

/**
 * "Cozy Room" — a hand-built, fully vector companion scene.
 *
 * Everything is original SVG drawn for Jarvis (MIT). Poses are computed from
 * the companion phase + idle activity and applied as transforms that CSS
 * transitions between; looping life (breathing, blinking, steam, rain…) is
 * pure CSS animation, so the scene costs almost nothing when idle.
 */
export interface SceneProps {
  phase: CompanionPhase;
  activity: IdleActivity;
  palette: string;
  skin: string;
  hair: HairStyle;
  timeOfDay: TimeOfDay;
  weather: Weather;
  reducedMotion?: boolean;
}

type Pose = "sleep" | "music" | "scroll" | "book" | "notice" | "read" | "think" | "type" | "sent";
type Tod = Exclude<TimeOfDay, "auto">;

export function resolveTod(t: TimeOfDay): Tod {
  if (t !== "auto") return t;
  const h = new Date().getHours();
  if (h >= 5 && h < 10) return "morning";
  if (h >= 10 && h < 17) return "day";
  if (h >= 17 && h < 20) return "sunset";
  return "night";
}

function poseOf(phase: CompanionPhase, activity: IdleActivity): Pose {
  switch (phase) {
    case "idle":
      return activity === "sleeping" ? "sleep" : activity === "music" ? "music" : activity === "scrolling" ? "scroll" : "book";
    case "notified":
      return "notice";
    case "reading":
      return "read";
    case "thinking":
      return "think";
    case "typing":
      return "type";
    case "sent":
      return "sent";
  }
}

const SKY: Record<Tod, { top: string; bottom: string; wall: string; wall2: string; floor: string; ambient: number; lamp: number }> = {
  morning: { top: "#ffd6e7", bottom: "#fff1d8", wall: "#fde8e4", wall2: "#f9dcdc", floor: "#e7c3a5", ambient: 0, lamp: 0.15 },
  day: { top: "#9fd4ff", bottom: "#dff1ff", wall: "#fdf0e7", wall2: "#f8e4d8", floor: "#e9c6a6", ambient: 0, lamp: 0.08 },
  sunset: { top: "#ff9ec1", bottom: "#ffd29e", wall: "#ffe0d2", wall2: "#f7c9bd", floor: "#dcae8f", ambient: 0.08, lamp: 0.55 },
  night: { top: "#1d1a44", bottom: "#4a3d7c", wall: "#4b4270", wall2: "#3d365f", floor: "#5a4a63", ambient: 0.18, lamp: 1 },
};

// Quadratic bezier sampler for the fairy-light string.
function qb(p0: number[], p1: number[], p2: number[], t: number) {
  const u = 1 - t;
  return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]];
}
const BULBS = (() => {
  const pts: number[][] = [];
  for (let i = 1; i < 8; i++) pts.push(qb([20, 30], [200, 92], [400, 42], i / 8));
  for (let i = 0; i < 8; i++) pts.push(qb([400, 42], [600, -8], [780, 46], i / 8));
  return pts;
})();
const BULB_COLORS = ["#ffd36e", "#ff9ec1", "#a8e6cf", "#b9a5ff", "#8fd3ff"];

const STARS = [
  [500, 95, 1.4], [540, 120, 1], [575, 88, 1.6], [620, 110, 1.1], [660, 92, 1.5], [688, 132, 1], [520, 150, 1.2], [600, 145, 0.9], [650, 160, 1.3],
];

const tf = (transform: string, origin: string): CSSProperties => ({
  transform,
  transformOrigin: origin,
  transformBox: "view-box",
});

function CozyRoomImpl(p: SceneProps) {
  const pal: Palette = PALETTES[p.palette] ?? PALETTES.strawberry;
  const sk: SkinTone = SKIN_TONES[p.skin] ?? SKIN_TONES.light;
  const tod = resolveTod(p.timeOfDay);
  const sky = SKY[tod];
  const pose = poseOf(p.phase, p.activity);
  const night = tod === "night";

  const v = useMemo(() => {
    const phoneInHand = ["scroll", "read", "think", "type", "sent"].includes(pose) || (pose === "notice" && p.activity === "scrolling");
    const holding = phoneInHand || pose === "book";
    const forearm = pose === "think" ? 24 : holding ? 38 : -34; // degrees up from horizontal
    const head =
      pose === "sleep"
        ? "rotate(-13deg) translate(-4px, 5px)"
        : pose === "notice"
          ? phoneInHand
            ? "rotate(2deg) translateY(-3px)"
            : "rotate(9deg) translateY(-2px)"
          : pose === "think"
            ? "rotate(-7deg) translateY(-2px)"
            : pose === "sent"
              ? "rotate(4deg)"
              : ["read", "type", "scroll", "book"].includes(pose)
                ? "rotate(1deg) translateY(3px)"
                : "rotate(0deg)";
    const eyes: "open" | "closed" | "happy" =
      pose === "sleep" || pose === "music" ? "closed" : pose === "sent" ? "happy" : "open";
    const look =
      pose === "notice"
        ? phoneInHand
          ? "translate(0px, 2px)"
          : "translate(4px, 2px)"
        : pose === "think"
          ? "translate(-2px, -4px)"
          : ["read", "type", "scroll", "book"].includes(pose)
            ? "translate(0px, 4px)"
            : "translate(0px, 0px)";
    const mouth = pose === "notice" ? "o" : pose === "sent" ? "big" : pose === "sleep" ? "soft" : pose === "think" ? "flat" : "smile";
    const phone = phoneInHand
      ? pose === "think"
        ? "translate(245px, 330px) rotate(0deg) scale(1)"
        : "translate(245px, 316px) rotate(0deg) scale(1)"
      : "translate(352px, 382px) rotate(74deg) scale(0.92)";
    return { phoneInHand, holding, forearm, head, eyes, look, mouth, phone };
  }, [pose, p.activity]);

  const hairBackPath =
    p.hair === "long"
      ? "M186,214 C176,280 172,338 186,372 L304,372 C318,338 314,280 304,214 C292,176 198,176 186,214 Z"
      : "M188,214 C180,248 182,276 192,292 L298,292 C308,276 310,248 302,214 C290,178 200,178 188,214 Z";

  return (
    <svg
      className="cozy"
      viewBox="36 24 728 516"
      preserveAspectRatio="xMidYMid meet"
      data-pose={pose}
      data-reduced={p.reducedMotion ? "1" : "0"}
      role="img"
      aria-label={`Your companion is ${pose}`}
    >
      <defs>
        <linearGradient id="cz-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={sky.top} />
          <stop offset="1" stopColor={sky.bottom} />
        </linearGradient>
        <linearGradient id="cz-wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={sky.wall} />
          <stop offset="1" stopColor={sky.wall2} />
        </linearGradient>
        <radialGradient id="cz-lamp" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#ffe2a8" stopOpacity="0.85" />
          <stop offset="0.45" stopColor="#ffc98a" stopOpacity="0.28" />
          <stop offset="1" stopColor="#ffb870" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="cz-screen" cx="50%" cy="80%" r="60%">
          <stop offset="0" stopColor="#d9f1ff" stopOpacity="0.75" />
          <stop offset="1" stopColor="#d9f1ff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="cz-sunglow" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#fff6c9" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fff6c9" stopOpacity="0" />
        </radialGradient>
        <pattern id="cz-dots" width="26" height="26" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="4" r="1.6" fill="#ffffff" opacity={night ? 0.06 : 0.45} />
          <circle cx="17" cy="17" r="1.6" fill="#ffffff" opacity={night ? 0.06 : 0.45} />
        </pattern>
        <pattern id="cz-blanket" width="34" height="34" patternUnits="userSpaceOnUse" patternTransform="rotate(12)">
          <rect width="34" height="34" fill={pal.blanket} />
          <path d="M17 9 l2.2 5 5.3.4-4 3.5 1.3 5.2L17 20.3 12.2 23l1.3-5.2-4-3.5 5.3-.4z" fill={pal.accent} opacity="0.28" />
        </pattern>
        <clipPath id="cz-window">
          <rect x="482" y="72" width="216" height="196" rx="6" />
        </clipPath>
        <filter id="cz-soft" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>

      {/* ---------- Room ---------- */}
      {/* wall/floor extend past the viewBox so any panel shape stays filled */}
      <rect x="-1200" y="-900" width="3200" height="1370" fill={sky.wall} />
      <rect x="-1200" y="0" width="3200" height="470" fill="url(#cz-wall)" />
      <rect x="-1200" y="-900" width="3200" height="1370" fill="url(#cz-dots)" />

      {/* Window + sky */}
      <g>
        <rect x="470" y="60" width="240" height="220" rx="14" fill={night ? "#d8d0f0" : "#ffffff"} />
        <g clipPath="url(#cz-window)">
          <rect x="482" y="72" width="216" height="196" fill="url(#cz-sky)" />
          {tod === "night" ? (
            <g className="cz-stars">
              {STARS.map(([x, y, r], i) => (
                <circle key={i} cx={x} cy={y} r={r} fill="#fff" style={{ animationDelay: `${i * 0.37}s` }} />
              ))}
              <circle cx="645" cy="112" r="18" fill="#fff6d8" />
              <circle cx="653" cy="106" r="16" fill={sky.top} />
            </g>
          ) : (
            <g>
              <circle cx={tod === "sunset" ? 600 : 650} cy={tod === "sunset" ? 236 : 112} r="44" fill="url(#cz-sunglow)" />
              <circle cx={tod === "sunset" ? 600 : 650} cy={tod === "sunset" ? 236 : 112} r="17" fill={tod === "sunset" ? "#ffe1a8" : "#fff4c2"} />
              <g className="cz-cloud" fill="#ffffff" opacity="0.92">
                <ellipse cx="530" cy="130" rx="30" ry="11" />
                <ellipse cx="548" cy="122" rx="18" ry="12" />
                <ellipse cx="514" cy="126" rx="13" ry="9" />
              </g>
              <g className="cz-cloud cz-cloud2" fill="#ffffff" opacity="0.8">
                <ellipse cx="610" cy="175" rx="24" ry="8" />
                <ellipse cx="624" cy="169" rx="14" ry="9" />
              </g>
            </g>
          )}
          {/* skyline */}
          <path
            d="M482 268 V232 h18 v-14 h16 v22 h14 v-34 h22 v20 h12 v-10 h18 v26 h16 v-40 h20 v30 h14 v-16 h20 v22 h14 v-12 h16 v46 z"
            fill={night ? "#2a2552" : tod === "sunset" ? "#c98aa0" : "#c4d9ec"}
          />
          {night && (
            <g fill="#ffd98a" opacity="0.85">
              {[[521, 232], [560, 215], [566, 226], [624, 212], [630, 236], [688, 244], [598, 240], [654, 238]].map(([x, y], i) => (
                <rect key={i} x={x} y={y} width="4" height="5" rx="1" className="cz-citylight" style={{ animationDelay: `${i * 0.9}s` }} />
              ))}
            </g>
          )}
          {p.weather === "rain" && (
            <g className="cz-rain" stroke={night ? "#a9b8ff" : "#7fa9d6"} strokeWidth="1.4" strokeLinecap="round" opacity="0.7">
              {Array.from({ length: 26 }).map((_, i) => {
                const x = 485 + ((i * 37) % 216);
                const y = 60 + ((i * 53) % 200);
                return <line key={i} x1={x} y1={y} x2={x - 4} y2={y + 12} style={{ animationDelay: `${(i % 7) * 0.11}s` }} />;
              })}
            </g>
          )}
          {p.weather === "snow" && (
            <g className="cz-snow" fill="#ffffff">
              {Array.from({ length: 22 }).map((_, i) => (
                <circle key={i} cx={486 + ((i * 41) % 210)} cy={70 + ((i * 29) % 190)} r={1.2 + (i % 3) * 0.6} style={{ animationDelay: `${(i % 9) * 0.6}s` }} />
              ))}
            </g>
          )}
        </g>
        <rect x="586" y="72" width="8" height="196" fill={night ? "#d8d0f0" : "#ffffff"} />
        <rect x="482" y="166" width="216" height="8" fill={night ? "#d8d0f0" : "#ffffff"} />
        <rect x="462" y="276" width="256" height="12" rx="6" fill={night ? "#c7bde6" : "#f3e7dd"} />
      </g>
      {/* Curtains */}
      <line x1="440" y1="52" x2="740" y2="52" stroke="#c9a98a" strokeWidth="5" strokeLinecap="round" />
      <path className="cz-curtain" d="M448 54 C470 120 452 200 476 300 L500 300 C486 210 500 120 490 54 Z" fill={pal.accent} opacity={night ? 0.55 : 0.7} />
      <path className="cz-curtain cz-curtain2" d="M732 54 C710 120 728 200 704 300 L680 300 C694 210 680 120 690 54 Z" fill={pal.accent} opacity={night ? 0.55 : 0.7} />

      {/* Poster */}
      <g>
        <rect x="322" y="78" width="88" height="104" rx="6" fill="#ffffff" opacity={night ? 0.8 : 1} />
        <rect x="330" y="86" width="72" height="88" rx="3" fill={night ? "#6c5fa8" : "#cfe7ff"} />
        <circle cx="384" cy="106" r="9" fill="#fff4c2" />
        <path d="M330 174 L352 132 L366 152 L378 138 L402 174 Z" fill={night ? "#4a3f82" : "#a8d8c0"} />
      </g>

      {/* Shelf */}
      <g>
        <rect x="64" y="150" width="176" height="9" rx="4" fill="#d6a983" />
        <path d="M84 150 l4 -26 h28 l4 26 z" fill="#f4a988" />
        <g className="cz-plant">
          <path d="M102 124 C92 100 76 98 70 104 C82 106 92 114 102 124 Z" fill="#7cc79a" />
          <path d="M102 124 C104 96 118 86 128 88 C118 98 108 110 102 124 Z" fill="#8fd6a9" />
          <path d="M102 124 C98 104 104 90 110 84 C110 98 106 112 102 124 Z" fill="#6bb98a" />
        </g>
        <rect x="142" y="104" width="13" height="46" rx="2" fill="#b9a5ff" />
        <rect x="156" y="110" width="11" height="40" rx="2" fill="#ffd36e" />
        <rect x="168" y="100" width="14" height="50" rx="2" fill="#8fd3ff" />
        <rect x="184" y="118" width="40" height="11" rx="2" fill="#ff9ec1" transform="rotate(-8 204 124)" />
        <rect x="196" y="128" width="30" height="22" rx="8" fill="#ffffff" opacity="0.75" />
        <circle className="cz-jar" cx="211" cy="139" r="3" fill="#ffd36e" />
      </g>

      {/* Fairy lights */}
      <path d="M-400 10 Q-200 60 20 30 Q200 92 400 42 T780 46 T1200 30" stroke={night ? "#8b7fb3" : "#b39b88"} strokeWidth="1.5" fill="none" />
      <g className="cz-bulbs">
        {BULBS.map(([x, y], i) => (
          <g key={i} style={{ animationDelay: `${(i * 0.53) % 3}s` }} className="cz-bulb">
            {night && <circle cx={x} cy={y + 8} r="9" fill={BULB_COLORS[i % 5]} opacity="0.35" filter="url(#cz-soft)" />}
            <ellipse cx={x} cy={y + 8} rx="3.6" ry="5" fill={BULB_COLORS[i % 5]} />
          </g>
        ))}
      </g>

      {/* Floor + rug */}
      <rect x="-1200" y="468" width="3200" height="900" fill={sky.floor} />
      <rect x="-1200" y="468" width="3200" height="6" fill="#000" opacity="0.06" />
      <ellipse cx="330" cy="528" rx="230" ry="26" fill={pal.accent} opacity="0.35" />
      <ellipse cx="330" cy="528" rx="200" ry="19" fill="none" stroke="#fff" strokeOpacity="0.45" strokeDasharray="6 8" strokeWidth="2" />

      {/* Nightstand + lamp + mug */}
      <g>
        <circle cx="652" cy="345" r="150" fill="url(#cz-lamp)" opacity={sky.lamp} className="cz-lampglow" />
        <rect x="612" y="384" width="116" height="86" rx="10" fill="#e5b892" />
        <rect x="612" y="384" width="116" height="10" rx="5" fill="#d9a87f" />
        <rect x="626" y="412" width="88" height="40" rx="6" fill="#efc7a3" />
        <circle cx="670" cy="432" r="4" fill="#c58e63" />
        <rect x="644" y="352" width="16" height="32" rx="4" fill="#f6e7da" />
        <ellipse cx="652" cy="384" rx="22" ry="5" fill="#f2d8c4" />
        <path d="M624 352 L636 312 H668 L680 352 Z" fill={night ? "#ffe1a8" : "#fff4e6"} />
        <path d="M624 352 L636 312 H668 L680 352 Z" fill={pal.accent} opacity="0.25" />
        <g>
          <rect x="688" y="358" width="24" height="26" rx="6" fill="#ffffff" />
          <path d="M712 364 c10 0 10 14 0 14" stroke="#ffffff" strokeWidth="4" fill="none" />
          <rect x="688" y="366" width="24" height="5" fill={pal.accent} opacity="0.6" />
          <g className="cz-steam" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" fill="none" opacity="0.8">
            <path d="M696 350 c-5 -8 5 -12 0 -20" />
            <path d="M705 350 c-5 -8 5 -12 0 -20" style={{ animationDelay: "1.2s" }} />
          </g>
        </g>
      </g>

      {/* ---------- Bed ---------- */}
      <rect x="70" y="228" width="474" height="150" rx="30" fill="#e9c7a6" />
      <rect x="84" y="240" width="446" height="126" rx="22" fill="#f1d5b9" />
      <rect x="54" y="356" width="552" height="84" rx="24" fill="#fffaf4" />
      <rect x="46" y="428" width="568" height="40" rx="14" fill="#e0b48f" />
      <rect x="64" y="466" width="14" height="16" rx="3" fill="#c99a73" />
      <rect x="582" y="466" width="14" height="16" rx="3" fill="#c99a73" />

      {/* Pillows */}
      <rect x="112" y="252" width="196" height="118" rx="48" fill="#ffffff" />
      <path d="M130 268 C 180 258, 250 258, 294 270" stroke={pal.blanketShade} strokeWidth="3" fill="none" opacity="0.7" />
      <rect x="296" y="276" width="156" height="88" rx="38" fill={pal.blanket} transform="rotate(4 374 320)" />
      <rect x="312" y="290" width="120" height="58" rx="26" fill="none" stroke={pal.accent} strokeOpacity="0.35" strokeWidth="2" strokeDasharray="4 6" transform="rotate(4 374 320)" />

      {/* ---------- Her ---------- */}
      {/* back hair rotates with the head */}
      <g className="cz-pose" style={tf(v.head, "245px 272px")}>
        <path d={hairBackPath} fill={pal.hairShade} />
        {p.hair === "bun" && <circle cx="247" cy="160" r="24" fill={pal.hairShade} />}
      </g>

      {/* torso */}
      <g className="cz-breathe">
        <rect x="233" y="258" width="24" height="30" rx="8" fill={sk.skinShade} />
        <ellipse cx="245" cy="286" rx="44" ry="15" fill={pal.hoodieShade} />
        <path d="M190 304 C194 284 220 278 245 278 C270 278 296 284 300 304 L314 400 L176 400 Z" fill={pal.hoodie} />
        <path d="M236 290 L233 326" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M254 290 L257 326" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="233" cy="328" r="3" fill={pal.accent} />
        <circle cx="257" cy="328" r="3" fill={pal.accent} />
      </g>

      {/* blanket over legs */}
      <g>
        <path
          d="M140 388 C190 372 250 376 300 382 C360 364 420 340 472 352 C524 362 572 372 604 384 L610 442 C520 456 300 456 132 446 Z"
          fill="url(#cz-blanket)"
        />
        <path d="M140 388 C190 372 250 376 300 382 C360 364 420 340 472 352 C524 362 572 372 604 384" stroke={pal.blanketShade} strokeWidth="9" fill="none" strokeLinecap="round" />
        <path d="M300 408 C 360 396, 430 384, 470 392" stroke={pal.blanketShade} strokeWidth="3" fill="none" opacity="0.8" />
      </g>

      {/* cat */}
      <g className="cz-cat">
        <path className="cz-tail" d="M552 346 C 580 340, 586 318, 572 308" stroke="#c9b7a6" strokeWidth="9" strokeLinecap="round" fill="none" />
        <g className="cz-catbody">
          <ellipse cx="524" cy="346" rx="38" ry="21" fill="#e9d8c7" />
          <ellipse cx="530" cy="340" rx="22" ry="8" fill="#ffffff" opacity="0.35" />
        </g>
        <circle cx="492" cy="336" r="17" fill="#e9d8c7" />
        <path d="M478 326 L480 306 L492 320 Z" fill="#e9d8c7" />
        <path d="M498 320 L506 304 L508 326 Z" fill="#e9d8c7" />
        <path d="M481 322 L482 312 L488 319 Z" fill="#ffb7c5" />
        <path d="M482 338 q4 3 8 0" stroke="#7a6658" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <path d="M496 338 q4 3 8 0" stroke="#7a6658" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <circle cx="493" cy="343" r="1.4" fill="#ff9db0" />
      </g>

      {/* book (reading activity) */}
      <g className="cz-pose cz-book" style={{ ...tf(pose === "book" ? "translate(0px,0px)" : "translate(30px, 70px) rotate(20deg)", "245px 320px"), opacity: pose === "book" ? 1 : 0 }}>
        <path d="M212 300 Q228 294 245 302 L245 340 Q228 332 212 338 Z" fill="#ffffff" />
        <path d="M278 300 Q262 294 245 302 L245 340 Q262 332 278 338 Z" fill="#f7f1ff" />
        <path d="M210 298 L212 340 Q228 334 245 342 Q262 334 278 340 L280 298" stroke={pal.accent} strokeWidth="3" fill="none" strokeLinejoin="round" />
        <path d="M220 312 h16 M220 320 h14 M254 312 h16 M254 320 h12" stroke="#c9c0de" strokeWidth="2" strokeLinecap="round" />
      </g>

      {/* phone */}
      <g className="cz-pose cz-phone" style={tf(v.phone, "0px 0px")}>
        <g className={pose === "notice" && !v.phoneInHand ? "cz-buzz" : pose === "notice" ? "cz-buzz-soft" : ""}>
          <rect x="-15" y="-25" width="30" height="50" rx="7" fill={pal.accent} />
          <rect x="-12" y="-22" width="24" height="44" rx="5" fill="#2b2440" opacity="0.18" />
          <circle cx="-6" cy="-16" r="3" fill="#2b2440" opacity="0.55" />
          <circle cx="-6" cy="-8" r="2.4" fill="#2b2440" opacity="0.45" />
          <path d="M3 4 a5 5 0 1 0 0.1 0" fill="#ffffff" opacity="0.6" />
          {pose === "notice" && <circle cx="10" cy="-20" r="5" fill="#ff5d7a" className="cz-pop" />}
        </g>
      </g>

      {/* arms */}
      {[
        { sx: 204, sy: 302, ex: 196, ey: 354, dir: 1 },
        { sx: 286, sy: 302, ex: 294, ey: 354, dir: -1 },
      ].map((a, i) => (
        <g key={i}>
          <line x1={a.sx} y1={a.sy} x2={a.ex} y2={a.ey} stroke={pal.hoodie} strokeWidth="25" strokeLinecap="round" />
          <g className="cz-pose" style={tf(`rotate(${-a.dir * v.forearm}deg)`, `${a.ex}px ${a.ey}px`)}>
            <line x1={a.ex} y1={a.ey} x2={a.ex + a.dir * 40} y2={a.ey} stroke={pal.hoodie} strokeWidth="22" strokeLinecap="round" />
            <line x1={a.ex + a.dir * 36} y1={a.ey} x2={a.ex + a.dir * 40} y2={a.ey} stroke={pal.hoodieShade} strokeWidth="22" strokeLinecap="round" />
            <g className={pose === "type" ? `cz-thumb cz-thumb${i}` : ""}>
              <circle cx={a.ex + a.dir * 50} cy={a.ey} r="9.5" fill={sk.skin} />
              <circle cx={a.ex + a.dir * 52} cy={a.ey - 4} r="4" fill={sk.skinShade} opacity="0.5" />
            </g>
          </g>
        </g>
      ))}

      {/* head */}
      <g className="cz-pose" style={tf(v.head, "245px 272px")}>
        <g className={pose === "music" ? "cz-bob" : pose === "sleep" ? "cz-sleephead" : ""}>
          <ellipse cx="245" cy="228" rx="47" ry="49" fill={sk.skin} />
          {/* screen glow on the face */}
          <ellipse
            cx="245"
            cy="250"
            rx="52"
            ry="34"
            fill="url(#cz-screen)"
            className="cz-fade"
            style={{ opacity: v.phoneInHand ? (night ? 0.75 : 0.35) : 0 }}
          />
          {/* blush */}
          <ellipse cx="217" cy="249" rx="9" ry="5" fill={sk.blush} opacity={pose === "sent" || pose === "notice" ? 0.75 : 0.5} className="cz-fade" />
          <ellipse cx="273" cy="249" rx="9" ry="5" fill={sk.blush} opacity={pose === "sent" || pose === "notice" ? 0.75 : 0.5} className="cz-fade" />

          {/* eyes */}
          <g className="cz-fade" style={{ opacity: v.eyes === "open" ? 1 : 0 }}>
            <g className="cz-pose" style={tf(v.look, "245px 232px")}>
              <g className="cz-blink">
                {[226, 264].map((x) => (
                  <g key={x}>
                    <ellipse cx={x} cy="233" rx="6.4" ry="8" fill="#2b2030" />
                    <circle cx={x + 2.2} cy="229.5" r="2.4" fill="#ffffff" />
                    <circle cx={x - 2} cy="237" r="1.1" fill="#ffffff" opacity="0.8" />
                  </g>
                ))}
              </g>
            </g>
            <path d="M216 222 q10 -6 20 0" stroke="#2b2030" strokeWidth="2.2" fill="none" strokeLinecap="round" opacity="0.8" />
            <path d="M254 222 q10 -6 20 0" stroke="#2b2030" strokeWidth="2.2" fill="none" strokeLinecap="round" opacity="0.8" />
          </g>
          <g className="cz-fade" style={{ opacity: v.eyes === "closed" ? 1 : 0 }} stroke="#2b2030" strokeWidth="2.6" fill="none" strokeLinecap="round">
            <path d="M219 233 q7 6 14 0" />
            <path d="M257 233 q7 6 14 0" />
          </g>
          <g className="cz-fade" style={{ opacity: v.eyes === "happy" ? 1 : 0 }} stroke="#2b2030" strokeWidth="2.8" fill="none" strokeLinecap="round">
            <path d="M219 236 q7 -9 14 0" />
            <path d="M257 236 q7 -9 14 0" />
          </g>

          {/* mouth */}
          {v.mouth === "o" && <ellipse cx="245" cy="256" rx="3.6" ry="4.4" fill="#c0506a" />}
          {v.mouth === "smile" && <path d="M238 254 q7 6 14 0" stroke="#c0506a" strokeWidth="2.4" fill="none" strokeLinecap="round" />}
          {v.mouth === "soft" && <path d="M241 256 q4 2.5 8 0" stroke="#c0506a" strokeWidth="2.2" fill="none" strokeLinecap="round" />}
          {v.mouth === "flat" && <path d="M240 256 q5 -1.5 10 1" stroke="#c0506a" strokeWidth="2.2" fill="none" strokeLinecap="round" />}
          {v.mouth === "big" && <path d="M236 252 q9 12 18 0 z" fill="#c0506a" />}

          {/* front hair */}
          <path
            d="M192,238 C186,190 210,163 245,163 C280,163 304,190 298,238 C294,222 290,212 284,206 C276,214 266,214 260,204 C252,214 238,216 232,204 C224,214 212,214 206,206 C200,212 195,224 192,238 Z"
            fill={pal.hair}
          />
          <path d="M196,214 C186,244 190,268 200,288 C206,266 206,240 206,220 Z" fill={pal.hair} />
          <path d="M294,214 C304,244 300,268 290,288 C284,266 284,240 284,220 Z" fill={pal.hair} />
          <path d="M218 178 q22 -12 48 -2" stroke="#ffffff" strokeOpacity="0.3" strokeWidth="5" fill="none" strokeLinecap="round" />
          {p.hair === "bun" && <path d="M232 152 q14 -10 28 0" stroke="#ffffff" strokeOpacity="0.25" strokeWidth="4" fill="none" strokeLinecap="round" />}
          {/* little hair clip */}
          <g transform="translate(278 190) rotate(30)">
            <rect x="-9" y="-3" width="18" height="6" rx="3" fill={pal.accent} />
          </g>

          {/* headphones */}
          <g className="cz-fade" style={{ opacity: pose === "music" ? 1 : 0 }}>
            <path d="M190 226 C186 150 304 150 300 226" stroke={pal.accent} strokeWidth="8" fill="none" strokeLinecap="round" />
            <rect x="180" y="212" width="20" height="34" rx="9" fill={pal.accent} />
            <rect x="290" y="212" width="20" height="34" rx="9" fill={pal.accent} />
            <rect x="184" y="218" width="8" height="22" rx="4" fill="#ffffff" opacity="0.5" />
          </g>
        </g>
      </g>

      {/* ---------- Overlays ---------- */}
      {pose === "sleep" && (
        <g className="cz-zzz" fill={night ? "#e6defc" : "#8f84b8"} fontFamily="Nunito Variable, Nunito, sans-serif" fontWeight="800">
          <text x="290" y="190" fontSize="18">z</text>
          <text x="304" y="170" fontSize="22" style={{ animationDelay: "1s" }}>z</text>
          <text x="320" y="146" fontSize="26" style={{ animationDelay: "2s" }}>Z</text>
        </g>
      )}
      {pose === "music" && (
        <g className="cz-notes" fill={pal.accent} fontSize="24" fontWeight="700">
          <text x="306" y="206">♪</text>
          <text x="324" y="184" style={{ animationDelay: "1.1s" }}>♫</text>
          <text x="170" y="196" style={{ animationDelay: "2.2s" }}>♪</text>
        </g>
      )}
      {pose === "notice" && (
        <g className="cz-pop" style={{ transformOrigin: v.phoneInHand ? "300px 270px" : "380px 320px" }}>
          <g transform={v.phoneInHand ? "translate(272 248)" : "translate(352 300)"}>
            <rect x="0" y="0" width="96" height="34" rx="17" fill="#ffffff" />
            <path d="M18 34 l-4 10 12 -10 z" fill="#ffffff" />
            <circle cx="18" cy="17" r="9" fill={pal.accent} />
            <path d="M13 15 h10 M13 19 h6" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
            <rect x="34" y="11" width="44" height="5" rx="2.5" fill="#d8d0e8" />
            <rect x="34" y="20" width="30" height="5" rx="2.5" fill="#ebe5f5" />
            <circle cx="88" cy="6" r="7" fill="#ff5d7a" />
            <text x="88" y="9.5" fontSize="9" fill="#fff" textAnchor="middle" fontWeight="800">1</text>
          </g>
        </g>
      )}
      {pose === "notice" && (
        <text x="282" y="166" fontSize="30" fontWeight="900" fill="#ff7a93" className="cz-pop" style={{ transformOrigin: "290px 160px" }}>
          !
        </text>
      )}
      {pose === "think" && (
        <g className="cz-think-wrap">
          <circle cx="292" cy="198" r="5" fill="#ffffff" />
          <circle cx="306" cy="180" r="8" fill="#ffffff" />
          <g>
            <ellipse cx="344" cy="150" rx="40" ry="26" fill="#ffffff" />
            <ellipse cx="322" cy="140" rx="18" ry="16" fill="#ffffff" />
            <ellipse cx="366" cy="138" rx="20" ry="17" fill="#ffffff" />
          </g>
          {[326, 344, 362].map((x, i) => (
            <circle key={x} cx={x} cy="152" r="4.6" fill={pal.accent} className="cz-dot" style={{ animationDelay: `${i * 0.18}s` }} />
          ))}
        </g>
      )}
      {pose === "type" && (
        <g className="cz-pop" style={{ transformOrigin: "300px 280px" }}>
          <rect x="276" y="250" width="64" height="30" rx="15" fill="#ffffff" />
          <path d="M282 274 l-8 10 16 -6 z" fill="#ffffff" />
          {[294, 308, 322].map((x, i) => (
            <circle key={x} cx={x} cy="265" r="4" fill={pal.accent} className="cz-dot" style={{ animationDelay: `${i * 0.16}s` }} />
          ))}
        </g>
      )}
      {pose === "sent" && (
        <g>
          <g className="cz-plane">
            <path d="M0 0 L26 -10 L14 12 L10 4 Z" fill="#ffffff" stroke={pal.accent} strokeWidth="2" strokeLinejoin="round" />
            <path d="M10 4 L26 -10" stroke={pal.accent} strokeWidth="1.6" />
          </g>
          <g className="cz-hearts" fill="#ff8fab">
            <path d="M300 230 c-4 -6 -12 -2 -8 4 l8 8 8 -8 c4 -6 -4 -10 -8 -4z" />
            <path d="M200 210 c-3 -5 -9 -2 -6 3 l6 6 6 -6 c3 -5 -3 -8 -6 -3z" style={{ animationDelay: ".3s" }} />
          </g>
        </g>
      )}

      {/* night ambient */}
      <rect x="-1200" y="-900" width="3200" height="2400" fill="#1b1640" opacity={sky.ambient} pointerEvents="none" />
    </svg>
  );
}

export const CozyRoom = memo(CozyRoomImpl);

/** Tiny face used as the companion's avatar in chat. */
export function CompanionAvatar({ palette, skin, size = 34 }: { palette: string; skin: string; size?: number }) {
  const pal = PALETTES[palette] ?? PALETTES.strawberry;
  const sk = SKIN_TONES[skin] ?? SKIN_TONES.light;
  return (
    <svg width={size} height={size} viewBox="180 150 130 130" aria-hidden>
      <circle cx="245" cy="215" r="64" fill={pal.hoodie} />
      <path d="M190,250 C182,210 196,172 245,170 C294,172 308,210 300,250 Z" fill={pal.hairShade} />
      <ellipse cx="245" cy="228" rx="42" ry="44" fill={sk.skin} />
      <ellipse cx="226" cy="233" rx="5.5" ry="7" fill="#2b2030" />
      <ellipse cx="264" cy="233" rx="5.5" ry="7" fill="#2b2030" />
      <circle cx="228" cy="230" r="2" fill="#fff" />
      <circle cx="266" cy="230" r="2" fill="#fff" />
      <ellipse cx="218" cy="248" rx="8" ry="4.5" fill={sk.blush} opacity="0.6" />
      <ellipse cx="272" cy="248" rx="8" ry="4.5" fill={sk.blush} opacity="0.6" />
      <path d="M239 252 q6 5 12 0" stroke="#c0506a" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <path
        d="M198,236 C192,194 214,172 245,172 C276,172 298,194 292,236 C288,222 284,214 278,209 C270,216 262,216 256,207 C249,216 238,217 233,207 C226,216 215,216 210,209 C204,214 200,224 198,236 Z"
        fill={pal.hair}
      />
    </svg>
  );
}
