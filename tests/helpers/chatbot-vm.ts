/**
 * Runs the real public/bhy-chatbot.js inside a Node sandbox (a stub DOM, a fake clock, a fake live-leave feed and a fake
 * session storage) and returns its test hook, so the chatbot's matching and answers can be tested without a browser.
 * The chatbot only exposes this hook when a page defines window.__bhyTest, which never happens on the real website.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const SRC = fs.readFileSync(path.join(__dirname, "..", "..", "public", "bhy-chatbot.js"), "utf8");

/* eslint-disable @typescript-eslint/no-explicit-any */
function stub(): any {
  const f = function () {};
  return new Proxy(f, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => "" : k === "then" ? undefined : k === "contains" || k === "matches" ? () => false : k === "length" ? 0 : stub()),
    apply: () => stub(),
    construct: () => stub(),
    set: () => true,
    has: () => true,
  });
}

export interface Reply {
  t: string;
  o?: [string, string][];
}
export interface ChatbotApi {
  GREETING: string;
  RECS: { i: number; name: string; spec: string; slug: string | null; x: unknown[] | null; w: unknown[] | null; tk: { s: string; k: string }[] }[];
  resolveDoctor(text: string, ids: string[] | null): { s: "one" | "ask" | "none"; r?: { name: string; slug: string | null }; c?: { name: string }[]; single?: boolean };
  NOISE(word: string): boolean;
  qtok(text: string): unknown[];
  answer(text: string, lang?: "en" | "ru" | "ur"): Promise<Reply>;
  H(code: string): ((l: string) => string | Reply) & { lv?: number };
  loadLeaves(): Promise<void>;
  greeting: { show(): void; hide(): void; seen(): boolean; mark(): void; shown(): boolean };
  ctx: { rec: unknown; D: unknown };
  LV: { ok: boolean; map: Record<string, unknown> };
}

export interface LoadOptions {
  /** Pakistan date/time the chatbot should believe it is (its own test hook, like the original test page). */
  now?: { y: number; m: number; d: number; min?: number };
  /** An absolute instant, to test the Asia/Karachi conversion itself (no __bhyNow). */
  instant?: string;
  /** doctor slug -> [[start, end], ...]; undefined = an empty feed. */
  leaves?: Record<string, [string, string][]>;
  /** Make the feed request fail. */
  feedDown?: boolean;
  /** Share a session storage between two loads to simulate several page loads in one visit. */
  storage?: Map<string, string>;
}

export function loadChatbot(opts: LoadOptions = {}) {
  const timers: { fn: () => void; ms: number }[] = [];
  const storage = opts.storage ?? new Map<string, string>();
  let requests = 0;
  const sandbox: Record<string, any> = {
    document: stub(),
    navigator: { language: "en" },
    console,
    Intl,
    Promise,
    JSON,
    Math,
    URL,
    setTimeout: (fn: () => void, ms: number) => (timers.push({ fn, ms }), timers.length),
    clearTimeout: () => {},
    sessionStorage: { getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null), setItem: (k: string, v: string) => void storage.set(k, String(v)) },
    fetch: async () => {
      requests++;
      if (opts.feedDown) throw new Error("offline");
      return { ok: true, json: async () => ({ v: 1, available: true, generatedAt: "t", today: "t", leaves: opts.leaves ?? {} }) };
    },
  };
  sandbox.window = sandbox;
  if (opts.instant) {
    const fixed = new Date(opts.instant).getTime();
    sandbox.Date = class extends Date {
      constructor(...a: any[]) {
        if (a.length) super(...(a as [any]));
        else super(fixed);
      }
      static now() {
        return fixed;
      }
    };
  }
  if (opts.now) {
    const dt = new Date(Date.UTC(opts.now.y, opts.now.m - 1, opts.now.d));
    sandbox.__bhyNow = { y: opts.now.y, m: opts.now.m, d: opts.now.d, wd: dt.getUTCDay(), min: opts.now.min ?? 600 };
  }
  let api: ChatbotApi | null = null;
  sandbox.__bhyTest = (a: ChatbotApi) => void (api = a);
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  if (!api) throw new Error("The chatbot did not expose its test hook.");
  const bot = api as ChatbotApi;
  return {
    api: bot,
    timers,
    storage,
    requests: () => requests,
    ask: async (text: string, lang?: "en" | "ru" | "ur") => (await bot.answer(text, lang)).t,
    askFull: (text: string, lang?: "en" | "ru" | "ur") => bot.answer(text, lang),
    /** Runs a button (chip) action like a click would. */
    async choose(code: string, lang: "en" | "ru" | "ur" = "en"): Promise<string> {
      const fn = bot.H(code);
      if (fn.lv) await bot.loadLeaves();
      const r = fn(lang);
      return typeof r === "string" ? r : r.t;
    },
  };
}
