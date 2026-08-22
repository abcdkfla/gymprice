import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/auth/me — 현재 로그인 사용자 (비로그인이면 user: null) */
export async function GET(req: NextRequest) {
  const s = getSessionUser(req);
  if (!s) return NextResponse.json({ user: null });
  return NextResponse.json({
    user: { id: s.uid, nickname: s.nick, profileImageUrl: s.img }
  });
}
