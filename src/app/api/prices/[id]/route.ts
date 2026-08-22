import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getSessionUser } from "@/lib/auth";
import { ipHashFrom } from "@/lib/ip";
import { checkOwnership, softDelete } from "@/lib/ownership";
import { PRODUCT_TYPES, DURATIONS } from "@/lib/constants";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_PRODUCTS = new Set(PRODUCT_TYPES.map((p) => p.value as string));
const VALID_DURATIONS = new Set(DURATIONS.map((d) => d.value as string));

/**
 * PATCH /api/prices/[id]
 * body: { productType?, duration?, price?, isEventPrice?, visitedAt? }
 * 본인이 작성한 가격 제보만 수정할 수 있다.
 */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "잘못된 요청입니다" }, { status: 400 });
  }

  const session = getSessionUser(req);
  const ipHash = ipHashFrom(req);

  const own = await checkOwnership({
    table: "price_reports",
    id: params.id,
    userId: session?.uid,
    ipHash
  });
  if (!own.allowed) {
    return NextResponse.json({ error: own.reason }, { status: own.status ?? 403 });
  }

  const patch: Record<string, any> = {};

  if (body.productType !== undefined) {
    if (!VALID_PRODUCTS.has(String(body.productType))) {
      return NextResponse.json({ error: "상품 종류를 선택해주세요" }, { status: 400 });
    }
    patch.product_type = String(body.productType);
  }
  if (body.duration !== undefined) {
    if (!VALID_DURATIONS.has(String(body.duration))) {
      return NextResponse.json({ error: "기간을 선택해주세요" }, { status: 400 });
    }
    patch.duration = String(body.duration);
  }
  if (body.price !== undefined) {
    const price = Number(body.price);
    if (!Number.isInteger(price) || price <= 0 || price >= 100000000) {
      return NextResponse.json({ error: "가격을 올바르게 입력해주세요" }, { status: 400 });
    }
    patch.price = price;
  }
  if (body.isEventPrice !== undefined) patch.is_event_price = Boolean(body.isEventPrice);
  if (body.visitedAt !== undefined) patch.visited_at = body.visitedAt ? String(body.visitedAt) : null;

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "수정할 내용이 없습니다" }, { status: 400 });
  }

  patch.updated_at = new Date().toISOString();
  patch.edit_count = (own.row?.edit_count ?? 0) + 1;

  const { data, error } = await supabaseAdmin()
    .from("price_reports")
    .update(patch)
    .eq("id", params.id)
    .select(
      "id, anon_nickname, product_type, duration, price, is_event_price, visited_at, created_at, updated_at, edit_count, user_id"
    )
    .single();

  if (error) {
    console.error("[prices PATCH]", error);
    return NextResponse.json({ error: "수정에 실패했습니다" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, report: data });
}

/** DELETE /api/prices/[id] — 본인 글 삭제 (soft delete) */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = getSessionUser(req);
  const ipHash = ipHashFrom(req);

  const own = await checkOwnership({
    table: "price_reports",
    id: params.id,
    userId: session?.uid,
    ipHash
  });
  // 삭제는 수정 횟수 상한과 무관하게 허용한다
  if (!own.allowed && own.status !== 429) {
    return NextResponse.json({ error: own.reason }, { status: own.status ?? 403 });
  }

  const { error } = await softDelete("price_reports", params.id);
  if (error) {
    return NextResponse.json({ error: "삭제에 실패했습니다" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
