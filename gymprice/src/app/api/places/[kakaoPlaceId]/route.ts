import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getSessionUser } from "@/lib/auth";
import { ipHashFrom } from "@/lib/ip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/places/[kakaoPlaceId] → 업체 + 가격 제보 + 코멘트
 *
 * 각 항목에 mine(내가 쓴 글인지) 플래그를 붙여서 프론트에서 수정/삭제 버튼을
 * 보여줄 수 있게 한다. ip_hash 원문은 절대 클라이언트로 내보내지 않는다.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { kakaoPlaceId: string } }
) {
  const db = supabaseAdmin();
  const session = getSessionUser(req);
  const ipHash = ipHashFrom(req);

  const { data: place } = await db
    .from("places")
    .select("id, kakao_place_id, name, address, road_address, lat, lng, category, price_count")
    .eq("kakao_place_id", params.kakaoPlaceId)
    .maybeSingle();

  if (!place) {
    // 아직 아무 제보가 없는 업체 — 빈 상태로 응답 (프론트는 카카오 데이터로 표시)
    return NextResponse.json({ place: null, prices: [], comments: [] });
  }

  const [{ data: prices }, { data: comments }] = await Promise.all([
    db
      .from("price_reports")
      .select(
        "id, anon_nickname, product_type, duration, price, is_event_price, visited_at, created_at, updated_at, edit_count, user_id, ip_hash"
      )
      .eq("place_id", place.id)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(200),
    db
      .from("comments")
      .select("id, anon_nickname, content, created_at, updated_at, edit_count, user_id, ip_hash")
      .eq("place_id", place.id)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(100)
  ]);

  /** 내가 쓴 글인지 판정하고 ip_hash는 응답에서 제거 */
  const withMine = <T extends { user_id: string | null; ip_hash: string | null }>(rows: T[]) =>
    rows.map(({ ip_hash, ...rest }) => ({
      ...rest,
      mine: session
        ? rest.user_id === session.uid
        : rest.user_id === null && ip_hash === ipHash
    }));

  return NextResponse.json({
    place,
    prices: withMine((prices ?? []) as any[]),
    comments: withMine((comments ?? []) as any[]),
    viewer: session ? { id: session.uid, nickname: session.nick, profileImageUrl: session.img } : null
  });
}
