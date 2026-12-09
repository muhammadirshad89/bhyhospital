import { NextResponse } from "next/server";
import { safeErrorText } from "@/lib/db/config";
import { getLeaveStore } from "@/lib/db/stores";
import { todayInKarachi } from "@/lib/leave/dates";
import { buildChatbotFeed, unavailableFeed } from "@/lib/leave/chatbot-feed";

/**
 * Read-only, public: the doctors who are on leave now or soon (doctor slug and dates only) so the website chatbot can tell
 * visitors the live status. Reasons and admin details are never included.
 *
 * Cached for 30 seconds (the Karachi date logic runs in the chatbot itself, so an expired leave also stops showing between
 * refreshes). When an administrator adds, edits or cancels a leave, the admin action revalidates this route, so the next
 * visitor sees the change immediately instead of after the 30 seconds.
 */
export const revalidate = 30;

const HEADERS = { "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=60", "X-Robots-Tag": "noindex" };

export async function GET() {
  const now = new Date();
  const today = todayInKarachi(now);
  const store = getLeaveStore();
  if (!store) return NextResponse.json(unavailableFeed(today, now), { headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  try {
    return NextResponse.json(buildChatbotFeed(await store.listCurrentAndUpcoming(today), today, now), { headers: HEADERS });
  } catch (e) {
    console.error("[chatbot] leave feed unavailable:", safeErrorText(e));
    // A failure is never cached, so the next request tries again.
    return NextResponse.json(unavailableFeed(today, now), { status: 503, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
}
