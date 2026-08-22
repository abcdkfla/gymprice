import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { supabaseAdmin } from "./supabaseAdmin";

export const SESSION_COOKIE = "gp_session";
const SESSION_DAYS = 30;

export interface SessionUser {
  uid: string; // users.id (uuid)
  nick: string;
  img: string | null;
  exp: number; // unix seconds
}

function secret(): string {
  // AUTH_SECRET이 없으면 기존 IP_HASH_SALT를 재사용해 추가 설정 없이도 동작하게 한다.
  return process.env.AUTH_SECRET || process.env.IP_HASH_SALT || "gymprice-dev-secret";
}

function b64url(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

/** 세션 토큰 생성 — payload.signature 형식 */
export function createSessionToken(user: Omit<SessionUser, "exp">): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 24 * 60 * 60;
  const payload = b64url(JSON.stringify({ ...user, exp }));
  return `${payload}.${sign(payload)}`;
}

/** 세션 토큰 검증 — 위조·만료 시 null */
export function verifySessionToken(token: string | undefined): SessionUser | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;

  const payload = token.slice(0, dot);
  const given = token.slice(dot + 1);
  const expected = sign(payload);

  // 길이가 다르면 timingSafeEqual이 예외를 던지므로 먼저 비교
  if (given.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SessionUser;
    if (!data.uid || typeof data.exp !== "number") return null;
    if (data.exp * 1000 < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

/** 서버 컴포넌트/라우트에서 현재 로그인 사용자 읽기 */
export function getSessionUser(req?: NextRequest): SessionUser | null {
  const token = req
    ? req.cookies.get(SESSION_COOKIE)?.value
    : cookies().get(SESSION_COOKIE)?.value;
  return verifySessionToken(token);
}

export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_DAYS * 24 * 60 * 60
};

// -------------------------------------------------------------
// 카카오 OAuth
// -------------------------------------------------------------

/** 배포/로컬 어디서든 현재 origin 기준으로 redirect_uri를 만든다. */
export function kakaoRedirectUri(req: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  const origin = configured || req.nextUrl.origin;
  return `${origin}/api/auth/kakao/callback`;
}

export function kakaoAuthorizeUrl(redirectUri: string, state: string): string {
  const clientId = process.env.KAKAO_REST_API_KEY;
  if (!clientId) throw new Error("KAKAO_REST_API_KEY가 설정되지 않았습니다");
  const url = new URL("https://kauth.kakao.com/oauth/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  return url.toString();
}

export interface KakaoProfile {
  kakaoId: string;
  nickname: string;
  profileImageUrl: string | null;
}

/** 인가코드 → 액세스토큰 → 사용자 프로필 */
export async function fetchKakaoProfile(
  code: string,
  redirectUri: string
): Promise<KakaoProfile> {
  const clientId = process.env.KAKAO_REST_API_KEY;
  if (!clientId) throw new Error("KAKAO_REST_API_KEY가 설정되지 않았습니다");

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code
  });
  // 카카오 콘솔에서 Client Secret을 '사용함'으로 켠 경우에만 필요
  if (process.env.KAKAO_CLIENT_SECRET) {
    body.set("client_secret", process.env.KAKAO_CLIENT_SECRET);
  }

  const tokenRes = await fetch("https://kauth.kakao.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
    body,
    cache: "no-store"
  });
  const tokenJson = await tokenRes.json();
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || tokenJson.error || "토큰 발급 실패");
  }

  const meRes = await fetch("https://kapi.kakao.com/v2/user/me", {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    cache: "no-store"
  });
  const me = await meRes.json();
  if (!meRes.ok || !me.id) {
    throw new Error(me.msg || "사용자 정보 조회 실패");
  }

  const profile = me.kakao_account?.profile ?? me.properties ?? {};
  return {
    kakaoId: String(me.id),
    nickname: String(profile.nickname || profile.nickName || "카카오사용자").slice(0, 20),
    profileImageUrl: profile.profile_image_url || profile.profile_image || null
  };
}

/** 카카오 프로필로 users 테이블 upsert 후 세션용 사용자 반환 */
export async function upsertUser(p: KakaoProfile): Promise<Omit<SessionUser, "exp">> {
  const db = supabaseAdmin();
  const { data, error } = await db
    .from("users")
    .upsert(
      {
        kakao_id: p.kakaoId,
        nickname: p.nickname,
        profile_image_url: p.profileImageUrl,
        last_login_at: new Date().toISOString()
      },
      { onConflict: "kakao_id" }
    )
    .select("id, nickname, profile_image_url")
    .single();

  if (error || !data) {
    throw new Error(error?.message || "사용자 저장 실패");
  }
  return { uid: data.id, nick: data.nickname, img: data.profile_image_url };
}
