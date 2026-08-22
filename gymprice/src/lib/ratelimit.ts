import { supabaseAdmin } from "./supabaseAdmin";

/**
 * 시간당 등록 허용 건수.
 * 여기 숫자만 바꾸면 전체에 반영됩니다.
 */
export const LIMITS = {
  /** 가격 제보 — 비로그인 */
  priceAnon: 20,
  /** 가격 제보 — 로그인 사용자 (신뢰도가 높으므로 여유롭게) */
  priceUser: 40,
  /** 코멘트 — 비로그인 */
  commentAnon: 30,
  /** 코멘트 — 로그인 사용자 */
  commentUser: 60
} as const;

export interface RateLimitResult {
  limited: boolean;
  /** 현재 1시간 내 등록 건수 (조회 실패 시 null) */
  count: number | null;
  /** DB 조회 자체가 실패한 경우의 원인 — 로그용 */
  errorMessage?: string;
}

/**
 * 최근 1시간 등록 건수를 세어 한도 초과 여부를 판단한다.
 *
 * 중요: DB 조회가 실패하면 **차단하지 않는다(fail-open)**.
 * 예전 구현은 조회 실패 시 무조건 차단(fail-closed)이라, DB 연결이 한 번만
 * 삐끗해도 아무도 글을 못 쓰는 상태가 되었다. 스팸 방지 장치가 정상 사용자를
 * 전부 막는 것보다는, 실패 시 통과시키고 로그를 남기는 편이 안전하다.
 * (실제 저장 단계에서 중복 차단·금칙어 필터가 다시 걸러준다.)
 */
export async function checkRateLimit(opts: {
  table: "price_reports" | "comments";
  ipHash: string;
  userId?: string | null;
  maxPerHour: number;
}): Promise<RateLimitResult> {
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();

  try {
    let q = supabaseAdmin()
      .from(opts.table)
      .select("id", { count: "exact", head: true })
      .gte("created_at", since);

    // 로그인 사용자는 계정 기준으로 센다.
    // (같은 와이파이·통신사 IP를 쓰는 사람들이 서로를 막아버리는 문제 방지)
    q = opts.userId ? q.eq("user_id", opts.userId) : q.eq("ip_hash", opts.ipHash);

    const { count, error } = await q;

    if (error) {
      console.error("[ratelimit] 조회 실패 — 통과시킴:", error.message);
      return { limited: false, count: null, errorMessage: error.message };
    }
    return { limited: (count ?? 0) >= opts.maxPerHour, count: count ?? 0 };
  } catch (e: any) {
    console.error("[ratelimit] 예외 — 통과시킴:", e?.message);
    return { limited: false, count: null, errorMessage: e?.message };
  }
}

/**
 * 동일 사용자(또는 IP) + 동일 업체 + 동일 상품 조합의 24시간 내 중복 제보 차단.
 * 조회 실패 시에는 통과시킨다.
 */
export async function isDuplicateReport(opts: {
  ipHash: string;
  userId?: string | null;
  placeId: string;
  productType: string;
  duration: string;
}): Promise<boolean> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  try {
    let q = supabaseAdmin()
      .from("price_reports")
      .select("id", { count: "exact", head: true })
      .eq("place_id", opts.placeId)
      .eq("product_type", opts.productType)
      .eq("duration", opts.duration)
      .gte("created_at", since);

    q = opts.userId ? q.eq("user_id", opts.userId) : q.eq("ip_hash", opts.ipHash);

    const { count, error } = await q;
    if (error) return false;
    return (count ?? 0) > 0;
  } catch {
    return false;
  }
}
