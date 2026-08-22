import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { checkBannedWords, logFilterHit } from "@/lib/filter";
import { checkRateLimit, isDuplicateReport, LIMITS } from "@/lib/ratelimit";
import { ipHashFrom } from "@/lib/ip";
import { getSessionUser } from "@/lib/auth";
import { PRODUCT_TYPES, DURATIONS } from "@/lib/constants";

export const runtime = "nodejs";

const VALID_PRODUCTS = new Set(PRODUCT_TYPES.map((p) => p.value as string));
const VALID_DURATIONS = new Set(DURATIONS.map((d) => d.value as string));

/**
 * POST /api/places/[kakaoPlaceId]/prices
 * body: { nickname, productType, duration, price, isEventPrice, visitedAt?,
 *         place: { name, address, roadAddress, lat, lng, category },  // lazy 생성용
 *         website?: string }  // honeypot — 값이 있으면 봇
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { kakaoPlaceId: string } }
) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "잘못된 요청입니다" }, { status: 400 });
  }

  // 0) honeypot: 사람 눈에는 안 보이는 필드가 채워져 있으면 봇
  if (body.website) return NextResponse.json({ ok: true }); // 조용히 무시

  const ipHash = ipHashFrom(req);
  const session = getSessionUser(req);

  // 1) rate limit — 로그인 사용자는 계정 기준, 비로그인은 IP 기준
  const rl = await checkRateLimit({
    table: "price_reports",
    ipHash,
    userId: session?.uid,
    maxPerHour: session ? LIMITS.priceUser : LIMITS.priceAnon
  });
  if (rl.limited) {
    return NextResponse.json(
      {
        error: `1시간에 최대 ${
          session ? LIMITS.priceUser : LIMITS.priceAnon
        }건까지 등록할 수 있어요. 잠시 후 다시 시도해주세요.`
      },
      { status: 429 }
    );
  }

  // 2) 유효성 검사 — 로그인 상태면 카카오 닉네임을 기본값으로
  const nickname =
    String(body.nickname ?? session?.nick ?? "익명").trim().slice(0, 20) || "익명";
  const productType = String(body.productType ?? "");
  const duration = String(body.duration ?? "");
  const price = Number(body.price);
  const isEventPrice = Boolean(body.isEventPrice);
  const visitedAt = body.visitedAt ? String(body.visitedAt) : null;

  if (!VALID_PRODUCTS.has(productType) || !VALID_DURATIONS.has(duration)) {
    return NextResponse.json({ error: "상품 종류와 기간을 선택해주세요" }, { status: 400 });
  }
  if (!Number.isInteger(price) || price <= 0 || price >= 100000000) {
    return NextResponse.json({ error: "가격을 올바르게 입력해주세요" }, { status: 400 });
  }

  // 3) 금칙어 필터 (닉네임)
  const hit = await checkBannedWords(nickname);
  if (hit.blocked) {
    await logFilterHit(ipHash, nickname, hit.matched ?? "");
    return NextResponse.json(
      { error: "등록할 수 없는 단어가 포함되어 있습니다" },
      { status: 422 }
    );
  }

  const db = supabaseAdmin();

  // 4) places lazy 생성 (첫 제보 시점에 row 생성)
  const p = body.place ?? {};
  if (!p.name || p.lat == null || p.lng == null) {
    return NextResponse.json({ error: "업체 정보가 누락되었습니다" }, { status: 400 });
  }
  const { data: place, error: upsertErr } = await db
    .from("places")
    .upsert(
      {
        kakao_place_id: params.kakaoPlaceId,
        name: String(p.name).slice(0, 100),
        address: p.address ? String(p.address).slice(0, 200) : null,
        road_address: p.roadAddress ? String(p.roadAddress).slice(0, 200) : null,
        lat: Number(p.lat),
        lng: Number(p.lng),
        category: ["gym", "pilates", "crossfit", "etc"].includes(p.category) ? p.category : "etc"
      },
      { onConflict: "kakao_place_id" }
    )
    .select("id")
    .single();

  if (upsertErr || !place) {
    console.error("[prices POST] places upsert 실패", upsertErr);
    return NextResponse.json({ error: "업체 정보 저장에 실패했습니다" }, { status: 500 });
  }

  // 5) 24시간 내 동일 조합 중복 제보 차단
  const dup = await isDuplicateReport({
    ipHash,
    userId: session?.uid,
    placeId: place.id,
    productType,
    duration
  });
  if (dup) {
    return NextResponse.json(
      { error: "같은 상품의 가격을 이미 등록하셨습니다. 기존 제보를 수정해주세요." },
      { status: 409 }
    );
  }

  // 6) insert
  const { data: inserted, error: insertErr } = await db
    .from("price_reports")
    .insert({
      place_id: place.id,
      user_id: session?.uid ?? null,
      anon_nickname: nickname,
      product_type: productType,
      duration,
      price,
      is_event_price: isEventPrice,
      visited_at: visitedAt,
      ip_hash: ipHash
    })
    .select(
      "id, anon_nickname, product_type, duration, price, is_event_price, visited_at, created_at, updated_at, edit_count, user_id"
    )
    .single();

  if (insertErr) {
    console.error("[prices POST] insert 실패", insertErr);
    return NextResponse.json(
      { error: `등록에 실패했습니다: ${insertErr.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, report: inserted }, { status: 201 });
}
