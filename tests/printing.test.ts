import { describe, it, expect } from "vitest";
import { BoxGeometry, ConeGeometry } from "three";
import { canonical } from "../src/commerce/printImport.js";
import {
  measure,
  estimate,
  quote,
  slot,
  type Spec,
} from "../src/commerce/printModel.js";
import { printOrder, printAdmin, printEstimate } from "../server/printing.js";
import type { Context } from "../server/auth.js";
import { checkoutParameters } from "../server/stripe-checkout.js";
import type { Order } from "../src/commerce/types.js";
const block = (side = 20) =>
  canonical(
    new BoxGeometry(side, side, side).toNonIndexed().getAttribute("position")
      .array as Float32Array,
  );
const part: Spec = {
  shape: block().shape,
  layer: 0.2,
  infill: 15,
  qty: 1,
  colours: ["Gold"],
  material: "PETG",
};
const now = Date.parse("2026-12-12T10:00:00+04:00");
const blank = { blocked: [], busyUntil: 0, stock: {} };
describe("Dubai print pricing", () => {
  it("measures volume, area and solid caps independently of offset", () => {
    const shape = block().shape;
    expect(shape.volume).toBeCloseTo(8000);
    expect(shape).toMatchObject({
      surface: 2400,
      support: 0,
      mm: [20, 20, 20],
    });
    expect(shape.capArea).toBeCloseTo(800);
    const cone = new ConeGeometry(9, 20, 12)
      .rotateX(Math.PI / 2)
      .translate(5, 8, 40);
    expect(
      canonical(
        cone.toNonIndexed().getAttribute("position").array as Float32Array,
      ).shape.capArea,
    ).toBeCloseTo(243);
  });
  it("rejects malformed, non-finite, open and oversized parts", () => {
    const bytes = block().bytes;
    expect(() => measure(bytes.slice(0, -1))).toThrow();
    new DataView(bytes.buffer).setFloat32(96, NaN, true);
    expect(() => measure(bytes)).toThrow();
    expect(() => block(260)).toThrow();
    expect(() => canonical(block().points.slice(9))).toThrow();
  });
  it("charges one setup and one pack per material/colour and avoids charging for unused stock", () => {
    const q = quote([part, part], { ...blank, stock: { "PETG Gold": 1 } }, now);
    expect(q.materials).toBe(9500);
    expect(q.total).toBe(12500 + q.minutes * 25);
    expect(q.supplies[0].stock).toBe(0);
    const withStock = quote(
      [part],
      { ...blank, stock: { "PETG Gold": 500 } },
      now,
    );
    expect(withStock.materials).toBe(Math.ceil(withStock.lines[0].grams * 9.5));
    expect(withStock.needsRoll).toBe(false);
    expect(withStock.start).toBe(q.start);
    expect(q.supplies[0].grams).toBe(2 * q.lines[0].grams);
  });
  it("uses a single gold roll across a batch until an additional pack is needed", () => {
    const large = { ...part, shape: block(45).shape, qty: 40 };
    const q = quote([large], blank, now);
    expect(q.materials).toBe(19000);
    expect(q.supplies).toHaveLength(1);
    const stock = quote(
      [large],
      { ...blank, stock: { "PETG Gold": 900 } },
      now,
    );
    expect(stock.supplies[0].packs).toBe(1);
    expect(stock.supplies[0].stock).toBe(stock.supplies[0].grams - 1000);
  });
  it("checks the X, Y and Z limits separately", () => {
    const box = (x: number, y: number, z: number) =>
      canonical(
        new BoxGeometry(x, y, z).toNonIndexed().getAttribute("position")
          .array as Float32Array,
      );
    expect(box(250, 210, 210).shape.mm).toEqual([250, 210, 210]);
    expect(() => box(251, 1, 1)).toThrow("size");
    expect(() => box(1, 211, 1)).toThrow("size");
    expect(() => box(1, 1, 211)).toThrow("size");
  });
  it("rejects unsupported materials, colours, bands and dimensions on the preview API", async () => {
    const db = { rpc: () => ({ data: true }) } as unknown as Context["db"];
    for (const spec of [
      { material: "PLA" },
      { colours: ["Black"] },
      { colours: ["Translucent"] },
      { colours: ["Gold", "Gold"] },
      { shape: { ...part.shape, mm: [5, 211, 2] } },
    ]) {
      await expect(
        printEstimate(
          db,
          Buffer.from(JSON.stringify([{ ...part, ...spec }])),
          "test",
        ),
      ).rejects.toMatchObject({ name: "ZodError" });
      expect(() => estimate({ ...part, ...spec } as Spec)).toThrow();
    }
  });
  it("accounts for cooling on narrow MK3S parts", () => {
    const post = canonical(
      new BoxGeometry(12, 12, 90).toNonIndexed().getAttribute("position")
        .array as Float32Array,
    );
    const minutes = estimate({ ...part, shape: post.shape }).minutes;
    expect(minutes).toBeGreaterThan(90);
    expect(minutes).toBeLessThan(110);
    expect(estimate({ ...part, layer: 0.12 }).minutes).toBeGreaterThan(
      estimate(part).minutes,
    );
  });
  it("avoids Sundays, blocked dates, collisions and partial overnight plates", () => {
    const q = quote([part], blank, now);
    expect(q.start).toBe(Date.parse("2026-12-12T11:00:00+04:00"));
    expect(
      slot(Date.parse("2026-12-12T17:30:00+04:00"), 40, ["2026-12-14"]).start,
    ).toBe(Date.parse("2026-12-15T09:00:00+04:00"));
    expect(quote([part], { ...blank, busyUntil: q.end }, now).start).toBe(
      q.end,
    );
    expect(() => quote([{ ...part, qty: 51 }], blank, now)).toThrow();
    expect(() => estimate({ ...part, shape: block(200).shape })).toThrow();
  });
  it("rejects non-admin access before loading any jobs", async () => {
    await expect(
      printAdmin({ role: "support", isAdmin: true, aal: "aal2" } as Context, {
        action: "view",
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("re-measures model data before saving a private fixed-price order, rejecting tampering and concurrent changes", async () => {
    const { bytes } = block();
    const q = quote([part], blank, Date.now());
    const profile = {
      version: 1,
      enabled: true,
      stock: {},
      blocked: [],
      holds: [],
      log: [],
    };
    let saved: Order | undefined;
    const paths: string[] = [];
    const items = {
      shop_items: {
        id: "example",
        currency: "AED",
        tax_mode: "none",
        kind: "service",
        slug: "3d-printing",
        published: false,
      },
      business_settings: {
        legal_approved: true,
        stripe_enabled: true,
        terms: "terms",
        privacy: "privacy",
        refund_policy: "refund",
      },
    };
    const store = {
      list: () => ({ data: [{ name: "0000000001.json" }] }),
      download: () => ({ data: new Blob([JSON.stringify(profile)]) }),
      upload: (path: string) => {
        if (paths.includes(path)) return { error: {} };
        paths.push(path);
        return { data: {} };
      },
    };
    const db = {
      storage: { from: () => store },
      from: (table: keyof typeof items) => ({
        select() {
          return this;
        },
        eq() {
          return this;
        },
        order() {
          return this;
        },
        range: () => ({ data: [] }),
        single: () => ({ data: items[table] }),
        maybeSingle: () => ({ data: null }),
      }),
      rpc: (name: string, args: { p_order: Order }) => {
        if (name === "create_order_bundle") {
          saved = args.p_order;
          return { data: saved.id };
        }
        return { data: true };
      },
    };
    const ctx = {
      db,
      user: { id: crypto.randomUUID(), email: "test@example.invalid" },
    } as unknown as Context;
    function request(expected: number, override: Record<string, unknown> = {}) {
      const head = Buffer.from(
        JSON.stringify({
          parts: [{ ...part, ...override, length: bytes.length }],
          key: crypto.randomUUID(),
          customer: {
            client_name: "Test",
            company: "",
            billing_address: "Test",
            phone_e164: "+971500000000",
            accept_terms: true,
          },
          readyDay: new Date(q.ready + 14400000).toISOString().slice(0, 10),
          expected,
        }),
      );
      const size = Buffer.alloc(4);
      size.writeUInt32LE(head.length);
      return Buffer.concat([size, head, bytes]);
    }
    for (const override of [
      { material: "PLA" },
      { colours: ["Translucent"] },
      { colours: ["Gold", "Black"] },
    ]) {
      await expect(
        printOrder(ctx, request(q.total, override)),
      ).rejects.toMatchObject({ name: "ZodError" });
    }
    await expect(printOrder(ctx, request(100))).rejects.toMatchObject({
      status: 409,
    });
    expect(paths).toHaveLength(0);
    const order = await printOrder(ctx, request(q.total));
    expect(paths).toEqual([
      "state/0000000002.json",
      "models/" + order.id + "/0.stl",
    ]);
    expect(saved).toMatchObject({
      total_minor: q.total,
      currency: "AED",
      status: "awaiting_payment",
    });
    expect(saved!.item_snapshot.title).toBe("3D printing · Prusa MK3S");
    expect(saved!.item_snapshot.scope).toContain("Gold PETG");
    const checkout = checkoutParameters(
      saved!,
      ctx.user.email!,
      "https://example.invalid",
      undefined,
      undefined,
      { expiresAt: Math.floor(saved!.item_snapshot.print!.until / 1000) },
    );
    expect(checkout.line_items![0].price_data).toMatchObject({
      currency: "aed",
      unit_amount: q.total,
    });
    await expect(printOrder(ctx, request(q.total))).rejects.toMatchObject({
      status: 409,
    });
  });
});
