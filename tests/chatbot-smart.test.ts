import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChatbot } from "./helpers/chatbot-vm";

const SHAHMEEN = "shahmeen-siddiqui";
const LEAVE: Record<string, [string, string][]> = { [SHAHMEEN]: [["2026-11-26", "2026-12-18"]] };
const FRI_20_NOV = { y: 2026, m: 11, d: 20, min: 990 };
const SAT_28_NOV = { y: 2026, m: 11, d: 28, min: 600 };
const bold = (name: string) => `**${name}**`;

describe("doctor recognition: the right doctor, whatever the spelling", () => {
  const bot = loadChatbot({ now: FRI_20_NOV });
  const others = bot.api.RECS.filter((r) => r.slug !== SHAHMEEN).map((r) => r.name);

  it("1. correct spelling: the doctor's name, specialty, schedule, qualifications", async () => {
    const t = await bot.ask("Dr Shahmeen Siddiqui");
    assert.ok(t.startsWith("**Dr. Shahmeen Siddiqui** — Chest Specialist"));
    assert.ok(t.includes("Tue, Thu, Sat · 08:00 PM – 09:00 PM"));
    assert.ok(t.includes("Qualifications (website): MBBS, DTCD"));
  });
  it("2. wrong spellings and 3. shortened names all find the same doctor, with no other doctor mixed in", async () => {
    for (const q of ["Dr Shaheen Siddiqui", "Dr Shahmeen Sidiqui", "Dr Shameen Siddiqui", "dr shahmin siddiqi", "Shahmeen", "Dr Shahmeen", "shahmeen siddiqui", "Dr. SHAHMEEN"]) {
      const t = await loadChatbot({ now: FRI_20_NOV }).ask(q);
      assert.ok(t.startsWith("**Dr. Shahmeen Siddiqui** — Chest Specialist"), q);
      for (const o of others) assert.ok(!t.includes(o), `${q}: mentions ${o}`);
    }
  });
  it("never lectures about spelling or says the website name differs", async () => {
    for (const q of ["Dr Shaheen Siddiqui", "Dr Shameen", "ڈاکٹر شاہمین صدیقی"]) {
      const t = await loadChatbot({ now: FRI_20_NOV }).ask(q);
      assert.ok(!/spelling|spelt|differs|different name|same doctor|confirm whether/i.test(t), `${q}: ${t}`);
    }
  });
  it("4. Roman Urdu", async () => {
    const t = await bot.ask("Mujhe Dr Shahmeen ka time bata dein.");
    assert.ok(t.startsWith("**Dr. Shahmeen Siddiqui** — Chest Specialist"));
    assert.ok(/ki is waqt koi chhutti darj nahi/.test(t) && t.includes("08:00 PM – 09:00 PM"));
    assert.ok((await bot.ask("Dr Shahmeen Siddiqui ka OPD time kya hai?")).includes("Chest Specialist"));
  });
  it("5. Urdu (script) names and questions", async () => {
    for (const q of ["ڈاکٹر شاہمین صدیقی", "ڈاکٹر شاہمین آج کل ہسپتال میں موجود ہیں؟", "شاہمین"]) {
      const t = await loadChatbot({ now: FRI_20_NOV }).ask(q);
      assert.ok(t.startsWith("**Dr. Shahmeen Siddiqui**"), q);
      assert.ok(/[\u0600-\u06FF]/.test(t), `${q} should be answered in Urdu`);
      for (const o of others) assert.ok(!t.includes(o), `${q}: mentions ${o}`);
    }
    const lal = await loadChatbot({ now: FRI_20_NOV }).ask("ڈاکٹر لال کمار");
    assert.ok(lal.startsWith("**Dr. Lal Kumar**"));
  });
  it("answers in the visitor's language (English, Roman Urdu, Urdu)", async () => {
    assert.ok(/is not on leave at present/.test(await loadChatbot({ now: FRI_20_NOV }).ask("Is Dr Shahmeen Siddiqui available?")));
    assert.ok(/koi chhutti darj nahi/.test(await loadChatbot({ now: FRI_20_NOV }).ask("Dr Shahmeen ka time bata dein")));
    assert.ok(/اس وقت کوئی چھٹی درج نہیں/.test(await loadChatbot({ now: FRI_20_NOV }).ask("ڈاکٹر شاہمین صدیقی")));
  });
  it("every doctor is found by his or her own full name, and by the schedule-file spelling, and is never confused with another", () => {
    for (const r of bot.api.RECS) {
      const res = bot.api.resolveDoctor(r.name, null);
      assert.ok(res.s === "one" && res.r === (r as unknown), `${r.name} resolved to ${res.s} ${res.r?.name ?? res.c?.map((c) => c.name)}`);
      if (r.x) {
        const ex = (r.x as unknown[])[0] as string;
        const res2 = bot.api.resolveDoctor(ex, null);
        assert.ok(res2.s === "one" && res2.r === (r as unknown), `${ex} resolved to ${res2.s} ${res2.r?.name ?? res2.c?.map((c) => c.name)}`);
      }
    }
  });
  it("no doctor name word is mistaken for an ordinary question word (every part of every name is kept when it is typed)", () => {
    for (const r of bot.api.RECS) {
      const words = r.name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3 && !["prof", "capt", "retd", "doctor"].includes(w));
      assert.equal(bot.api.qtok(r.name).length, words.length, `${r.name}: a word of the name is being ignored`);
    }
  });
  it("initials help: 'Dr. M. Raza' is Dr. Muhammad Raza, not Dr. Syed Shahid Raza", () => {
    const r = bot.api.resolveDoctor("Dr. M. Raza", null);
    assert.ok(r.s === "one" && r.r?.name === "Dr. Muhammad Raza");
    assert.equal(bot.api.resolveDoctor("Dr Raza", null).s, "ask");
  });
  it("question words and department words are never taken for doctor names", () => {
    for (const q of ["Chest specialist kon kon hain?", "Skin specialist kaun hain?", "Who is the cardiologist at BHY Hospital?", "What is BHY Hospital?", "CT Scan availability", "Aaj kaun se doctors available hain?", "Hospital se rabta kese karen?", "Show all cardiologists", "Gynaecology department mein kaun kaun se doctors hain?"]) {
      assert.equal(bot.api.resolveDoctor(q, null).s, "none", q);
    }
  });
});

describe("uncertain names ask ONE short question and never guess", () => {
  it("a name shared by several doctors asks which one, with buttons for each (max 4)", async () => {
    const bot = loadChatbot({ now: FRI_20_NOV });
    const r = await bot.askFull("Dr Saleem");
    assert.equal(r.t.split("\n")[0], "Which doctor do you mean?");
    assert.ok(r.o && r.o.length >= 2 && r.o.length <= 4);
    assert.ok(r.o!.some((o) => o[0].includes("Rabia Saleem")));
    assert.ok(!/Specialty|OPD schedule/.test(r.t), "no doctor information is given before the question is answered");
  });
  it("choosing a button gives that doctor's answer only", async () => {
    const bot = loadChatbot({ now: FRI_20_NOV });
    const r = await bot.askFull("Dr Saleem");
    const rabia = r.o!.find((o) => o[0].includes("Rabia Saleem"))!;
    const t = await bot.choose(rabia[1]);
    assert.ok(t.startsWith("**Dr. Rabia Saleem** — Gynaecologist"));
    for (const o of r.o!.filter((x) => x !== rabia)) assert.ok(!t.includes(o[0].split(" – ")[0]), o[0]);
  });
  it("a wrong surname does not pick a different doctor just because the first name matches", async () => {
    const r = await loadChatbot({ now: FRI_20_NOV }).askFull("Dr Shahmeen Khan");
    assert.equal(r.t.split("\n")[0], "Which doctor do you mean?");
    assert.ok(!r.t.includes("OPD schedule"));
  });
  it("a name that does not exist is reported as not found with the hospital's contact (no guess)", async () => {
    const t = await loadChatbot({ now: FRI_20_NOV }).ask("Dr. Zzzzzz kab milte hain?");
    assert.ok(t.includes("021-111-111-249"));
    assert.ok(!/Which doctor/i.test(t));
  });
  it("'Is Dr available tomorrow?' uses the doctor just discussed, or asks which doctor if none", async () => {
    const bot = loadChatbot({ now: FRI_20_NOV });
    const none = await bot.askFull("Is Dr available tomorrow?");
    assert.ok(/Which doctor are you asking about/.test(none.t));
    await bot.ask("Dr Shahmeen Siddiqui");
    const t = await bot.ask("Is Dr available tomorrow?");
    assert.ok(t.startsWith("**Dr. Shahmeen Siddiqui**") && /tomorrow \(Saturday, 21 November\)/i.test(t) || /Tomorrow, Saturday, 21 November/.test(t), t);
  });
});

describe("live doctor leave (Pakistan time)", () => {
  const ask = (now: { y: number; m: number; d: number; min?: number }, q: string, leaves = LEAVE) => loadChatbot({ now, leaves }).ask(q);

  it("6. on leave now: dates, expected return, specialty and normal schedule", async () => {
    const t = await ask(SAT_28_NOV, "Is Dr Shahmeen Siddiqui available?");
    assert.ok(t.startsWith("**Dr. Shahmeen Siddiqui** — Chest Specialist"));
    assert.ok(t.includes("Dr. Shahmeen Siddiqui is currently on leave from 26 November to 18 December."));
    assert.ok(t.includes("OPD is expected to resume after 18 December; the first scheduled OPD day after that is Saturday, 19 December."));
    assert.ok(t.includes("Normal OPD schedule (resumes after leave):") && t.includes("08:00 PM – 09:00 PM"));
  });
  it("6b. on leave, in Roman Urdu and Urdu", async () => {
    const ru = await ask(SAT_28_NOV, "Dr Shahmeen Siddiqui ka OPD time kya hai?");
    assert.ok(/abhi 26 November se 18 December tak chhutti par hain/.test(ru) && /18 December ke baad dobara shuru/.test(ru));
    const ur = await ask(SAT_28_NOV, "ڈاکٹر شاہمین آج کل ہسپتال میں موجود ہیں؟");
    assert.ok(ur.includes("26 نومبر سے 18 دسمبر تک چھٹی پر ہیں") && ur.includes("18 دسمبر کے بعد"));
  });
  it("7. a leave that has ended is not shown; the normal schedule is", async () => {
    const t = await ask({ y: 2026, m: 12, d: 19, min: 600 }, "Dr Shahmeen Siddiqui");
    assert.ok(!/on leave from|Upcoming leave|resume/.test(t));
    assert.ok(t.includes("is not on leave at present") && t.includes("Tue, Thu, Sat"));
  });
  it("8. an upcoming leave is announced as upcoming (not active) and OPD continues until then", async () => {
    const t = await ask(FRI_20_NOV, "Dr Shahmeen Siddiqui");
    assert.ok(t.includes("is not on leave at present"));
    assert.ok(t.includes("Upcoming leave: Dr. Shahmeen Siddiqui will be on leave from 26 November to 18 December. Until then OPD follows the normal schedule."));
    assert.ok(!t.includes("currently on leave"));
  });
  it("a leave further away than 30 days is not announced", async () => {
    const t = await ask({ y: 2026, m: 10, d: 20, min: 600 }, "Dr Shahmeen Siddiqui");
    assert.ok(!/Upcoming leave|on leave from/.test(t));
  });
  it("first and last day are inclusive, and the date is the Karachi date, not the visitor's", async () => {
    const at = (instant: string) => loadChatbot({ instant, leaves: LEAVE }).ask("Dr Shahmeen Siddiqui");
    assert.ok(!/currently on leave/.test(await at("2026-11-25T18:59:00Z")), "23:59 on 25 Nov in Karachi: not yet");
    assert.ok(/currently on leave/.test(await at("2026-11-25T19:00:00Z")), "00:00 on 26 Nov in Karachi: first day");
    assert.ok(/currently on leave/.test(await at("2026-12-18T18:59:00Z")), "23:59 on 18 Dec in Karachi: last day");
    assert.ok(!/currently on leave/.test(await at("2026-12-18T19:00:00Z")), "00:00 on 19 Dec in Karachi: finished");
  });
  it("day questions: on leave tomorrow, available on a day outside the leave, and the weekday wording", async () => {
    const leaves: Record<string, [string, string][]> = { [SHAHMEEN]: [["2026-11-21", "2026-11-30"]] };
    const t = await ask(FRI_20_NOV, "Is Dr Shahmeen available tomorrow?", leaves);
    assert.ok(/is on leave tomorrow \(Saturday, 21 November\)\. Leave period: 21 November to 30 November\./.test(t), t);
    const after = await ask({ y: 2026, m: 12, d: 1, min: 600 }, "Dr Shahmeen Siddiqui Tuesday", leaves);
    assert.ok(/OPD – Tuesday, 1 December:/.test(after) && after.includes("08:00 PM – 09:00 PM"), after);
    const none = await ask(FRI_20_NOV, "Dr Shahmeen Siddiqui Monday", { [SHAHMEEN]: [] });
    assert.ok(/No OPD is scheduled on Monday, 23 November\. OPD days: Tue, Thu, Sat/.test(none), none);
  });
  it("contiguous leave records are treated as one continuous leave", async () => {
    const t = await ask({ y: 2026, m: 11, d: 21, min: 600 }, "Dr Rabia Saleem", { "rabia-saleem": [["2026-11-20", "2026-11-22"], ["2026-11-23", "2026-11-25"]] });
    assert.ok(t.includes("currently on leave from 20 November to 25 November") && t.includes("resume after 25 November"));
  });
  it("a doctor without leave gets the normal schedule", async () => {
    const t = await ask(SAT_28_NOV, "Dr Lal Kumar");
    assert.ok(t.includes("is not on leave at present") && t.includes("Mon–Fri") && t.includes("06:00 PM – 07:00 PM"));
  });
  it("when the live feed cannot be reached the schedule is still given, with an honest note (no invented status)", async () => {
    const t = await loadChatbot({ now: FRI_20_NOV, feedDown: true }).ask("Is Dr Shahmeen Siddiqui available?");
    assert.ok(t.includes("08:00 PM – 09:00 PM") && /Live leave status could not be checked right now/.test(t));
    assert.ok(!/on leave|not on leave/.test(t.replace("could not be checked", "")));
  });
  it("leave data is reused for 45 seconds (one request for many questions)", async () => {
    const bot = loadChatbot({ now: FRI_20_NOV, leaves: LEAVE });
    await bot.ask("Dr Lal Kumar");
    await bot.ask("Dr Shahmeen");
    await bot.ask("Chest specialists");
    assert.equal(bot.requests(), 1);
  });
  it("the reason for a leave is never part of anything the chatbot can show (the feed carries dates only)", () => {
    const bot = loadChatbot({ now: SAT_28_NOV, leaves: LEAVE });
    assert.ok(!JSON.stringify(Object.keys(bot.api.LV)).includes("reason"));
  });
});

describe("departments: every doctor of the department, and nobody else", () => {
  const specs = [...new Set(loadChatbot().api.RECS.map((r) => r.spec))];
  it("9. each department lists all of its doctors exactly once and no doctor of another department", async () => {
    const bot = loadChatbot({ now: FRI_20_NOV });
    for (const id of specs) {
      const t = await bot.choose(`sp:${id}`);
      const mine = bot.api.RECS.filter((r) => r.spec === id);
      for (const r of mine) assert.equal(t.split(bold(r.name)).length - 1, 1, `${id}: ${r.name} should appear exactly once`);
      for (const r of bot.api.RECS.filter((x) => x.spec !== id)) assert.ok(!t.includes(bold(r.name)), `${id}: ${r.name} belongs to ${r.spec}`);
      assert.ok(t.includes(`(${mine.length} doctors)`), `${id}: count`);
    }
  });
  it("natural department questions (English, Roman Urdu, Urdu)", async () => {
    const bot = loadChatbot({ now: FRI_20_NOV });
    const names = (id: string) => bot.api.RECS.filter((r) => r.spec === id).map((r) => r.name);
    const cardio = await bot.ask("Show all cardiologists");
    for (const n of names("cardio")) assert.ok(cardio.includes(bold(n)), n);
    const chest = await bot.ask("Chest specialists ki list dein");
    for (const n of names("chest")) assert.ok(chest.includes(bold(n)), n);
    assert.ok(chest.includes("(5 doctors)") && chest.includes(bold("Dr. Shahmeen Siddiqui")));
    const gynae = await bot.ask("Gynaecology department mein kaun kaun se doctors hain?");
    for (const n of names("gynae")) assert.ok(gynae.includes(bold(n)), n);
    for (const n of ["Dr. Zahida Somroo", "Dr. Rabia Saleem", "Dr. Usha Ashok", "Dr. Usha Kumari"]) assert.ok(gynae.includes(bold(n)), n);
    const ent = await bot.ask("ENT department ke tamam doctors aur unke timings bata dein");
    for (const n of names("ent")) assert.ok(ent.includes(bold(n)), n);
    const paeds = await bot.ask("Paediatric department ke doctors ki information dein");
    for (const n of names("paeds")) assert.ok(paeds.includes(bold(n)), n);
    assert.ok(!paeds.includes("Paediatric Surgeon"));
    const ur = await bot.ask("چیسٹ اسپیشلسٹ کون کون ہیں؟");
    for (const n of names("chest")) assert.ok(ur.includes(bold(n)), n);
    assert.ok(/[\u0600-\u06FF]/.test(ur));
  });
  it("doctors on leave are clearly identified inside the department list (and only those)", async () => {
    const leaves: Record<string, [string, string][]> = { [SHAHMEEN]: [["2026-11-26", "2026-12-18"]], "sher-muhammad": [["2026-11-20", "2026-11-22"]] };
    const t = await loadChatbot({ now: SAT_28_NOV, leaves }).ask("Chest specialists list");
    assert.ok(t.includes("**Dr. Shahmeen Siddiqui** [on leave until 18 December]"));
    assert.ok(!/Sher Muhammad\*\* \[/.test(t), "an expired leave is not flagged");
    assert.equal((t.match(/\[on leave until/g) ?? []).length, 1);
  });
  it("day lists mark doctors who are on leave that day", async () => {
    const t = await loadChatbot({ now: FRI_20_NOV, leaves: { "lal-kumar": [["2026-11-20", "2026-11-22"]] } }).ask("Which doctors are available today?");
    assert.ok(/Dr\. Lal Kumar — .*\[on leave until 22 November\]/.test(t));
  });
  it("a website-only doctor (not in the schedule file) is answered from the website, with the timing as published", async () => {
    const t = await loadChatbot({ now: FRI_20_NOV }).ask("Dr Usha Ashok");
    assert.ok(t.startsWith("**Dr. Usha Ashok** — Gynaecologist") && t.includes("Timings as published on the hospital website"));
  });
});

describe("greeting popup (logic)", () => {
  it("11. shows the exact message once per visit, and does not repeat when the page changes or reloads", () => {
    const first = loadChatbot();
    assert.equal(first.api.GREETING, "Assalam-o-Alaikum! Kya aap mujh se koi maloomat lena chahtay hain?");
    assert.equal(first.api.greeting.seen(), false);
    const timer = first.timers.find((t) => t.ms === 1500);
    assert.ok(timer, "the greeting waits 1.5 seconds after the page loads");
    timer!.fn();
    assert.equal(first.api.greeting.shown(), true);
    assert.equal(first.storage.get("bhyGreeted"), "1");
    // 12. the next page of the same visit
    const second = loadChatbot({ storage: first.storage });
    assert.equal(second.api.greeting.seen(), true);
    second.timers.find((t) => t.ms === 1500)!.fn();
    assert.equal(second.api.greeting.shown(), false);
    // a new visit (empty session storage) greets again
    const fresh = loadChatbot();
    fresh.timers.find((t) => t.ms === 1500)!.fn();
    assert.equal(fresh.api.greeting.shown(), true);
  });
  it("the greeting is shown once per page load even where storage is blocked", () => {
    const bot = loadChatbot();
    bot.timers.find((t) => t.ms === 1500)!.fn();
    bot.timers.find((t) => t.ms === 1500)!.fn();
    assert.equal(bot.api.greeting.shown(), true);
  });
});
