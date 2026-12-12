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
import { printOrder, printAdmin } from "../server/printing.js";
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
  colours: ["Black"],
  material: "PLA",
};
const now = Date.parse("2026-12-12T10:00:00+04:00");
const blank = { blocked: [], busyUntil: 0, stock: {} };
describe("Dubai print pricing", () => {
  it("measures volume, area and colour boundaries independently of offset", () => {
    const shape = block().shape;
    expect(shape.volume).toBeCloseTo(8000);
    expect(shape).toMatchObject({
      surface: 2400,
      support: 0,
      mm: [20, 20, 20],
    });
    expect(shape.sections[2]).toBeCloseTo(0.5);
    const cone = new ConeGeometry(9, 20, 12)
      .rotateX(Math.PI / 2)
      .translate(5, 8, 40);
    expect(
      canonical(
        cone.toNonIndexed().getAttribute("position").array as Float32Array,
      ).shape.sections[2],
    ).toBeCloseTo(0.875);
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
    const q = quote([part, part], { ...blank, stock: { "PLA Black": 1 } }, now);
    expect(q.materials).toBe(10000);
    expect(q.total).toBe(13000 + q.minutes * 25);
    expect(q.supplies[0].stock).toBe(0);
    const withStock = quote(
      [part],
      { ...blank, stock: { "PLA Black": 500 } },
      now,
    );
    expect(withStock.materials).toBe(withStock.lines[0].grams * 10);
    expect(withStock.needsRoll).toBe(false);
    expect(
      quote([part, { ...part, material: "PETG" }], blank, now).materials,
    ).toBe(22000);
  });
  it("prices multi-colour parts without double counting grams", () => {
    const q = quote(
      [{ ...part, colours: ["Black", "Yellow", "Blue", "White"] }],
      blank,
      now,
    );
    expect(q.materials).toBe(40000);
    expect(q.supplies.reduce((s, r) => s + r.grams, 0)).toBeLessThanOrEqual(
      q.lines[0].grams + 3,
    );
    expect(q.minutes).toBeGreaterThan(estimate(part).minutes);
    expect(estimate({ ...part, layer: 0.12 }).minutes).toBeGreaterThan(
      estimate(part).minutes,
    );
  });
  it("avoids Sundays, blocked dates, collisions and partial overnight plates", () => {
    const q = quote([part], blank, now);
    expect(q.start).toBe(Date.parse("2026-12-14T09:00:00+04:00"));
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
    function request(expected: number) {
      const head = Buffer.from(
        JSON.stringify({
          parts: [{ ...part, length: bytes.length }],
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
