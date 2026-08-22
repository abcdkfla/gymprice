"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import type { SessionUser } from "@/lib/constants";

/** 현재 로그인 사용자를 가져오는 훅 */
export function useAuth() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = await res.json();
      setUser(data.user ?? null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { user, loading, reload };
}

/** 카카오 로그인 시작 — 현재 경로로 되돌아온다 */
export function loginHref(next?: string) {
  const target =
    next ?? (typeof window !== "undefined" ? window.location.pathname + window.location.search : "/");
  return `/api/auth/kakao?next=${encodeURIComponent(target)}`;
}

/**
 * 우상단 로그인 버튼.
 * 로그인 전: "카카오 로그인" / 로그인 후: 프로필 사진 → 마이페이지 링크
 */
export default function AuthButton({ className = "" }: { className?: string }) {
  const { user, loading } = useAuth();

  if (loading) {
    return <div className={`h-10 w-10 animate-pulse rounded-full bg-mist ${className}`} />;
  }

  if (!user) {
    return (
      <a
        href={loginHref()}
        className={`focusable flex h-10 items-center gap-1.5 rounded-xl bg-[#FEE500] px-4 text-sm font-bold text-[#191500] shadow-md ${className}`}
      >
        <KakaoMark />
        로그인
      </a>
    );
  }

  return (
    <Link
      href="/me"
      aria-label="내 기록 보기"
      className={`focusable flex h-10 items-center gap-2 rounded-xl border border-line bg-paper pl-1 pr-3 shadow-md ${className}`}
    >
      <Avatar src={user.profileImageUrl} name={user.nickname} size={32} />
      <span className="max-w-[80px] truncate text-sm font-semibold">{user.nickname}</span>
    </Link>
  );
}

/** 프로필 사진 — 없으면 닉네임 첫 글자로 대체 */
export function Avatar({
  src,
  name,
  size = 40
}: {
  src: string | null | undefined;
  name: string;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size };

  if (!src || failed) {
    return (
      <span
        style={style}
        className="flex shrink-0 items-center justify-center rounded-full bg-ink text-paper"
      >
        <span style={{ fontSize: Math.round(size * 0.42) }} className="font-bold">
          {name?.[0] ?? "익"}
        </span>
      </span>
    );
  }
  return (
    // 카카오 CDN 이미지라 next/image 도메인 설정 없이 쓰려고 <img>를 사용한다
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      style={style}
      onError={() => setFailed(true)}
      className="shrink-0 rounded-full object-cover"
    />
  );
}

function KakaoMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 3C6.9 3 2.8 6.3 2.8 10.3c0 2.6 1.7 4.8 4.3 6.1l-1.1 4c-.1.4.3.7.6.5l4.7-3.1c.2 0 .5.1.7.1 5.1 0 9.2-3.3 9.2-7.6S17.1 3 12 3z"
      />
    </svg>
  );
}
