"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Avatar, loginHref } from "@/components/AuthButton";
import {
  PRODUCT_TYPES,
  DURATIONS,
  labelOf,
  formatPrice,
  shortDate,
  placeHref,
  type SessionUser
} from "@/lib/constants";

interface PlaceRef {
  kakao_place_id: string;
  name: string;
  road_address: string | null;
  address: string | null;
  lat: number;
  lng: number;
  category: string;
}

interface MyPrice {
  id: string;
  product_type: string;
  duration: string;
  price: number;
  is_event_price: boolean;
  visited_at: string | null;
  created_at: string;
  updated_at: string | null;
  places: PlaceRef | null;
}

interface MyComment {
  id: string;
  content: string;
  created_at: string;
  updated_at: string | null;
  places: PlaceRef | null;
}

function hrefOf(p: PlaceRef | null) {
  if (!p) return "/";
  return placeHref({
    kakaoPlaceId: p.kakao_place_id,
    name: p.name,
    address: p.address ?? "",
    roadAddress: p.road_address ?? "",
    lat: p.lat,
    lng: p.lng,
    category: p.category
  });
}

export default function MyActivity() {
  const [loading, setLoading] = useState(true);
  const [loggedIn, setLoggedIn] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [prices, setPrices] = useState<MyPrice[]>([]);
  const [comments, setComments] = useState<MyComment[]>([]);
  const [tab, setTab] = useState<"price" | "comment">("price");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/me/activity", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "기록을 불러오지 못했습니다");
      setLoggedIn(Boolean(data.loggedIn));
      setUser(data.user ?? null);
      setPrices(data.prices ?? []);
      setComments(data.comments ?? []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (kind: "prices" | "comments", id: string) => {
    if (!window.confirm("정말 삭제할까요? 되돌릴 수 없습니다.")) return;
    const res = await fetch(`/api/${kind}/${id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert(data.error ?? "삭제에 실패했습니다");
      return;
    }
    load();
  };

  if (loading) {
    return <p className="py-16 text-center text-sm text-muted">불러오는 중…</p>;
  }

  return (
    <div>
      {/* 프로필 카드 */}
      <header className="rounded-2xl border border-line p-6">
        {loggedIn && user ? (
          <div className="flex items-center gap-4">
            <Avatar src={user.profileImageUrl} name={user.nickname} size={64} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xl font-bold">{user.nickname}</p>
              <p className="mt-1 text-sm text-muted">
                가격 제보 {prices.length}건 · 코멘트 {comments.length}개
              </p>
            </div>
            <a
              href="/api/auth/logout"
              className="focusable h-10 shrink-0 rounded-lg border border-line px-4 text-sm font-semibold leading-10"
            >
              로그아웃
            </a>
          </div>
        ) : (
          <div>
            <p className="text-xl font-bold">로그인하지 않았어요</p>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              지금은 이 기기에서 남긴 기록만 보여요. 카카오로 로그인하면 어느 기기에서든 내
              기록을 모아 보고 언제든 수정할 수 있어요.
            </p>
            <a
              href={loginHref("/me")}
              className="focusable mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-[#FEE500] text-sm font-bold text-[#191500]"
            >
              카카오로 로그인
            </a>
          </div>
        )}
      </header>

      {error && (
        <p className="mt-4 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>
      )}

      {/* 탭 */}
      <div className="mt-6 grid grid-cols-2 rounded-xl border border-line p-1 text-sm font-semibold">
        {(
          [
            ["price", `가격 제보 ${prices.length}`],
            ["comment", `코멘트 ${comments.length}`]
          ] as const
        ).map(([t, label]) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`focusable rounded-lg py-2 ${tab === t ? "bg-ink text-paper" : "text-muted"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 가격 제보 목록 */}
      {tab === "price" && (
        <section className="mt-4 space-y-3">
          {prices.map((p) => (
            <article key={p.id} className="rounded-xl border border-line p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link
                    href={hrefOf(p.places)}
                    className="focusable block truncate text-sm font-bold underline-offset-2 hover:underline"
                  >
                    {p.places?.name ?? "업체 정보 없음"}
                  </Link>
                  <p className="mt-1 text-sm">
                    {labelOf(PRODUCT_TYPES, p.product_type)} · {labelOf(DURATIONS, p.duration)}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {shortDate(p.created_at)}
                    {p.is_event_price && " · 이벤트가"}
                    {p.updated_at && " · 수정됨"}
                  </p>
                </div>
                <span className="price-sticker shrink-0">{formatPrice(p.price)}</span>
              </div>
              <div className="mt-3 flex justify-end gap-3">
                <Link href={hrefOf(p.places)} className="focusable text-xs font-medium underline">
                  수정하러 가기
                </Link>
                <button
                  onClick={() => remove("prices", p.id)}
                  className="focusable text-xs font-medium text-danger underline"
                >
                  삭제
                </button>
              </div>
            </article>
          ))}
          {prices.length === 0 && <EmptyState kind="가격 제보" />}
        </section>
      )}

      {/* 코멘트 목록 */}
      {tab === "comment" && (
        <section className="mt-4 space-y-3">
          {comments.map((c) => (
            <article key={c.id} className="rounded-xl border border-line p-4">
              <Link
                href={hrefOf(c.places)}
                className="focusable block truncate text-sm font-bold underline-offset-2 hover:underline"
              >
                {c.places?.name ?? "업체 정보 없음"}
              </Link>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{c.content}</p>
              <p className="mt-2 text-xs text-muted">
                {shortDate(c.created_at)}
                {c.updated_at && " · 수정됨"}
              </p>
              <div className="mt-3 flex justify-end gap-3">
                <Link href={hrefOf(c.places)} className="focusable text-xs font-medium underline">
                  수정하러 가기
                </Link>
                <button
                  onClick={() => remove("comments", c.id)}
                  className="focusable text-xs font-medium text-danger underline"
                >
                  삭제
                </button>
              </div>
            </article>
          ))}
          {comments.length === 0 && <EmptyState kind="코멘트" />}
        </section>
      )}
    </div>
  );
}

function EmptyState({ kind }: { kind: string }) {
  return (
    <div className="rounded-xl bg-mist px-6 py-12 text-center">
      <p className="text-sm text-muted">아직 남긴 {kind}가 없어요.</p>
      <Link
        href="/"
        className="focusable mt-4 inline-flex h-10 items-center rounded-lg bg-ink px-4 text-sm font-semibold text-paper"
      >
        주변 헬스장 둘러보기
      </Link>
    </div>
  );
}
