import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/health
 * 배포 후 무엇이 잘못됐는지 브라우저에서 바로 확인하기 위한 진단 엔드포인트.
 * 키 값 자체는 절대 노출하지 않고 "설정됨/안 됨"과 앞 4글자만 보여준다.
 */
function envStatus(name: string) {
  const v = process.env[name];
  return {
    set: Boolean(v),
    preview: v ? `${v.slice(0, 4)}…(${v.length}자)` : null
  };
}

async function tableCheck(table: string) {
  try {
    const { error } = await supabaseAdmin()
      .from(table)
      .select("id", { count: "exact", head: true })
      .limit(1);
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "알 수 없는 오류" };
  }
}

export async function GET() {
  const env = {
    NEXT_PUBLIC_KAKAO_JS_KEY: envStatus("NEXT_PUBLIC_KAKAO_JS_KEY"),
    KAKAO_REST_API_KEY: envStatus("KAKAO_REST_API_KEY"),
    NEXT_PUBLIC_SUPABASE_URL: envStatus("NEXT_PUBLIC_SUPABASE_URL"),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: envStatus("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    SUPABASE_SERVICE_ROLE_KEY: envStatus("SUPABASE_SERVICE_ROLE_KEY"),
    IP_HASH_SALT: envStatus("IP_HASH_SALT"),
    ADMIN_SECRET: envStatus("ADMIN_SECRET")
  };

  const tables = {
    places: await tableCheck("places"),
    price_reports: await tableCheck("price_reports"),
    comments: await tableCheck("comments"),
    banned_words: await tableCheck("banned_words"),
    users: await tableCheck("users")
  };

  // 카카오 로컬 API가 실제로 응답하는지 확인
  let kakaoLocal: { ok: boolean; status?: number; error?: string };
  try {
    const res = await fetch(
      "https://dapi.kakao.com/v2/local/search/keyword.json?query=%ED%97%AC%EC%8A%A4%EC%9E%A5&size=1",
      { headers: { Authorization: `KakaoAK ${process.env.KAKAO_REST_API_KEY ?? ""}` }, cache: "no-store" }
    );
    kakaoLocal = { ok: res.ok, status: res.status };
  } catch (e: any) {
    kakaoLocal = { ok: false, error: e?.message };
  }

  const problems: string[] = [];
  for (const [k, v] of Object.entries(env)) if (!v.set) problems.push(`환경변수 ${k} 없음`);
  for (const [k, v] of Object.entries(tables)) {
    if (!v.ok) problems.push(`테이블 ${k} 접근 실패: ${(v as any).error}`);
  }
  if (!kakaoLocal.ok) problems.push(`카카오 로컬 API 실패 (status ${kakaoLocal.status ?? "?"})`);

  return NextResponse.json({
    ok: problems.length === 0,
    problems,
    env,
    tables,
    kakaoLocal,
    checkedAt: new Date().toISOString()
  });
}
