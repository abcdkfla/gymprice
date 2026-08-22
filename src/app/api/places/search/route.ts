import { NextRequest, NextResponse } from "next/server";
import { kakaoKeywordSearch, mapCategory, type KakaoDocument } from "@/lib/kakao";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import type { KakaoPlace } from "@/lib/constants";

export const runtime = "nodejs";

const DEFAULT_QUERIES = ["헬스장", "필라테스"];

/**
 * 우리 DB에서 가격 제보 건수를 가져온다.
 *
 * 속도 개선: 예전에는 price_reports를 조인 집계(`price_reports(count)`)해서
 * 검색할 때마다 느려졌다. 이제 places.price_count(트리거로 자동 동기화)만 읽는다.
 * DB가 느리거나 실패해도 검색 자체는 막지 않는다 — 가격 뱃지만 안 보일 뿐.
 */
async function fetchPriceCounts(ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  try {
    const { data, error } = await supabaseAdmin()
      .from("places")
      .select("kakao_place_id, price_count")
      .in("kakao_place_id", ids);
    if (error) {
      console.error("[search] price_count 조회 실패:", error.message);
      return new Map();
    }
    return new Map(
      (data ?? []).map((row: any) => [row.kakao_place_id as string, (row.price_count as number) ?? 0])
    );
  } catch (e: any) {
    console.error("[search] price_count 예외:", e?.message);
    return new Map();
  }
}

/**
 * GET /api/places/search?lat=..&lng=..&radius=1000[&query=업체명]
 * 카카오 로컬 검색 결과에 우리 DB의 가격정보 보유 여부(hasPrice)를 병합해 반환.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const lat = sp.get("lat") ? Number(sp.get("lat")) : undefined;
  const lng = sp.get("lng") ? Number(sp.get("lng")) : undefined;
  const radius = sp.get("radius") ? Number(sp.get("radius")) : 1000;
  const query = sp.get("query")?.trim();

  if (query == null && (lat == null || lng == null)) {
    return NextResponse.json({ error: "lat/lng 또는 query가 필요합니다" }, { status: 400 });
  }

  try {
    // 검색어가 있으면 해당 키워드만, 없으면 기본 카테고리(헬스장/필라테스) 검색
    const queries = query ? [query] : DEFAULT_QUERIES;
    const results = await Promise.all(
      queries.map((q) =>
        kakaoKeywordSearch({ query: q, lat, lng, radius: query ? undefined : radius })
      )
    );

    // place id 기준 dedupe
    const byId = new Map<string, KakaoDocument>();
    for (const docs of results) for (const d of docs) byId.set(d.id, d);
    const docs = Array.from(byId.values());

    const priceCounts = await fetchPriceCounts(docs.map((d) => d.id));

    const places: KakaoPlace[] = docs
      .map((d) => {
        const count = priceCounts.get(d.id) ?? 0;
        return {
          kakaoPlaceId: d.id,
          name: d.place_name,
          address: d.address_name,
          roadAddress: d.road_address_name,
          lat: Number(d.y),
          lng: Number(d.x),
          category: mapCategory(d.category_name),
          phone: d.phone || undefined,
          distance: d.distance ? Number(d.distance) : undefined,
          hasPrice: count > 0,
          priceCount: count
        };
      })
      .sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));

    return NextResponse.json(
      { places },
      {
        headers: {
          // 같은 좌표·반경 요청은 CDN에서 60초 캐시, 그 후 5분간은 백그라운드 갱신
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300"
        }
      }
    );
  } catch (e) {
    console.error("[search]", e);
    return NextResponse.json({ error: "검색 중 오류가 발생했습니다" }, { status: 500 });
  }
}
