export const printSlug = "3d-printing";
export const palette = {
  Black: "#303740",
  White: "#f5f6f5",
  Grey: "#98a3ac",
  Blue: "#2971d5",
  Red: "#d74b41",
  Green: "#129572",
  Yellow: "#f1bc31",
  Orange: "#f07135",
} as const;
export type Colour = keyof typeof palette;
export type Material = "PLA" | "PETG";
export type Geometry = {
  mm: number[];
  volume: number;
  surface: number;
  support: number;
  sections: number[];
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
export const rates = { PLA: 100, PETG: 120 };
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
    mm.some((d) => d < 0.4 || d > 250.001) ||
    volume < 5 ||
    volume > mm[0] * mm[1] * mm[2] + 0.01
  )
    throw Error("size");
  // Integrate the signed projected area up to each possible colour boundary.
  // On either side of the middle vertex the cut-off tip is a similar triangle.
  const cuts = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4].map((r) => mm[2] * r);
  const sections = cuts.map(() => 0);
  for (let i = 0; i < n; i++) {
    const pos = i * 50 + 96;
    const read = (k: number) => v.getFloat32(pos + k * 4, true);
    const projected =
      ((read(3) - read(0)) * (read(7) - read(1)) -
        (read(4) - read(1)) * (read(6) - read(0))) /
      2;
    if (!projected) continue;
    const a = read(2) - min[2],
      b = read(5) - min[2],
      c = read(8) - min[2];
    const low = Math.min(a, b, c),
      high = Math.max(a, b, c),
      mid = a + b + c - low - high,
      mean = (a + b + c) / 3;
    for (let j = 0; j < cuts.length; j++) {
      const h = cuts[j];
      const capped =
        h <= low
          ? h
          : h >= high
            ? mean
            : h <= mid
              ? h - (h - low) ** 3 / (3 * (mid - low) * (high - low))
              : mean - (high - h) ** 3 / (3 * (high - low) * (high - mid));
      sections[j] += projected * capped;
    }
  }
  return {
    mm,
    volume,
    surface: area,
    support: Math.max(0, support),
    sections: sections.map((x) => Math.min(1, Math.abs(x) / volume)),
  };
}
export function estimate(part: Spec) {
  const { shape: s, layer, infill, material, colours } = part;
  const changes = colours.length - 1;
  if (
    changes &&
    (s.mm[0] > 215 || s.mm[1] > 215 || s.mm[2] / colours.length < layer * 2)
  )
    throw Error("colour");
  // Three 0.42 mm perimeters, solid caps, sparse interior, support,
  // purge and handling. Time includes layer travel and setup per plate.
  const wall = Math.min(s.volume, s.surface * 1.18);
  const polymer = wall + ((s.volume - wall) * infill) / 100 + 0.18 * s.support;
  const layers = Math.ceil(s.mm[2] / layer);
  const density = material === "PLA" ? 1.24 : 1.27;
  const grams = Math.ceil((polymer / 1000) * density * 1.07 + 2 + changes * 3);
  const flow = Math.min(
    material === "PLA" ? 11 : 8,
    0.42 * layer * (material === "PLA" ? 110 : 85),
  );
  const minutes = Math.ceil(
    10 + changes * 3 + ((polymer / flow) * 1.18 + layers * 2.4) / 60,
  );
  if (minutes > 540 || grams > 950) throw Error("shift");
  const cuts = [[], [2], [1, 3], [0, 2, 4]][changes];
  const bands = [0, ...cuts.map((k) => s.sections[k]), 1];
  const perColour = colours.map(
    (_, i) =>
      Math.max(
        0,
        (polymer / 1000) * density * 1.07 * (bands[i + 1] - bands[i]),
      ) + (i === 0 ? 2 : 3),
  );
  return { grams, minutes, perColour };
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
    p.colours.forEach((c, i) => {
      const key = p.material + " " + c;
      required[key] = (required[key] || 0) + run.perColour[i] * p.qty;
    });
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
    const cost = Math.ceil(
      ((stock + packs * 1000) * rates[key.split(" ")[0] as Material]) / 10,
    );
    materials += cost;
    return { key, grams, stock, packs, cost };
  });
  const needsRoll = supplies.some((r) => r.packs > 0);
  const earliest = slot(now + hour, 1, calendar.blocked).start;
  const afterSupply = needsRoll
    ? slot(
        Math.floor((earliest + 4 * hour) / day) * day + day + 5 * hour,
        1,
        calendar.blocked,
      ).start
    : earliest;
  let end = Math.max(afterSupply, calendar.busyUntil),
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
