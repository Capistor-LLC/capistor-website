import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { staffRole, type Context } from "./auth.js";
import { database } from "./runtime.js";
import { HttpError } from "./policy.js";
import {
  kinds,
  issues,
  clientReport,
  statement,
  type RecordView,
  type Ledger,
  type Attachment,
} from "../src/commerce/eventLedger.js";
export const bucket = "event-records-private";
type Store = ReturnType<typeof database>["storage"];
export type RecordData = Omit<RecordView, "link"> & {
  gallery?: import("./event-media.js").Gallery;
  settlement?: import("./event-billing.js").Settlement;
  visitBlocks?: Record<string, string[]>;
  project?: import("../src/commerce/eventVisitModel.js").Project;
  hash: string;
  updated: string;
  author: string;
};
const date = z.iso.date(),
  clock = z.union([z.literal(""), z.iso.time({ precision: -1 })]);
const amount = z.number().int().min(0).max(999999999);
const name = z.string().trim().min(1).max(160);
const profile = z
  .object({
    client: name,
    project: name,
    ref: z.string().max(100),
    contact: z.string().max(1200),
    notes: z.string().max(5000),
    bank: z.string().max(500),
    first: amount,
    extra: amount,
    remote: amount,
    sourcing: amount.optional(),
  })
  .strict();
const ledger = z
  .object({
    profile,
    rows: z
      .array(
        z
          .object({
            id: z.uuid(),
            date,
            start: clock,
            end: z.union([clock, z.literal("24:00")]),
            kind: z.enum(kinds),
            text: z.string().trim().min(1).max(900),
            cost: amount,
            amount,
            state: z.enum(["Logged", "Proposed", "Approved"]),
            visible: z.boolean(),
          })
          .strict(),
      )
      .max(1000),
    files: z
      .array(
        z.object({ key: z.uuid(), date, name, visible: z.boolean() }).strict(),
      )
      .max(200),
  })
  .strict();
const op = z
  .object({
    action: z.enum([
      "list",
      "open",
      "history",
      "create",
      "save",
      "upload",
      "attach",
      "download",
      "freeze",
      "share",
      "refresh",
      "revoke",
    ]),
    id: z.uuid().optional(),
    version: z.number().int().positive().optional(),
    data: ledger.optional(),
    key: z.uuid().optional(),
    name: name.optional(),
    date: date.optional(),
  })
  .strict();
const bad = () =>
  new HttpError(404, "This record is unavailable or the link has expired.");
const check = <T>(r: { data: T | null; error: unknown }) => {
  if (r.error || r.data === null)
    throw new HttpError(
      503,
      "Record storage unavailable. Reopen before retrying.",
    );
  return r.data;
};
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const path = (id: string, v: number) =>
  id + "/history/" + String(v).padStart(10, "0") + ".json";
const filePath = (id: string, key: string) => id + "/files/" + key;
export async function read(
  store: Store,
  id: string,
  version?: number,
): Promise<RecordData> {
  if (!version) {
    const [latest] = check(
      await store.from(bucket).list(id + "/history", {
        limit: 1,
        sortBy: { column: "name", order: "desc" },
      }),
    );
    if (!latest) throw bad();
    version = Number(latest.name.split(".")[0]);
  }
  const file = check(await store.from(bucket).download(path(id, version)));
  const r = JSON.parse(await file.text()) as RecordData;
  if (r.id !== id || r.version !== version) throw bad();
  return r;
}
// Immutable, monotonically numbered objects. Concurrent updates compete for the
// same unique object key. Storage never overwrites an existing revision.
export async function append(store: Store, r: RecordData) {
  const json = Buffer.from(JSON.stringify(r));
  if (json.length > 5000000)
    throw new HttpError(
      413,
      "Archive this account and start a new service period.",
    );
  const result = await store.from(bucket).upload(path(r.id, r.version), json, {
    upsert: false,
    contentType: "application/json",
    cacheControl: "0",
  });
  if (result.error && /duplicate|exists|conflict/i.test(result.error.message))
    throw new HttpError(
      409,
      "A newer revision exists. Reopen the account before editing.",
    );
  check(result);
}
async function download(
  store: Store,
  id: string,
  key: string,
  files: Attachment[],
) {
  const f = files.find((x) => x.key === key);
  if (!f) throw bad();
  return {
    url: check(
      await store
        .from(bucket)
        .createSignedUrl(filePath(id, key), 120, { download: f.name }),
    ).signedUrl,
  };
}
export async function readReport(raw: unknown, store = database().storage) {
  const { id, token, key } = z
    .object({
      id: z.uuid(),
      token: z.string().regex(/^[a-f0-9]{64}$/),
      key: z.uuid().optional(),
    })
    .strict()
    .parse(raw);
  const current = await read(store, id);
  if (
    current.project ||
    !current.shared ||
    current.hash !== hash(token) ||
    Date.parse(current.expires) <= Date.now()
  )
    throw bad();
  const published = await read(store, id, current.shared);
  const report = clientReport(published.ledger, published.updated);
  return key ? download(store, id, key, report.files) : report;
}
export function validateLedger(raw: unknown, old: Ledger) {
  const data = ledger.parse(raw);
  const problem = issues(data.rows);
  if (problem) throw new HttpError(400, problem);
  if (
    new Set(data.rows.map((r) => r.id)).size !== data.rows.length ||
    data.files.length !== old.files.length ||
    data.files.some(
      (f, i) =>
        f.key !== old.files[i].key ||
        f.name !== old.files[i].name ||
        f.date !== old.files[i].date,
    )
  )
    throw new HttpError(400, "Invalid record references.");
  return data;
}
export async function manageEvents(ctx: Context, raw: unknown) {
  staffRole(ctx, ["owner", "admin"]);
  const b = op.parse(raw),
    store = ctx.db.storage;
  if (b.action === "list") {
    const ids = check(
      await store
        .from(bucket)
        .list("", { limit: 10, offset: (b.version ? b.version - 1 : 0) * 10 }),
    )
      .map((x) => x.name)
      .filter((x) => z.uuid().safeParse(x).success);
    return {
      accounts: await Promise.all(
        ids.map(async (key) => {
          const {
            ledger: { profile },
          } = await read(store, key);
          return { id: key, name: profile.client + " · " + profile.project };
        }),
      ),
    };
  }
  const create = b.action === "create",
    id = create ? randomUUID() : z.uuid().parse(b.id);
  const r: RecordData = create
    ? {
        id,
        version: 0,
        ledger: {
          profile: profile.parse(b.data?.profile),
          rows: [],
          files: [],
        },
        statements: [],
        hash: "",
        shared: 0,
        expires: "",
        updated: "",
        author: "",
      }
    : await read(store, id);
  function view(link?: string): RecordView {
    const { version, ledger, statements, shared, expires } = r;
    return {
      id,
      version,
      ledger,
      statements,
      shared,
      expires,
      link,
      managed: !!r.project,
      projectBilling: !!r.settlement,
    };
  }
  if (b.action === "open") return view();
  if (b.action === "history") {
    if (!b.version || b.version > r.version) throw bad();
    const old = await read(store, id, b.version);
    return {
      ...old.ledger.profile,
      updated: old.updated,
      rows: old.ledger.rows,
      files: old.ledger.files,
    };
  }
  if (b.action === "download")
    return download(store, id, z.uuid().parse(b.key), r.ledger.files);
  if (!create && b.version !== r.version)
    throw new HttpError(409, "Record changed. Reopen the account first.");
  if (r.project && ["share", "refresh"].includes(b.action))
    throw new HttpError(
      403,
      "This project requires an individual verified account.",
    );
  if (r.settlement && b.action === "freeze")
    throw new HttpError(403, "Use the project’s billing records.");
  let link: string | undefined;
  switch (b.action) {
    case "create":
    case "save":
      if (r.settlement) {
        const next = validateLedger(b.data, r.ledger);
        const money = (l: Ledger) =>
          l.rows
            .filter((e) => e.amount || e.state === "Approved")
            .sort((x, y) => x.id.localeCompare(y.id))
            .map((e) =>
              Object.entries(e).sort(([a], [b]) => a.localeCompare(b)),
            );
        if (JSON.stringify(money(next)) !== JSON.stringify(money(r.ledger)))
          throw new HttpError(
            403,
            "Manage financial entries through Billing & payments.",
          );
      }
      r.ledger = validateLedger(b.data, r.ledger);
      break;
    case "upload": {
      const key = randomUUID();
      return {
        key,
        token: check(
          await store
            .from(bucket)
            .createSignedUploadUrl(filePath(id, key), { upsert: false }),
        ).token,
      };
    }
    case "attach": {
      const key = z.uuid().parse(b.key);
      if (
        r.ledger.files.length >= 200 ||
        r.ledger.files.some((f) => f.key === key)
      )
        throw new HttpError(
          400,
          "Attachment already present or file limit reached.",
        );
      check(await store.from(bucket).info(filePath(id, key)));
      r.ledger.files.push({
        key,
        name: name.parse(b.name),
        date: date.parse(b.date),
        visible: false,
      });
      break;
    }
    case "freeze": {
      const l = r.ledger;
      if (
        !l.profile.bank.trim() ||
        !l.rows.some((x) => x.visible && x.state === "Approved" && x.amount) ||
        l.rows.some((x) => !x.visible && x.state === "Approved" && x.amount)
      )
        throw new HttpError(
          400,
          "Include all confirmed financial entries and your bank details first.",
        );
      const number =
        "CT-" +
        id.slice(0, 12).toUpperCase() +
        "-R" +
        (r.statements.length + 1);
      r.statements.push(statement(l, number, false));
      break;
    }
    case "refresh":
      if (!r.hash || Date.parse(r.expires) <= Date.now()) throw bad();
      r.shared = r.version;
      break;
    case "share": {
      const token = randomBytes(32).toString("hex");
      r.hash = hash(token);
      r.shared = r.version;
      r.expires = new Date(Date.now() + 30 * 86400000).toISOString();
      link = "/portal/event#" + id + "." + token;
      break;
    }
    case "revoke":
      r.hash = "";
      r.shared = 0;
      r.expires = "";
      break;
  }
  r.version++;
  r.updated = new Date().toISOString();
  r.author = ctx.user.id;
  await append(store, r);
  return view(link);
}
