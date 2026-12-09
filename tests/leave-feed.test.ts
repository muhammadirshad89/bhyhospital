import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { __setPoolForTests } from "../src/lib/db/client";
import { buildChatbotFeed, CHATBOT_HORIZON_DAYS, unavailableFeed } from "../src/lib/leave/chatbot-feed";
import { MemoryLeaveStore } from "../src/lib/leave/memory-store";
import { cancelLeave, createLeave } from "../src/lib/leave/service";

const admin = { id: "00000000-0000-4000-8000-0000000000aa", email: "a@b.c", name: "Admin" };
const today = "2026-11-28";
const ctx = { knownDoctorSlugs: new Set(["dr-a", "dr-b", "dr-c"]), today };

describe("the chatbot's live leave feed", () => {
  it("contains only doctor slug and dates; never the reason or who entered it", async () => {
    const store = new MemoryLeaveStore();
    await createLeave(store, admin, { doctorSlug: "dr-a", startDate: "2026-11-26", endDate: "2026-12-18", reason: "PRIVATE FAMILY MATTER" }, ctx);
    const feed = buildChatbotFeed(await store.listLeaves(), today, new Date("2026-11-28T05:00:00Z"));
    assert.deepEqual(feed, { v: 1, available: true, generatedAt: "2026-11-28T05:00:00.000Z", today, leaves: { "dr-a": [["2026-11-26", "2026-12-18"]] } });
    const json = JSON.stringify(feed);
    for (const secret of ["PRIVATE", "Admin", "a@b.c", admin.id]) assert.ok(!json.includes(secret), secret);
  });
  it("a cancelled leave disappears from the feed immediately; ended leaves are not included", async () => {
    const store = new MemoryLeaveStore();
    const a = await createLeave(store, admin, { doctorSlug: "dr-a", startDate: "2026-11-26", endDate: "2026-12-18", reason: "" }, ctx);
    await createLeave(store, admin, { doctorSlug: "dr-b", startDate: "2026-11-01", endDate: "2026-11-27", reason: "" }, { ...ctx, today: "2026-11-01" });
    await createLeave(store, admin, { doctorSlug: "dr-c", startDate: "2026-11-28", endDate: "2026-11-28", reason: "" }, ctx);
    let feed = buildChatbotFeed(await store.listLeaves(), today, new Date());
    assert.deepEqual(Object.keys(feed.leaves).sort(), ["dr-a", "dr-c"], "dr-b's leave ended yesterday");
    await cancelLeave(store, admin, a.id);
    feed = buildChatbotFeed(await store.listLeaves(), today, new Date());
    assert.deepEqual(Object.keys(feed.leaves), ["dr-c"]);
  });
  it("only leaves starting within the horizon are sent; several leaves of one doctor are sorted", async () => {
    const store = new MemoryLeaveStore();
    await createLeave(store, admin, { doctorSlug: "dr-a", startDate: "2027-02-10", endDate: "2027-02-12", reason: "" }, ctx);
    await createLeave(store, admin, { doctorSlug: "dr-b", startDate: "2026-12-20", endDate: "2026-12-22", reason: "" }, ctx);
    await createLeave(store, admin, { doctorSlug: "dr-b", startDate: "2026-11-29", endDate: "2026-12-01", reason: "" }, ctx);
    const feed = buildChatbotFeed(await store.listLeaves(), today, new Date());
    assert.equal(CHATBOT_HORIZON_DAYS, 60);
    assert.deepEqual(feed.leaves, { "dr-b": [["2026-11-29", "2026-12-01"], ["2026-12-20", "2026-12-22"]] });
  });
  it("an unavailable feed says so (the chatbot then admits it cannot check)", () => {
    assert.deepEqual(unavailableFeed(today, new Date("2026-11-28T05:00:00Z")), { v: 1, available: false, generatedAt: "2026-11-28T05:00:00.000Z", today, leaves: {} });
  });
});

describe("GET /api/doctor-leaves", () => {
  // A hook (active only in this test process) gives the route a minimal stand-in for next/server, which is not installed here.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Module = require("node:module") as { _load: (request: string, ...rest: unknown[]) => unknown };
  const originalLoad = Module._load;
  class NextResponse {
    static json(body: unknown, init?: { status?: number; headers?: Record<string, string> }) {
      return { body, status: init?.status ?? 200, headers: init?.headers ?? {} };
    }
  }
  Module._load = (request: string, ...rest: unknown[]) => (request === "next/server" ? { NextResponse } : originalLoad.call(Module, request, ...rest));
  const KEYS = ["DATABASE_URL", "POSTGRES_URL", "DATABASE_URL_POOLED", "DATABASE_URL_DIRECT", "DIRECT_URL", "POSTGRES_URL_NON_POOLING", "DATABASE_URL_UNPOOLED", "POSTGRES_URL_POOLED"];
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  const reset = () => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };
  afterEach(() => { __setPoolForTests(null); reset(); });
  const clear = () => { for (const k of KEYS) delete process.env[k]; };
  type Res = { body: { available: boolean; leaves: Record<string, string[][]> }; status: number; headers: Record<string, string> };
  const call = async () => (await (await import("../src/app/api/doctor-leaves/route")).GET()) as unknown as Res;
  const row = (slug: string, s: string, e: string) => ({ id: "i", doctor_slug: slug, start_date: s, end_date: e, reason: "PRIVATE", status: "active", created_by: "u", created_by_name: "SECRET ADMIN", updated_by: "u", updated_by_name: "SECRET ADMIN", created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", cancelled_at: null });

  it("returns dates only (from the database), cached for 30 s at the edge", async () => {
    clear(); process.env.DATABASE_URL_POOLED = "postgres://u:p@pooled.db.prisma.io:5432/postgres";
    __setPoolForTests({ query: async () => ({ rows: [row("dr-a", "2099-01-01", "2099-01-05")] }), connect: async () => { throw new Error("unused"); } } as never);
    const r = await call();
    assert.equal(r.status, 200);
    assert.equal(r.headers["Cache-Control"], "public, max-age=0, s-maxage=30, stale-while-revalidate=60");
    assert.ok(r.body.available);
    assert.ok(!JSON.stringify(r.body).match(/PRIVATE|SECRET|created|reason/));
  });
  it("without a database it says 'unavailable' (never cached) and never throws", async () => {
    clear();
    const r = await call();
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.available, r.headers["Cache-Control"]], [false, "no-store"]);
  });
  it("a database failure gives 503 + no-store, and nothing about the error is revealed", async () => {
    clear(); process.env.DATABASE_URL_POOLED = "postgres://u:p@pooled.db.prisma.io:5432/postgres";
    __setPoolForTests({ query: async () => { throw Object.assign(new Error("password authentication failed for user u"), { code: "28P01" }); }, connect: async () => { throw new Error("unused"); } } as never);
    const origErr = console.error; const logged: string[] = []; console.error = (...a: unknown[]) => void logged.push(a.join(" "));
    try { const r = await call(); assert.equal(r.status, 503); assert.equal(r.headers["Cache-Control"], "no-store"); assert.equal(r.body.available, false); assert.ok(!JSON.stringify(r.body).includes("password")); } finally { console.error = origErr; }
    assert.ok(logged.every((l) => !/password authentication|user u/.test(l)), logged.join("|"));
  });
  it("the admin actions refresh the feed immediately when a leave is added, changed or cancelled", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const actions = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "src", "app", "admin", "actions.ts"), "utf8") as string;
    assert.ok(/revalidatePath\("\/api\/doctor-leaves"\)/.test(actions));
    const calls = actions.split("refreshPublicSite();").length - 1;
    assert.equal(calls, 3, "create, update and cancel each refresh the public site and the chatbot feed");
  });
});
