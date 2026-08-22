import { supabaseAdmin } from "./supabaseAdmin";

/** 비로그인 글은 작성 후 이 시간 안에서만 수정·삭제할 수 있다. */
export const ANON_EDIT_WINDOW_HOURS = 24;

/** 로그인 글도 무한정 고치지 못하도록 수정 횟수 상한을 둔다. */
export const MAX_EDIT_COUNT = 5;

export type OwnableTable = "price_reports" | "comments";

export interface OwnershipCheck {
  allowed: boolean;
  /** 거절 사유 (사용자에게 그대로 보여줄 수 있는 문구) */
  reason?: string;
  status?: number;
  row?: any;
}

/**
 * 해당 글을 지금 요청자가 수정/삭제할 수 있는지 판단한다.
 *
 * - 로그인 사용자: user_id가 일치해야 한다.
 * - 비로그인: ip_hash가 일치하고, 작성한 지 24시간 이내여야 한다.
 *   (IP는 바뀔 수 있으므로 영구 권한으로 쓰지 않는다.)
 */
export async function checkOwnership(opts: {
  table: OwnableTable;
  id: string;
  userId?: string | null;
  ipHash: string;
}): Promise<OwnershipCheck> {
  const { data: row, error } = await supabaseAdmin()
    .from(opts.table)
    .select("id, user_id, ip_hash, status, created_at, edit_count, place_id")
    .eq("id", opts.id)
    .maybeSingle();

  if (error) return { allowed: false, reason: "조회에 실패했습니다", status: 500 };
  if (!row) return { allowed: false, reason: "이미 삭제되었거나 없는 글입니다", status: 404 };
  if (row.status === "deleted") {
    return { allowed: false, reason: "이미 삭제된 글입니다", status: 410 };
  }

  if (opts.userId) {
    if (row.user_id !== opts.userId) {
      return { allowed: false, reason: "본인이 작성한 글만 수정할 수 있습니다", status: 403, row };
    }
  } else {
    if (row.user_id) {
      return {
        allowed: false,
        reason: "로그인하고 작성한 글입니다. 로그인 후 수정해주세요",
        status: 403,
        row
      };
    }
    if (row.ip_hash !== opts.ipHash) {
      return { allowed: false, reason: "본인이 작성한 글만 수정할 수 있습니다", status: 403, row };
    }
    const ageMs = Date.now() - new Date(row.created_at).getTime();
    if (ageMs > ANON_EDIT_WINDOW_HOURS * 60 * 60 * 1000) {
      return {
        allowed: false,
        reason: `비로그인 글은 작성 후 ${ANON_EDIT_WINDOW_HOURS}시간까지만 수정할 수 있습니다`,
        status: 403,
        row
      };
    }
  }

  if ((row.edit_count ?? 0) >= MAX_EDIT_COUNT) {
    return {
      allowed: false,
      reason: `수정은 최대 ${MAX_EDIT_COUNT}번까지 가능합니다`,
      status: 429,
      row
    };
  }

  return { allowed: true, row };
}

/** 실제로 지우지 않고 status만 바꾼다 (관리자 확인·복구 가능하도록) */
export async function softDelete(table: OwnableTable, id: string) {
  return supabaseAdmin()
    .from(table)
    .update({ status: "deleted", updated_at: new Date().toISOString() })
    .eq("id", id);
}
