import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getSessionUser } from "@/lib/auth";
import { ipHashFrom } from "@/lib/ip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/me/activity
 * 내가 남긴 가격 제보 + 코멘트를 업체 정보와 함께 돌려준다.
 *
 * 로그인 상태면 user_id 기준, 비로그인이면 ip_hash 기준으로 찾는다.
 * (비로그인은 같은 기기·같은 회선일 때만 보이므로 안내 문구를 함께 내려준다.)
 */
export async function GET(req: NextRequest) {
  const session = getSessionUser(req);
  const ipHash = ipHashFrom(req);
  const db = supabaseAdmin();

  const placeCols = "places ( kakao_place_id, name, road_address, address, lat, lng, category )";

  try {
    const pricesQ = db
      .from("price_reports")
      .select(
        `id, product_type, duration, price, is_event_price, visited_at, created_at, updated_at, edit_count, status, ${placeCols}`
      )
      .neq("status", "deleted")
      .order("created_at", { ascending: false })
      .limit(100);

    const commentsQ = db
      .from("comments")
      .select(`id, content, created_at, updated_at, edit_count, status, ${placeCols}`)
      .neq("status", "deleted")
      .order("created_at", { ascending: false })
      .limit(100);

    const scoped = session
      ? [pricesQ.eq("user_id", session.uid), commentsQ.eq("user_id", session.uid)]
      : [pricesQ.eq("ip_hash", ipHash).is("user_id", null), commentsQ.eq("ip_hash", ipHash).is("user_id", null)];

    const [{ data: prices, error: pErr }, { data: comments, error: cErr }] = await Promise.all(scoped);

    if (pErr || cErr) {
      console.error("[me/activity]", pErr ?? cErr);
      return NextResponse.json({ error: "기록을 불러오지 못했습니다" }, { status: 500 });
    }

    return NextResponse.json({
      loggedIn: Boolean(session),
      user: session ? { id: session.uid, nickname: session.nick, profileImageUrl: session.img } : null,
      prices: prices ?? [],
      comments: comments ?? []
    });
  } catch (e: any) {
    console.error("[me/activity]", e);
    return NextResponse.json({ error: "기록을 불러오지 못했습니다" }, { status: 500 });
  }
}
