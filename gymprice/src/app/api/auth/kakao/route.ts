import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { kakaoAuthorizeUrl, kakaoRedirectUri } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATE_COOKIE = "gp_oauth_state";

/**
 * GET /api/auth/kakao?next=/place/123
 * 카카오 인증 화면으로 보낸다. 로그인 후 돌아올 경로는 state에 담는다.
 */
export async function GET(req: NextRequest) {
  const next = req.nextUrl.searchParams.get("next") || "/";
  // 오픈 리다이렉트 방지: 사이트 내부 경로만 허용
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";

  const nonce = randomBytes(16).toString("hex");
  const state = Buffer.from(JSON.stringify({ n: nonce, next: safeNext })).toString("base64url");

  try {
    const redirectUri = kakaoRedirectUri(req);
    const res = NextResponse.redirect(kakaoAuthorizeUrl(redirectUri, state));
    res.cookies.set(STATE_COOKIE, nonce, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600 // 10분
    });
    return res;
  } catch (e: any) {
    return NextResponse.redirect(
      new URL(`/login-error?reason=${encodeURIComponent(e?.message ?? "설정 오류")}`, req.nextUrl.origin)
    );
  }
}
