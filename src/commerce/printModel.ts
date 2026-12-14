export const printSlug = "3d-printing";
export const printer = "Prusa MK3S";
export const buildSize = [250, 210, 210] as const;
export const palette = { Gold: "#dfa936" } as const;
export type Colour = keyof typeof palette;
export type Material = "PETG";
export type Geometry = {
  mm: number[];
  volume: number;
  surface: number;
  support: number;
  capArea: number;
};
export type Selection = {
  material: Material;
  colours: Colour[];
  qty: number;
  layer: number;
  infill: number;
};
export type Spec = Selection & { shape: Geometry };
export type Stock = Record<string, number>;
export type Calendar = { blocked: string[]; busyUntil: number; stock: Stock };
export const maxTriangles = 100000;
export const limits = { parts: 8, copies: 50 };
export const goldPackAED = 95;
export const labels = (q: Selection) =>
  q.material + " · " + q.colours.join(" / ");
export function durationText(minutes: number, ar = false) {
  return ar
    ? Math.floor(minutes / 60) + " س " + (minutes % 60) + " د"
    : Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
}
export function dubaiTime(time: number, ar = false) {
  return new Date(time).toLocaleString(ar ? "ar-AE" : "en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Dubai",
  });
}

// Canonical binary STL, millimetres. Recompute normals, reject open seams,
// duplicated faces and disconnected shells before using the signed volume.
export function measure(bytes: Uint8Array): Geometry {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = bytes.length >= 84 ? v.getUint32(80, true) : 0;
  if (n < 4 || n > maxTriangles || bytes.length !== 84 + 50 * n)
    throw Error("mesh");
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  const vertices = new Map<string, number>(),
    edges = new Map<number, number>();
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  function root(x: number) {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  }
  let volume = 0,
    area = 0,
    negative = 0,
    positive = 0,
    nArea = 0,
    pArea = 0;
  const a = new Float64Array(9),
    ids = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 9; j++) {
      const val = v.getFloat32(96 + 50 * i + 4 * j, true);
      if (!Number.isFinite(val) || Math.abs(val) > 10000) throw Error("mesh");
      a[j] = val;
      min[j % 3] = Math.min(min[j % 3], val);
      max[j % 3] = Math.max(max[j % 3], val);
    }
    for (let j = 0; j < 3; j++) {
      const k = 3 * j,
        key =
          Math.round(a[k] * 1e4) +
          "," +
          Math.round(a[k + 1] * 1e4) +
          "," +
          Math.round(a[k + 2] * 1e4);
      if (!vertices.has(key)) vertices.set(key, vertices.size);
      ids[j] = vertices.get(key)!;
    }
    for (let j = 0; j < 3; j++) {
      const s = ids[j],
        t = ids[(j + 1) % 3],
        key = Math.min(s, t) * 400000 + Math.max(s, t);
      const prev = edges.get(key);
      if (s === t || prev === 0 || (prev !== undefined && prev > 0 === s < t))
        throw Error("seam");
      if (prev === undefined) edges.set(key, (s < t ? 1 : -1) * (i + 1));
      else {
        parent[root(i)] = root(Math.abs(prev) - 1);
        edges.set(key, 0);
      }
    }
    const [x, y, z, b, c, d, e, f, g] = a;
    const nx = (c - y) * (g - z) - (d - z) * (f - y),
      ny = (d - z) * (e - x) - (b - x) * (g - z),
      nz = (b - x) * (f - y) - (c - y) * (e - x);
    const norm = Math.hypot(nx, ny, nz);
    if (norm < 1e-9) throw Error("mesh");
    area += norm / 2;
    volume += (x * nx + y * ny + z * nz) / 6;
    if (Math.abs(nz) > 0.7071 * norm) {
      const projected = Math.abs(nz) / 2,
        prism = (projected * (z + d + g)) / 3;
      if (nz < 0) {
        negative += prism;
        nArea += projected;
      } else {
        positive += prism;
        pArea += projected;
      }
    }
  }
  for (const e of edges.values()) if (e !== 0) throw Error("seam");
  for (let i = 1; i < n; i++) if (root(i) !== root(0)) throw Error("seam");
  const mm = max.map((h, j) => h - min[j]);
  const support =
    volume < 0 ? positive - pArea * min[2] : negative - nArea * min[2];
  volume = Math.abs(volume);
  if (
    mm.some((d, i) => d < 0.4 || d > buildSize[i] + 0.001) ||
    volume < 5 ||
    volume > mm[0] * mm[1] * mm[2] + 0.01
  )
    throw Error("size");
  return {
    mm,
    volume,
    surface: area,
    support: Math.max(0, support),
    capArea: pArea + nArea,
  };
}
export function estimate(part: Spec) {
  const { shape: s, layer, infill, material, colours } = part;
  if (material !== "PETG" || colours.length !== 1 || colours[0] !== "Gold")
    throw Error("material");
  if (
    s.mm.length !== 3 ||
    s.mm.some((d, i) => d < 0.4 || d > buildSize[i] + 0.001)
  )
    throw Error("size");
  // MK3S PETG, 0.4 mm nozzle, 3 perimeters, 4 top/bottom layers.
  // Allow for the overlap of walls and caps on thin parts.
  const walls = Math.min(
    s.volume,
    Math.max(0, s.surface - s.capArea) * 3 * (0.45 - 0.215 * layer),
  );
  const capThickness =
    (Math.max(4 * layer, 0.5) + Math.max(4 * layer, 0.7)) / 2;
  const caps = Math.min(
    s.volume - walls,
    s.capArea * capThickness * (1 - walls / s.volume),
  );
  const core = ((s.volume - walls - caps) * infill) / 100;
  const support = 0.18 * s.support;
  const polymer = walls + caps + core + support;
  const grams = Math.ceil((polymer / 1000) * 1.27 * 1.07 + 2);
  const layers = Math.ceil(s.mm[2] / layer);
  // Account for the profile's slowdown on small layers, its volumetric
  // flow ceiling, travel and acceleration on short perimeter segments.
  const wallTime = walls / Math.min(8, 0.41 * layer * 45);
  const fillTime = (core + support) / Math.min(8, 0.41 * layer * 125);
  const capTime = caps / Math.min(8, 0.41 * layer * 45);
  const seconds =
    wallTime * 1.55 + fillTime * 1.4 + capTime * 1.08 + layers * 1.25;
  const cooling = Math.min(
    layers * 15,
    polymer / (0.41 * layer * 15) + layers * 1.25,
  );
  const minutes = Math.ceil(3 + Math.max(seconds, cooling) / 60);
  if (minutes > 540 || grams > 950) throw Error("shift");
  return { grams, minutes };
}
const day = 86400000,
  hour = 3600000;
// Dubai is UTC+4. Only complete, uninterrupted plates fit a 09:00–18:00 shift.
export function slot(at: number, minutes: number, blocked: string[]) {
  for (let i = 0; i < 370; i++) {
    const date = Math.floor((at + 4 * hour) / day) * day;
    const start = Math.max(date + 5 * hour, at),
      end = start + minutes * 60000;
    if (
      new Date(date).getUTCDay() !== 0 &&
      !blocked.includes(new Date(date).toISOString().slice(0, 10)) &&
      end <= date + 14 * hour
    )
      return { start, end };
    at = date + day + 5 * hour;
  }
  throw Error("schedule");
}
export function quote(parts: Spec[], calendar: Calendar, now: number) {
  if (
    !parts.length ||
    parts.length > limits.parts ||
    parts.reduce((a, p) => a + p.qty, 0) > limits.copies
  )
    throw Error("count");
  const required: Stock = {};
  let minutes = 0;
  const lines = parts.map((p) => {
    const run = estimate(p);
    minutes += run.minutes * p.qty;
    const key = p.material + " " + p.colours[0];
    required[key] = (required[key] || 0) + run.grams * p.qty;
    return { ...run, ...p };
  });
  let materials = 0;
  const supplies = Object.entries(required).map(([key, weight]) => {
    const grams = Math.ceil(weight);
    const packs = Math.max(
      0,
      Math.ceil((grams - (calendar.stock[key] || 0)) / 1000),
    );
    // Spend logged grams only if they avoid purchasing another full roll.
    const stock = Math.max(0, grams - packs * 1000);
    const cost = Math.ceil(((stock + packs * 1000) * goldPackAED) / 10);
    materials += cost;
    return { key, grams, stock, packs, cost };
  });
  const needsRoll = supplies.some((r) => r.packs > 0);
  const earliest = slot(now + hour, 1, calendar.blocked).start;
  // Allow one hour for checkout, then start in the first available shift.
  // Supplier fulfilment and existing work can be covered with blocked dates.
  let end = Math.max(earliest, calendar.busyUntil),
    start = 0;
  for (const line of lines)
    for (let i = 0; i < line.qty; i++) {
      const next = slot(end, line.minutes, calendar.blocked);
      if (!start) start = next.start;
      end = next.end;
    }
  const ready = slot(end, 30, calendar.blocked).end;
  const printing = minutes * 25,
    setup = 3000;
  return {
    lines,
    supplies,
    needsRoll,
    minutes,
    start,
    end,
    ready,
    setup,
    printing,
    materials,
    total: setup + printing + materials,
  };
}
export type PrintQuote = ReturnType<typeof quote>;
export type PrintJob = {
  printer?: string;
  quote: PrintQuote;
  until: number;
  files: string[];
  version: 1;
};
export type Run = {
  id: string;
  reference: string;
  status: string;
  payment_status: string;
  job: PrintJob;
};
export type PrintDesk = {
  sourcing?: string;
  version: number;
  stock: Stock;
  blocked: string[];
  enabled: boolean;
  orders: Run[];
  log: {
    key: string;
    grams: number;
    used: number;
    at: number;
    order: string;
  }[];
};
