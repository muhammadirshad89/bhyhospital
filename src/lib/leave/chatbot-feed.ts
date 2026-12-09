import { addDays } from "./dates";
import type { Leave } from "./types";

/** Leaves that start later than this many days from today are not sent to the chatbot. */
export const CHATBOT_HORIZON_DAYS = 60;

export interface ChatbotLeaveFeed {
  v: 1;
  /** false when leave information could not be read (no database, or it is unreachable): the chatbot then says it cannot check. */
  available: boolean;
  generatedAt: string;
  /** "Today" in Karachi when the feed was made (the chatbot uses its own Karachi clock for the actual comparison). */
  today: string;
  /** doctor slug -> [[start, end], ...] (ISO dates, both inclusive). */
  leaves: Record<string, [string, string][]>;
}

/**
 * What the public chatbot may know about leave: doctor slug and dates only. Never the reason, who entered it, ids or timestamps.
 * Cancelled and already-finished leaves are not included, so they stop showing the moment an admin cancels them / they end.
 */
export function buildChatbotFeed(leaves: Leave[], today: string, now: Date): ChatbotLeaveFeed {
  const horizon = addDays(today, CHATBOT_HORIZON_DAYS);
  const out: Record<string, [string, string][]> = {};
  for (const l of leaves) {
    if (l.status !== "active" || l.endDate < today || l.startDate > horizon) continue;
    (out[l.doctorSlug] ??= []).push([l.startDate, l.endDate]);
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => a[0].localeCompare(b[0]));
  return { v: 1, available: true, generatedAt: now.toISOString(), today, leaves: out };
}

export const unavailableFeed = (today: string, now: Date): ChatbotLeaveFeed => ({ v: 1, available: false, generatedAt: now.toISOString(), today, leaves: {} });
