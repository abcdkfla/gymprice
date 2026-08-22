import { NextRequest, NextResponse } from "next/server";
import {
  fetchKakaoProfile,
  upsertUser,
  createSessionToken,
  kakaoRedirectUri,
  SESSION_COOKIE,
  SESSION_COOKIE_OPTIONS
} from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATE_COOKIE = "gp_oauth_state";

function fail(req: NextRequest, reason: string) {
  const url = new URL("/login-error", req.nextUrl.origin);
  url.searchParams.set("reason", reason);
  return NextResponse.redirect(url);
}

/** GET /api/auth/kakao/callback?code=...&state=... */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;

  // 사용자가 카카오 화면에서 취소한 경우
  const oauthError = sp.get("error");
  if (oauthError) {
    return fail(req, sp.get("error_description") || oauthError);
  }

  const code = sp.get("code");
  if (!code) return fail(req, "인가 코드가 없습니다");

  // CSRF 검증
  let next = "/";
  const rawState = sp.get("state");
  const cookieNonce = req.cookies.get(STATE_COOKIE)?.value;
  if (rawState && cookieNonce) {
    try {
      const parsed = JSON.parse(Buffer.from(rawState, "base64url").toString("utf8"));
      if (parsed.n !== cookieNonce) return fail(req, "로그인 요청이 만료되었습니다. 다시 시도해주세요");
      if (typeof parsed.next === "string" && parsed.next.startsWith("/")) next = parsed.next;
    } catch {
      return fail(req, "잘못된 로그인 요청입니다");
    }
  }

  try {
    const profile = await fetchKakaoProfile(code, kakaoRedirectUri(req));
    const user = await upsertUser(profile);
    const token = createSessionToken(user);

    const res = NextResponse.redirect(new URL(next, req.nextUrl.origin));
    res.cookies.set(SESSION_COOKIE, token, SESSION_COOKIE_OPTIONS);
    res.cookies.delete(STATE_COOKIE);
    return res;
  } catch (e: any) {
    console.error("[kakao-callback]", e);
    return fail(req, e?.message ?? "로그인에 실패했습니다");
  }
}
