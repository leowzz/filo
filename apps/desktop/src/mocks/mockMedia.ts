/**
 * Synthetic vector imagery and valid minimal PDF generator for browser mock mode.
 * Produces deterministic, crisp base64 payloads compatible with `<img>` data URLs,
 * `Image.prototype.decode()`, and `pdfjs-dist`.
 */

const textEncoder = new TextEncoder();

export function toBase64(input: string): string {
  const bytes = textEncoder.encode(input);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export type SceneSpec = {
  id: string;
  title: string;
  width: number;
  height: number;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  sunColor: string;
  sunX: number;
  sunY: number;
  sunRadius: number;
  farMountain: string;
  nearMountain: string;
  foreground: string;
  accent: string;
  variant: "mountain" | "street" | "portrait" | "coastal" | "architecture" | "night" | "studio";
};

function renderSceneSvg(scene: SceneSpec, thumbnail: boolean): string {
  const w = thumbnail ? Math.round((scene.width / Math.max(scene.width, scene.height)) * 320) : scene.width;
  const h = thumbnail ? Math.round((scene.height / Math.max(scene.width, scene.height)) * 320) : scene.height;
  const vbW = scene.width;
  const vbH = scene.height;
  const gradId = `sky-${scene.id}`;
  const glowId = `glow-${scene.id}`;

  let layers = "";
  if (scene.variant === "mountain") {
    layers = `
      <circle cx="${scene.sunX}" cy="${scene.sunY}" r="${scene.sunRadius * 2.2}" fill="url(#${glowId})" opacity="0.65"/>
      <circle cx="${scene.sunX}" cy="${scene.sunY}" r="${scene.sunRadius}" fill="${scene.sunColor}"/>
      <path d="M0 ${vbH * 0.68} L${vbW * 0.18} ${vbH * 0.44} L${vbW * 0.36} ${vbH * 0.59} L${vbW * 0.56} ${vbH * 0.36} L${vbW * 0.78} ${vbH * 0.55} L${vbW} ${vbH * 0.42} L${vbW} ${vbH} L0 ${vbH} Z" fill="${scene.farMountain}"/>
      <path d="M0 ${vbH * 0.78} L${vbW * 0.24} ${vbH * 0.56} L${vbW * 0.48} ${vbH * 0.72} L${vbW * 0.73} ${vbH * 0.48} L${vbW} ${vbH * 0.68} L${vbW} ${vbH} L0 ${vbH} Z" fill="${scene.nearMountain}"/>
      <path d="M0 ${vbH * 0.87} Q${vbW * 0.35} ${vbH * 0.81} ${vbW * 0.65} ${vbH * 0.89} T${vbW} ${vbH * 0.84} L${vbW} ${vbH} L0 ${vbH} Z" fill="${scene.foreground}"/>
    `;
  } else if (scene.variant === "coastal") {
    layers = `
      <circle cx="${scene.sunX}" cy="${scene.sunY}" r="${scene.sunRadius * 2.4}" fill="url(#${glowId})" opacity="0.7"/>
      <circle cx="${scene.sunX}" cy="${scene.sunY}" r="${scene.sunRadius}" fill="${scene.sunColor}"/>
      <rect x="0" y="${vbH * 0.58}" width="${vbW}" height="${vbH * 0.42}" fill="${scene.farMountain}"/>
      <path d="M0 ${vbH * 0.63} Q${vbW * 0.25} ${vbH * 0.59} ${vbW * 0.5} ${vbH * 0.64} T${vbW} ${vbH * 0.62} L${vbW} ${vbH * 0.74} L0 ${vbH * 0.74} Z" fill="${scene.nearMountain}" opacity="0.55"/>
      <ellipse cx="${scene.sunX}" cy="${vbH * 0.68}" rx="${scene.sunRadius * 2.6}" ry="${vbH * 0.018}" fill="${scene.sunColor}" opacity="0.5"/>
      <ellipse cx="${scene.sunX}" cy="${vbH * 0.74}" rx="${scene.sunRadius * 1.8}" ry="${vbH * 0.012}" fill="${scene.sunColor}" opacity="0.35"/>
      <path d="M0 ${vbH * 0.82} Q${vbW * 0.4} ${vbH * 0.76} ${vbW * 0.75} ${vbH * 0.85} L${vbW} ${vbH * 0.8} L${vbW} ${vbH} L0 ${vbH} Z" fill="${scene.foreground}"/>
    `;
  } else if (scene.variant === "street") {
    layers = `
      <rect x="${vbW * 0.05}" y="${vbH * 0.22}" width="${vbW * 0.19}" height="${vbH * 0.78}" fill="${scene.farMountain}"/>
      <rect x="${vbW * 0.27}" y="${vbH * 0.31}" width="${vbW * 0.16}" height="${vbH * 0.69}" fill="${scene.nearMountain}"/>
      <rect x="${vbW * 0.62}" y="${vbH * 0.18}" width="${vbW * 0.18}" height="${vbH * 0.82}" fill="${scene.farMountain}"/>
      <rect x="${vbW * 0.82}" y="${vbH * 0.28}" width="${vbW * 0.16}" height="${vbH * 0.72}" fill="${scene.nearMountain}"/>
      <polygon points="${vbW * 0.35},${vbH} ${vbW * 0.47},${vbH * 0.58} ${vbW * 0.54},${vbH * 0.58} ${vbW * 0.67},${vbH}" fill="${scene.foreground}"/>
      <line x1="${vbW * 0.505}" y1="${vbH * 0.6}" x2="${vbW * 0.505}" y2="${vbH * 0.96}" stroke="${scene.accent}" stroke-width="${Math.max(4, vbW * 0.004)}" stroke-dasharray="28 24"/>
      <rect x="${vbW * 0.1}" y="${vbH * 0.34}" width="${vbW * 0.08}" height="${vbH * 0.035}" rx="4" fill="${scene.accent}" opacity="0.9"/>
      <rect x="${vbW * 0.66}" y="${vbH * 0.29}" width="${vbW * 0.09}" height="${vbH * 0.04}" rx="4" fill="${scene.sunColor}" opacity="0.9"/>
      <circle cx="${vbW * 0.51}" cy="${vbH * 0.53}" r="${scene.sunRadius * 0.55}" fill="${scene.sunColor}" opacity="0.85"/>
    `;
  } else if (scene.variant === "portrait") {
    layers = `
      <circle cx="${scene.sunX}" cy="${scene.sunY}" r="${scene.sunRadius * 2.5}" fill="url(#${glowId})" opacity="0.55"/>
      <ellipse cx="${vbW * 0.5}" cy="${vbH * 0.43}" rx="${vbW * 0.24}" ry="${vbH * 0.19}" fill="${scene.farMountain}" opacity="0.35"/>
      <circle cx="${vbW * 0.5}" cy="${vbH * 0.36}" r="${vbW * 0.155}" fill="${scene.nearMountain}"/>
      <path d="M${vbW * 0.16} ${vbH} C${vbW * 0.19} ${vbH * 0.64} ${vbW * 0.34} ${vbH * 0.56} ${vbW * 0.5} ${vbH * 0.56} C${vbW * 0.66} ${vbH * 0.56} ${vbW * 0.81} ${vbH * 0.64} ${vbW * 0.84} ${vbH} Z" fill="${scene.foreground}"/>
      <circle cx="${vbW * 0.46}" cy="${vbH * 0.34}" r="${vbW * 0.016}" fill="${scene.accent}" opacity="0.7"/>
      <circle cx="${vbW * 0.55}" cy="${vbH * 0.34}" r="${vbW * 0.016}" fill="${scene.accent}" opacity="0.7"/>
      <rect x="${vbW * 0.08}" y="${vbH * 0.08}" width="${vbW * 0.84}" height="${vbH * 0.84}" fill="none" stroke="${scene.sunColor}" stroke-opacity="0.16" stroke-width="2"/>
    `;
  } else if (scene.variant === "architecture") {
    layers = `
      <polygon points="0,${vbH} ${vbW * 0.46},${vbH * 0.14} ${vbW * 0.46},${vbH}" fill="${scene.farMountain}"/>
      <polygon points="${vbW * 0.46},${vbH * 0.14} ${vbW * 0.92},${vbH * 0.34} ${vbW * 0.92},${vbH} ${vbW * 0.46},${vbH}" fill="${scene.nearMountain}"/>
      <line x1="${vbW * 0.46}" y1="${vbH * 0.14}" x2="${vbW * 0.46}" y2="${vbH}" stroke="${scene.accent}" stroke-width="4" opacity="0.6"/>
      <rect x="${vbW * 0.53}" y="${vbH * 0.38}" width="${vbW * 0.12}" height="${vbH * 0.12}" fill="${scene.sunColor}" opacity="0.45"/>
      <rect x="${vbW * 0.7}" y="${vbH * 0.44}" width="${vbW * 0.12}" height="${vbH * 0.12}" fill="${scene.sunColor}" opacity="0.35"/>
      <rect x="${vbW * 0.53}" y="${vbH * 0.58}" width="${vbW * 0.12}" height="${vbH * 0.12}" fill="${scene.sunColor}" opacity="0.35"/>
      <rect x="${vbW * 0.7}" y="${vbH * 0.64}" width="${vbW * 0.12}" height="${vbH * 0.12}" fill="${scene.sunColor}" opacity="0.25"/>
      <rect x="0" y="${vbH * 0.84}" width="${vbW}" height="${vbH * 0.16}" fill="${scene.foreground}"/>
    `;
  } else if (scene.variant === "night") {
    layers = `
      <circle cx="${vbW * 0.18}" cy="${vbH * 0.16}" r="3" fill="#fff" opacity="0.85"/>
      <circle cx="${vbW * 0.32}" cy="${vbH * 0.11}" r="2.5" fill="#fff" opacity="0.7"/>
      <circle cx="${vbW * 0.47}" cy="${vbH * 0.21}" r="2" fill="#fff" opacity="0.75"/>
      <circle cx="${vbW * 0.66}" cy="${vbH * 0.14}" r="3" fill="#fff" opacity="0.9"/>
      <circle cx="${vbW * 0.82}" cy="${vbH * 0.19}" r="2.2" fill="#fff" opacity="0.8"/>
      <circle cx="${scene.sunX}" cy="${scene.sunY}" r="${scene.sunRadius * 1.9}" fill="url(#${glowId})" opacity="0.45"/>
      <circle cx="${scene.sunX}" cy="${scene.sunY}" r="${scene.sunRadius * 0.75}" fill="${scene.sunColor}"/>
      <path d="M0 ${vbH * 0.72} L${vbW * 0.22} ${vbH * 0.54} L${vbW * 0.44} ${vbH * 0.64} L${vbW * 0.68} ${vbH * 0.48} L${vbW} ${vbH * 0.62} L${vbW} ${vbH} L0 ${vbH} Z" fill="${scene.farMountain}"/>
      <path d="M0 ${vbH * 0.82} Q${vbW * 0.5} ${vbH * 0.75} ${vbW} ${vbH * 0.84} L${vbW} ${vbH} L0 ${vbH} Z" fill="${scene.foreground}"/>
      <path d="M${vbW * 0.12} ${vbH * 0.34} Q${vbW * 0.48} ${vbH * 0.18} ${vbW * 0.88} ${vbH * 0.36}" fill="none" stroke="${scene.accent}" stroke-width="${vbH * 0.045}" stroke-linecap="round" opacity="0.35"/>
    `;
  } else {
    // studio / product mockup
    layers = `
      <circle cx="${scene.sunX}" cy="${scene.sunY}" r="${scene.sunRadius * 2.4}" fill="url(#${glowId})" opacity="0.5"/>
      <rect x="${vbW * 0.12}" y="${vbH * 0.14}" width="${vbW * 0.76}" height="${vbH * 0.72}" rx="28" fill="${scene.farMountain}" stroke="${scene.accent}" stroke-opacity="0.35" stroke-width="3"/>
      <rect x="${vbW * 0.12}" y="${vbH * 0.14}" width="${vbW * 0.22}" height="${vbH * 0.72}" rx="28" fill="${scene.nearMountain}"/>
      <circle cx="${vbW * 0.165}" cy="${vbH * 0.2}" r="9" fill="#ff5f57"/>
      <circle cx="${vbW * 0.195}" cy="${vbH * 0.2}" r="9" fill="#febc2e"/>
      <circle cx="${vbW * 0.225}" cy="${vbH * 0.2}" r="9" fill="#28c840"/>
      <rect x="${vbW * 0.38}" y="${vbH * 0.25}" width="${vbW * 0.44}" height="${vbH * 0.06}" rx="10" fill="${scene.accent}" opacity="0.22"/>
      <rect x="${vbW * 0.38}" y="${vbH * 0.36}" width="${vbW * 0.44}" height="${vbH * 0.045}" rx="8" fill="${scene.foreground}" opacity="0.32"/>
      <rect x="${vbW * 0.38}" y="${vbH * 0.44}" width="${vbW * 0.34}" height="${vbH * 0.045}" rx="8" fill="${scene.foreground}" opacity="0.24"/>
      <rect x="${vbW * 0.38}" y="${vbH * 0.52}" width="${vbW * 0.4}" height="${vbH * 0.045}" rx="8" fill="${scene.foreground}" opacity="0.24"/>
      <rect x="${vbW * 0.38}" y="${vbH * 0.62}" width="${vbW * 0.2}" height="${vbH * 0.14}" rx="14" fill="${scene.accent}" opacity="0.75"/>
      <rect x="${vbW * 0.61}" y="${vbH * 0.62}" width="${vbW * 0.21}" height="${vbH * 0.14}" rx="14" fill="${scene.sunColor}" opacity="0.65"/>
    `;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${vbW} ${vbH}" role="img" aria-label="${scene.title}">
  <defs>
    <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${scene.skyTop}"/>
      <stop offset="55%" stop-color="${scene.skyMid}"/>
      <stop offset="100%" stop-color="${scene.skyBottom}"/>
    </linearGradient>
    <radialGradient id="${glowId}" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${scene.sunColor}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${scene.sunColor}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${vbW}" height="${vbH}" fill="url(#${gradId})"/>
  ${layers}
</svg>`;
}

const sceneCache = new Map<string, string>();

export function getSceneBase64(scene: SceneSpec, thumbnail = false): string {
  const key = `${scene.id}:${thumbnail ? "thumb" : "full"}`;
  const existing = sceneCache.get(key);
  if (existing) return existing;
  const encoded = toBase64(renderSceneSvg(scene, thumbnail));
  sceneCache.set(key, encoded);
  return encoded;
}

export const FILE_IMAGE_SCENES: Record<string, SceneSpec> = {
  "hero-banner": {
    id: "hero-banner",
    title: "Filo Hero Banner",
    width: 1600,
    height: 900,
    skyTop: "#13293d",
    skyMid: "#2a5d8a",
    skyBottom: "#639fdf",
    sunColor: "#f8fafc",
    sunX: 1220,
    sunY: 220,
    sunRadius: 84,
    farMountain: "#1b3a57",
    nearMountain: "#234e70",
    foreground: "#0f2233",
    accent: "#639fdf",
    variant: "studio",
  },
  "brand-mark": {
    id: "brand-mark",
    title: "Filo Brand Mark",
    width: 1024,
    height: 1024,
    skyTop: "#eff6ff",
    skyMid: "#dbeafe",
    skyBottom: "#bfdbfe",
    sunColor: "#639fdf",
    sunX: 512,
    sunY: 360,
    sunRadius: 120,
    farMountain: "#ffffff",
    nearMountain: "#e2e8f0",
    foreground: "#334155",
    accent: "#4e7fb2",
    variant: "studio",
  },
  "light-shell": {
    id: "light-shell",
    title: "Filo Light Shell Mockup",
    width: 1600,
    height: 1000,
    skyTop: "#f8fafc",
    skyMid: "#f1f5f9",
    skyBottom: "#e2e8f0",
    sunColor: "#639fdf",
    sunX: 1240,
    sunY: 200,
    sunRadius: 110,
    farMountain: "#ffffff",
    nearMountain: "#f1f5f9",
    foreground: "#94a3b8",
    accent: "#4e7fb2",
    variant: "studio",
  },
  "dark-shell": {
    id: "dark-shell",
    title: "Filo Dark Shell Mockup",
    width: 1600,
    height: 1000,
    skyTop: "#090d16",
    skyMid: "#0f172a",
    skyBottom: "#1e293b",
    sunColor: "#639fdf",
    sunX: 1240,
    sunY: 220,
    sunRadius: 110,
    farMountain: "#111827",
    nearMountain: "#1f2937",
    foreground: "#64748b",
    accent: "#639fdf",
    variant: "studio",
  },
  "sunset-mountain": {
    id: "sunset-mountain",
    title: "Sunset Mountain",
    width: 1600,
    height: 1067,
    skyTop: "#1f2247",
    skyMid: "#9b4d6a",
    skyBottom: "#f59e6c",
    sunColor: "#fde68a",
    sunX: 1080,
    sunY: 340,
    sunRadius: 72,
    farMountain: "#4a3052",
    nearMountain: "#2e1f3a",
    foreground: "#191224",
    accent: "#f59e6c",
    variant: "mountain",
  },
  "tokyo-street": {
    id: "tokyo-street",
    title: "Tokyo Neon Street",
    width: 1600,
    height: 1067,
    skyTop: "#090b1a",
    skyMid: "#191e3a",
    skyBottom: "#312e59",
    sunColor: "#38bdf8",
    sunX: 810,
    sunY: 420,
    sunRadius: 70,
    farMountain: "#14182e",
    nearMountain: "#1f2544",
    foreground: "#0e1222",
    accent: "#f472b6",
    variant: "street",
  },
  "hero-4k": {
    id: "hero-4k",
    title: "Production Hero 4K",
    width: 1600,
    height: 900,
    skyTop: "#0c4a6e",
    skyMid: "#0284c7",
    skyBottom: "#7dd3fc",
    sunColor: "#fef08a",
    sunX: 460,
    sunY: 270,
    sunRadius: 68,
    farMountain: "#0369a1",
    nearMountain: "#075985",
    foreground: "#082f49",
    accent: "#38bdf8",
    variant: "coastal",
  },
  "demo-poster": {
    id: "demo-poster",
    title: "Product Demo Poster",
    width: 1600,
    height: 1067,
    skyTop: "#1e1b4b",
    skyMid: "#312e81",
    skyBottom: "#6366f1",
    sunColor: "#a5b4fc",
    sunX: 1120,
    sunY: 260,
    sunRadius: 88,
    farMountain: "#1e293b",
    nearMountain: "#0f172a",
    foreground: "#020617",
    accent: "#818cf8",
    variant: "architecture",
  },
};

export const PHOTO_SCENES: SceneSpec[] = [
  {
    id: "photo-01",
    title: "Arashiyama Dawn Mist",
    width: 1600,
    height: 1067,
    skyTop: "#243b55",
    skyMid: "#5b7d9a",
    skyBottom: "#d8b4a0",
    sunColor: "#fff1d0",
    sunX: 1160,
    sunY: 310,
    sunRadius: 68,
    farMountain: "#3e586d",
    nearMountain: "#263a49",
    foreground: "#172530",
    accent: "#f6c28b",
    variant: "mountain",
  },
  {
    id: "photo-02",
    title: "Gion Lantern Portrait",
    width: 1067,
    height: 1600,
    skyTop: "#1e1624",
    skyMid: "#44263b",
    skyBottom: "#8c4248",
    sunColor: "#fbbf24",
    sunX: 540,
    sunY: 390,
    sunRadius: 86,
    farMountain: "#643347",
    nearMountain: "#2e1c2b",
    foreground: "#1a111a",
    accent: "#fde68a",
    variant: "portrait",
  },
  {
    id: "photo-03",
    title: "Shibuya Blue Hour",
    width: 1600,
    height: 1067,
    skyTop: "#0a1128",
    skyMid: "#1b2a4e",
    skyBottom: "#354f7a",
    sunColor: "#38bdf8",
    sunX: 800,
    sunY: 440,
    sunRadius: 60,
    farMountain: "#111b36",
    nearMountain: "#1b2848",
    foreground: "#0b1224",
    accent: "#fb7185",
    variant: "street",
  },
  {
    id: "photo-04",
    title: "Kamakura Golden Surf",
    width: 1600,
    height: 900,
    skyTop: "#3b2d54",
    skyMid: "#b55d5b",
    skyBottom: "#f5b971",
    sunColor: "#fef3c7",
    sunX: 820,
    sunY: 360,
    sunRadius: 72,
    farMountain: "#4a4063",
    nearMountain: "#74526c",
    foreground: "#2c2233",
    accent: "#f59e0b",
    variant: "coastal",
  },
  {
    id: "photo-05",
    title: "Kyoto Concrete Museum",
    width: 1067,
    height: 1600,
    skyTop: "#94a3b8",
    skyMid: "#cbd5e1",
    skyBottom: "#f1f5f9",
    sunColor: "#ffffff",
    sunX: 780,
    sunY: 260,
    sunRadius: 90,
    farMountain: "#475569",
    nearMountain: "#334155",
    foreground: "#1e293b",
    accent: "#639fdf",
    variant: "architecture",
  },
  {
    id: "photo-06",
    title: "Mount Fuji Aurora",
    width: 1600,
    height: 1067,
    skyTop: "#050a18",
    skyMid: "#0d1f3c",
    skyBottom: "#173c5e",
    sunColor: "#e2e8f0",
    sunX: 1220,
    sunY: 260,
    sunRadius: 62,
    farMountain: "#0d1b2a",
    nearMountain: "#152a3f",
    foreground: "#060e18",
    accent: "#34d399",
    variant: "night",
  },
  {
    id: "photo-07",
    title: "Tea House Window Light",
    width: 1200,
    height: 1200,
    skyTop: "#292524",
    skyMid: "#57534e",
    skyBottom: "#a8a29e",
    sunColor: "#fef08a",
    sunX: 820,
    sunY: 300,
    sunRadius: 90,
    farMountain: "#44403c",
    nearMountain: "#292524",
    foreground: "#1c1917",
    accent: "#d6d3d1",
    variant: "portrait",
  },
  {
    id: "photo-08",
    title: "Hokkaido Snow Ridge",
    width: 1600,
    height: 1067,
    skyTop: "#1e3a5f",
    skyMid: "#6292c6",
    skyBottom: "#dbeafe",
    sunColor: "#ffffff",
    sunX: 430,
    sunY: 250,
    sunRadius: 66,
    farMountain: "#93b5d9",
    nearMountain: "#648cb5",
    foreground: "#35557a",
    accent: "#e0f2fe",
    variant: "mountain",
  },
  {
    id: "photo-09",
    title: "Osaka Rain Reflections",
    width: 1067,
    height: 1600,
    skyTop: "#0f172a",
    skyMid: "#1e293b",
    skyBottom: "#334155",
    sunColor: "#22d3ee",
    sunX: 540,
    sunY: 560,
    sunRadius: 72,
    farMountain: "#111827",
    nearMountain: "#1f2937",
    foreground: "#090d16",
    accent: "#f59e0b",
    variant: "street",
  },
  {
    id: "photo-10",
    title: "Naoshima Pier Horizon",
    width: 1600,
    height: 900,
    skyTop: "#0f4c5c",
    skyMid: "#2c7da0",
    skyBottom: "#a9d6e5",
    sunColor: "#ffffff",
    sunX: 1180,
    sunY: 240,
    sunRadius: 60,
    farMountain: "#1b5e75",
    nearMountain: "#2a6f97",
    foreground: "#013a63",
    accent: "#e0fbfc",
    variant: "coastal",
  },
  {
    id: "photo-11",
    title: "Tokyo Station Atrium",
    width: 1200,
    height: 1200,
    skyTop: "#451a03",
    skyMid: "#78350f",
    skyBottom: "#b45309",
    sunColor: "#fde68a",
    sunX: 600,
    sunY: 280,
    sunRadius: 84,
    farMountain: "#7c2d12",
    nearMountain: "#431407",
    foreground: "#270e05",
    accent: "#fbbf24",
    variant: "architecture",
  },
  {
    id: "photo-12",
    title: "Nikko Starlight Trail",
    width: 1600,
    height: 1067,
    skyTop: "#090418",
    skyMid: "#1b1042",
    skyBottom: "#311b6e",
    sunColor: "#c4b5fd",
    sunX: 480,
    sunY: 260,
    sunRadius: 58,
    farMountain: "#170e33",
    nearMountain: "#120a29",
    foreground: "#080414",
    accent: "#a78bfa",
    variant: "night",
  },
];

function escapePdfText(value: string): string {
  return value.replace(/[()\\]/g, "\\$&");
}

const pdfCache = new Map<string, string>();

/**
 * Generates a syntactically valid PDF 1.4 single-page document with exact xref
 * offsets so `pdfjs-dist` renders it cleanly in browser mock mode.
 */
export function createSamplePdfBase64(title: string, subtitle: string): string {
  const key = `${title}\0${subtitle}`;
  const cached = pdfCache.get(key);
  if (cached) return cached;

  const streamContent = [
    "BT",
    "/F1 22 Tf",
    "56 730 Td",
    `(${escapePdfText(title)}) Tj`,
    "/F1 12 Tf",
    "0 -28 Td",
    `(${escapePdfText(subtitle)}) Tj`,
    "0 -32 Td",
    "(Generated by Filo Browser Mock IPC for visual and PDF.js verification.) Tj",
    "0 -22 Td",
    "(Volumes: Local FS, Aliyun OSS S3, Studio NAS SFTP.) Tj",
    "ET",
  ].join("\n");

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    `5 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let body = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(body.length);
    body += obj;
  }

  const xrefOffset = body.length;
  body += `xref\n0 ${objects.length + 1}\n`;
  body += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i += 1) {
    body += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const encoded = btoa(body);
  pdfCache.set(key, encoded);
  return encoded;
}
