import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getSessionUser } from "@/lib/auth";
import { ipHashFrom } from "@/lib/ip";
import { checkOwnership, softDelete } from "@/lib/ownership";
import { checkBannedWords, logFilterHit } from "@/lib/filter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PATCH /api/comments/[id]
 * body: { content }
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
    table: "comments",
    id: params.id,
    userId: session?.uid,
    ipHash
  });
  if (!own.allowed) {
    return NextResponse.json({ error: own.reason }, { status: own.status ?? 403 });
  }

  const content = String(body.content ?? "").trim();
  if (!content || content.length > 500) {
    return NextResponse.json({ error: "내용은 1~500자로 입력해주세요" }, { status: 400 });
  }

  const hit = await checkBannedWords(content);
  if (hit.blocked) {
    await logFilterHit(ipHash, content, hit.matched ?? "");
    return NextResponse.json(
      { error: "등록할 수 없는 단어가 포함되어 있습니다" },
      { status: 422 }
    );
  }

  const { data, error } = await supabaseAdmin()
    .from("comments")
    .update({
      content,
      updated_at: new Date().toISOString(),
      edit_count: (own.row?.edit_count ?? 0) + 1
    })
    .eq("id", params.id)
    .select("id, anon_nickname, content, created_at, updated_at, edit_count, user_id")
    .single();

  if (error) {
    console.error("[comments PATCH]", error);
    return NextResponse.json({ error: "수정에 실패했습니다" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, comment: data });
}

/** DELETE /api/comments/[id] */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = getSessionUser(req);
  const ipHash = ipHashFrom(req);

  const own = await checkOwnership({
    table: "comments",
    id: params.id,
    userId: session?.uid,
    ipHash
  });
  if (!own.allowed && own.status !== 429) {
    return NextResponse.json({ error: own.reason }, { status: own.status ?? 403 });
  }

  const { error } = await softDelete("comments", params.id);
  if (error) return NextResponse.json({ error: "삭제에 실패했습니다" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
