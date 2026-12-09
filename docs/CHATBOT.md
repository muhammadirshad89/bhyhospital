# BHY Hospital chatbot

## What is installed
- `public/bhy-chatbot.js`: the hospital's own chatbot. A small round BHY logo button at the **bottom right** opens a compact popup (about 380 x 560 px, nearly full width on phones, never a full page). It lives in its own Shadow DOM, so it does not affect the website's design and the website does not affect it. English, Roman Urdu and Urdu, quick-reply buttons and the original styling and animations are unchanged.
- `src/components/BhyChatbot.tsx`: loads the script once with `next/script` (`lazyOnload`, so it never delays a page) from the root layout, so it appears on every public page and survives client-side navigation. The script refuses to create a second widget. It is not loaded on `/admin` pages (and is hidden if it was already created before the visitor moved to `/admin`).
- `src/app/api/doctor-leaves/route.ts` (and `src/lib/leave/chatbot-feed.ts`): the live doctor-leave feed the chatbot reads (below).
- The test page that came with the chatbot is **not** part of the website (`design-assets/chatbot-original/`).

## Greeting popup
About 1.5 seconds after the site opens, a small speech bubble appears above the round button with the message **"Assalam-o-Alaikum! Kya aap mujh se koi maloomat lena chahtay hain?"** (a short pop-in animation, switched off for visitors who prefer reduced motion). The chat window is **not** opened automatically. Visitors can dismiss it with the X, click it to open the chat, or ignore it (it hides itself after 15 seconds). It is shown **once per visit** (it remembers this in the browser's session storage), so it does not come back when the visitor changes page or reloads, and it appears again on their next visit. It fits phones as small as 320 px wide and never appears on admin pages.

## Doctor recognition
Every doctor is one record that joins the approved Excel schedule with the website directory. The chatbot recognises a doctor by **sound and edit distance**, not by exact spelling, in Latin and Urdu script: "Dr Shahmeen Siddiqui", "Dr Shaheen Siddiqui", "Dr Shahmeen Sidiqui", "Shahmeen", "Dr Shahmeen" and "ڈاکٹر شاہمین صدیقی" all find the same doctor. Rules:
- A confident match is answered directly, with the doctor's correct (website) name. The chatbot never comments on spelling.
- If two doctors could be meant (for example "Dr Saleem"), it asks **one short question** and shows a button for each candidate.
- A wrong surname never picks a different doctor just because the first name matches; the visitor is asked which doctor they mean. A one-letter initial ("Dr. M. Raza") only breaks ties.
- Answers about one doctor contain only that doctor. "Is Dr available tomorrow?" uses the doctor discussed just before, or asks which doctor.
- Schedule-file and website records are joined automatically when the names are variants of each other and the department matches (for example Shameen/Shahmeen, M. Raza/Muhammad Raza, Kiran/Kiran Bajaj). If the surnames genuinely differ (Dr. Usha Kumari / Dr. Usha Ashok) they stay separate and the chatbot asks.

## Live doctor leave
The chatbot reads the **same leave records** the Admin Panel manages, through a small read-only endpoint, `GET /api/doctor-leaves`:
- The endpoint returns only doctor slug and dates (never the reason, who entered it or any admin detail), for leaves that are active, not cancelled, not finished and starting within 60 days. It reads the database on the server with the pooled connection; no database detail reaches the browser.
- It is cached for 30 seconds, and every time an administrator **adds, edits or cancels** a leave the cache is refreshed at once, so the next visitor sees the change. The chatbot also keeps its copy for at most 45 seconds.
- Dates are compared in **Pakistan time**, inside the chatbot, so a leave ends on the last day (inclusive) even if a cached copy is a little old.
- On leave now: the leave dates, the expected return, the first scheduled OPD day after the leave, the specialty and the normal schedule. Upcoming leave (within 30 days): announced as upcoming, OPD continues until then. Expired or cancelled: not mentioned, the normal schedule is shown. Day questions ("tomorrow", "Tuesday") say whether the doctor is on leave that day.
- If the feed cannot be reached, the chatbot still gives the schedule and says honestly that live leave status could not be checked and to confirm on UAN. It never guesses.
- Leave information exists only for doctors in the website directory. Doctors who appear only in the Excel schedule have no leave status.

## Department lists
"Show all cardiologists", "Chest specialists ki list dein", "Gynaecology department mein kaun kaun se doctors hain?" and the chips list **every** doctor of the department (schedule-file and website-only doctors, each once), with name, days, timings and qualifications, a doctor count, and a clear tag on doctors who are on leave. Doctors of other departments never appear. Today/tomorrow/weekday lists tag doctors who are on leave that day.

## Where the chatbot gets its information
1. **Live leave** (above).
2. **Approved Excel schedule** (`DOCS`, between `/*DOCS_START*/` and `/*DOCS_END*/`): 105 doctors, 135 OPD sessions, 27 specialties: days, timings, fees, "today"/"tomorrow", warnings. This stays the **primary source** for timings. Where the website clearly shows different days or timings for a doctor, the chatbot keeps the schedule-file timing and adds "[website shows different days/timing - please confirm]". (When the website simply publishes no days, that is not treated as a conflict.)
3. **Website information** (`WEB`, `POSTER`, `WEBX`, `DW`): names, qualifications, profile links, the Sunday poster, services. Doctors that exist only on the website are answered from the website, with timings "as published".
4. **Built-in answers**: contact details, address, WhatsApp, Maps, Facebook, Instagram, appointments (information only), emergencies, "cannot be confirmed here" topics.

The only network request the chatbot makes is the read-only leave feed on the same site (nothing else, no external service, no AI service, no cost). It stores one flag in the browser's session storage (the greeting) and nothing else.

## Updating the Excel schedule (monthly)
`tools/chatbot/update_schedule.py` rebuilds only the `DOCS` array and the month label from the hospital's Excel file; the smart layer, the greeting and the website tables are untouched:
```
pip install openpyxl
python3 tools/chatbot/update_schedule.py schedule.xlsx public/bhy-chatbot.js 2026-12
```
Copy the updated file into the project, commit and deploy.

## Keeping the website information current
Run `npm run chatbot:check` (it also runs inside `npm test`). It compares the chatbot's website directory (`WEB`) with `src/data/doctors.ts` and lists every doctor added, removed or changed. Update the `WEB` array for those doctors. The check never changes a file.

## Tests
- `npm test`: the chatbot's matching, leave logic, departments and greeting logic run in a sandbox (`tests/chatbot-smart.test.ts`), plus the feed and endpoint (`tests/leave-feed.test.ts`).
- Optional real-browser checks (greeting, live leave, original design, three screen sizes): `python tools/chatbot/browser-check/run.py` (needs Playwright; see the README in that folder).

## Known limitations
- Leave status is as fresh as the cache (30 s at most after an admin change is on the next request; up to 45 s inside one chat session).
- The chatbot is rule-based. It understands the doctors, departments, days and topics it was built for, and answers anything else with the hospital's contact details.
- Urdu-script names are matched by their consonant sounds; very short Urdu names (two letters) are matched only when written after "ڈاکٹر".
- In right-to-left (Urdu) answers, phone numbers containing hyphens can display with the digit groups in a different visual order (from the chatbot's own text layout).
- It gives information only: it cannot book, confirm or cancel appointments (the website has no booking system).
