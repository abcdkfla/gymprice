"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import AuthButton from "@/components/AuthButton";
import {
  RADIUS_OPTIONS,
  labelOf,
  CATEGORIES,
  placeHref,
  type KakaoPlace
} from "@/lib/constants";

declare global {
  interface Window {
    kakao: any;
  }
}

const SEOUL_CITY_HALL = { lat: 37.5663, lng: 126.9779 };

/**
 * 같은 좌표·반경 검색을 다시 하지 않도록 브라우저 메모리에 캐시한다.
 * 좌표는 소수점 3자리(약 110m)로 반올림해서 키를 만든다.
 */
const CACHE_TTL_MS = 120_000;
const searchCache = new Map<string, { at: number; places: KakaoPlace[] }>();
const cacheKey = (lat: number, lng: number, r: number, q?: string) =>
  `${lat.toFixed(3)}|${lng.toFixed(3)}|${r}|${q ?? ""}`;

function markerImage(hasPrice: boolean) {
  // 초록(가격 있음) / 회색(정보 없음) SVG 마커
  const color = hasPrice ? "#0BA360" : "#9AA0A6";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="40" viewBox="0 0 30 40">
    <path d="M15 0C6.7 0 0 6.7 0 15c0 10.5 15 25 15 25s15-14.5 15-25C30 6.7 23.3 0 15 0z" fill="${color}"/>
    <circle cx="15" cy="14" r="6.5" fill="#fff"/>
    <text x="15" y="18" font-size="9" font-weight="bold" text-anchor="middle" fill="${color}">₩</text>
  </svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

export default function MapView() {
  const mapRef = useRef<any>(null);
  const mapElRef = useRef<HTMLDivElement>(null);
  const markersRef = useRef<any[]>([]);
  const myMarkerRef = useRef<any>(null);
  const radiusRef = useRef(1000);

  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [places, setPlaces] = useState<KakaoPlace[]>([]);
  const [selected, setSelected] = useState<KakaoPlace | null>(null);
  const [radius, setRadius] = useState<number>(1000);
  const [query, setQuery] = useState("");
  const [showResearch, setShowResearch] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 최신 radius를 콜백에서 참조하기 위한 ref 동기화
  useEffect(() => {
    radiusRef.current = radius;
  }, [radius]);

  // 카카오맵 SDK 로드
  useEffect(() => {
    const key = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;
    if (!key) {
      setError("카카오맵 키(NEXT_PUBLIC_KAKAO_JS_KEY)가 설정되지 않았습니다.");
      return;
    }
    if (window.kakao?.maps) {
      setReady(true);
      return;
    }
    const script = document.createElement("script");
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${key}&autoload=false`;
    script.async = true;
    script.onload = () => window.kakao.maps.load(() => setReady(true));
    script.onerror = () =>
      setError("카카오맵을 불러오지 못했습니다. 키와 도메인 설정을 확인하세요.");
    document.head.appendChild(script);
  }, []);

  const clearMarkers = () => {
    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = [];
  };

  const renderMarkers = useCallback((items: KakaoPlace[]) => {
    const map = mapRef.current;
    if (!map) return;
    clearMarkers();
    items.forEach((p) => {
      const img = new window.kakao.maps.MarkerImage(
        markerImage(p.hasPrice),
        new window.kakao.maps.Size(30, 40),
        { offset: new window.kakao.maps.Point(15, 40) }
      );
      const marker = new window.kakao.maps.Marker({
        map,
        position: new window.kakao.maps.LatLng(p.lat, p.lng),
        image: img,
        title: p.name
      });
      window.kakao.maps.event.addListener(marker, "click", () => setSelected(p));
      markersRef.current.push(marker);
    });
  }, []);

  /** 내 위치를 파란 점으로 표시 */
  const showMyLocation = useCallback((lat: number, lng: number) => {
    const map = mapRef.current;
    if (!map) return;
    const pos = new window.kakao.maps.LatLng(lat, lng);
    if (myMarkerRef.current) {
      myMarkerRef.current.setPosition(pos);
      return;
    }
    const dot = `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22">
      <circle cx="11" cy="11" r="10" fill="#2563EB" fill-opacity="0.22"/>
      <circle cx="11" cy="11" r="5.5" fill="#2563EB" stroke="#fff" stroke-width="2.5"/>
    </svg>`;
    myMarkerRef.current = new window.kakao.maps.Marker({
      map,
      position: pos,
      zIndex: 1,
      image: new window.kakao.maps.MarkerImage(
        "data:image/svg+xml;charset=utf-8," + encodeURIComponent(dot),
        new window.kakao.maps.Size(22, 22),
        { offset: new window.kakao.maps.Point(11, 11) }
      )
    });
  }, []);

  const search = useCallback(
    async (lat: number, lng: number, r: number, q?: string) => {
      setError(null);
      setShowResearch(false);

      // 캐시 히트면 네트워크 없이 즉시 렌더
      const key = cacheKey(lat, lng, r, q);
      const cached = searchCache.get(key);
      if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
        setPlaces(cached.places);
        renderMarkers(cached.places);
        return;
      }

      setLoading(true);
      try {
        const sp = new URLSearchParams({ lat: String(lat), lng: String(lng), radius: String(r) });
        if (q) sp.set("query", q);
        const res = await fetch(`/api/places/search?${sp}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "검색 실패");

        searchCache.set(key, { at: Date.now(), places: data.places });
        setPlaces(data.places);
        renderMarkers(data.places);

        if (q && data.places.length > 0 && mapRef.current) {
          mapRef.current.setCenter(
            new window.kakao.maps.LatLng(data.places[0].lat, data.places[0].lng)
          );
        }
      } catch (e: any) {
        setError(e.message ?? "검색 중 오류가 발생했습니다");
      } finally {
        setLoading(false);
      }
    },
    [renderMarkers]
  );

  /**
   * 현재 위치로 이동 + 주변 재검색.
   * 네이버·카카오 지도의 "내 위치" 화살표 버튼과 같은 동작.
   */
  const goToMyLocation = useCallback(
    (opts?: { silent?: boolean }) => {
      if (!navigator.geolocation) {
        setNotice("이 브라우저에서는 위치 기능을 쓸 수 없어요.");
        return;
      }
      setLocating(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords;
          setLocating(false);
          setNotice(null);
          const map = mapRef.current;
          if (map) {
            map.setCenter(new window.kakao.maps.LatLng(latitude, longitude));
            showMyLocation(latitude, longitude);
          }
          setQuery("");
          search(latitude, longitude, radiusRef.current);
        },
        (err) => {
          setLocating(false);
          const msg =
            err.code === err.PERMISSION_DENIED
              ? "위치 권한이 꺼져 있어요. 주소창 왼쪽 자물쇠 → 위치 → 허용으로 바꿔주세요."
              : "위치를 가져오지 못했어요. 검색으로 동네를 찾아보세요.";
          setNotice(msg);
          if (!opts?.silent) return;
          search(SEOUL_CITY_HALL.lat, SEOUL_CITY_HALL.lng, radiusRef.current);
        },
        // 30초 이내 캐시된 위치를 재사용해 체감 속도를 높인다
        { timeout: 8000, maximumAge: 30_000, enableHighAccuracy: false }
      );
    },
    [search, showMyLocation]
  );

  // 지도 초기화 + 첫 진입 시 현재 위치
  useEffect(() => {
    if (!ready || !mapElRef.current || mapRef.current) return;
    const map = new window.kakao.maps.Map(mapElRef.current, {
      center: new window.kakao.maps.LatLng(SEOUL_CITY_HALL.lat, SEOUL_CITY_HALL.lng),
      level: 4
    });
    mapRef.current = map;

    window.kakao.maps.event.addListener(map, "dragend", () => setShowResearch(true));
    window.kakao.maps.event.addListener(map, "zoom_changed", () => setShowResearch(true));

    goToMyLocation({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const searchHere = () => {
    const c = mapRef.current?.getCenter();
    if (c) search(c.getLat(), c.getLng(), radius, query || undefined);
  };

  const onSubmitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const c = mapRef.current?.getCenter();
    if (c) search(c.getLat(), c.getLng(), radius, query.trim() || undefined);
  };

  return (
    <div className="relative h-dvh w-full overflow-hidden">
      {/* 상단 검색바 */}
      <div className="absolute left-0 right-0 top-0 z-20 p-3">
        <div className="mx-auto flex max-w-xl items-start gap-2">
          <form onSubmit={onSubmitSearch} className="flex flex-1 gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="지역명 또는 업체명 검색 (예: 강남 필라테스)"
              className="focusable h-10 flex-1 rounded-xl border border-line bg-paper px-4 text-sm shadow-md placeholder:text-muted"
            />
            <button
              type="submit"
              className="focusable h-10 rounded-xl bg-ink px-4 text-sm font-semibold text-paper shadow-md"
            >
              검색
            </button>
          </form>
          <AuthButton />
        </div>

        <div className="mx-auto mt-2 flex max-w-xl items-center gap-1.5">
          {RADIUS_OPTIONS.map((r) => (
            <button
              key={r}
              onClick={() => {
                setRadius(r);
                radiusRef.current = r;
                const c = mapRef.current?.getCenter();
                if (c) search(c.getLat(), c.getLng(), r, query || undefined);
              }}
              className={`focusable rounded-full border px-3 py-1 text-xs font-medium shadow-sm ${
                radius === r ? "border-ink bg-ink text-paper" : "border-line bg-paper text-ink"
              }`}
            >
              {r < 1000 ? `${r}m` : `${r / 1000}km`}
            </button>
          ))}
          <span className="ml-auto rounded-full bg-paper/90 px-2.5 py-1 text-xs text-muted shadow-sm">
            <b className="text-priced">●</b> 가격 있음 <b className="text-muted">●</b> 정보 없음
          </span>
        </div>
      </div>

      {/* 재검색 버튼 */}
      {showResearch && !loading && (
        <button
          onClick={searchHere}
          className="focusable absolute left-1/2 top-28 z-20 -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper shadow-lg"
        >
          ↻ 이 지역에서 재검색
        </button>
      )}

      {/* 지도 */}
      <div ref={mapElRef} className="h-full w-full bg-mist" />

      {/* 내 위치 버튼 — 지도 앱의 화살표 버튼 */}
      <button
        onClick={() => goToMyLocation()}
        disabled={locating}
        aria-label="내 위치로 이동"
        title="내 위치로 이동"
        className="focusable absolute bottom-[calc(42%+16px)] right-4 z-30 flex h-12 w-12 items-center justify-center rounded-full border border-line bg-paper shadow-lg active:scale-95 disabled:opacity-60"
      >
        {locating ? (
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-line border-t-ink" />
        ) : (
          <LocateArrow />
        )}
      </button>

      {/* 상태 메시지 */}
      {loading && (
        <div className="absolute left-1/2 top-1/2 z-20 -translate-x-1/2 rounded-full bg-ink/85 px-4 py-2 text-sm text-paper">
          주변 검색 중…
        </div>
      )}
      {error && (
        <div className="absolute left-1/2 top-28 z-20 w-[90%] max-w-md -translate-x-1/2 rounded-xl bg-danger px-4 py-2 text-center text-sm text-paper shadow-lg">
          {error}
        </div>
      )}
      {notice && !error && (
        <button
          onClick={() => setNotice(null)}
          className="absolute bottom-[46%] left-1/2 z-10 w-[86%] max-w-sm -translate-x-1/2 rounded-xl bg-ink/85 px-3 py-2 text-xs leading-relaxed text-paper"
        >
          {notice}
        </button>
      )}

      {/* 하단 시트: 결과 리스트 */}
      <div className="absolute bottom-0 left-0 right-0 z-20 max-h-[42%] overflow-y-auto rounded-t-2xl bg-paper shadow-sheet">
        <div className="sticky top-0 bg-paper px-4 pb-1 pt-3">
          <div className="mx-auto h-1 w-10 rounded-full bg-line" />
          <p className="mt-2 text-sm font-semibold">
            주변 결과 {places.length}곳
            <span className="ml-2 font-normal text-muted">
              가격 제보 {places.filter((p) => p.hasPrice).length}곳
            </span>
          </p>
        </div>
        <ul className="divide-y divide-line px-4 pb-6">
          {places.map((p) => (
            <li key={p.kakaoPlaceId}>
              <Link
                href={placeHref(p)}
                className="focusable flex items-center gap-3 py-3"
                onClick={() => setSelected(p)}
              >
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                    p.hasPrice ? "bg-priced" : "bg-line"
                  }`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{p.name}</span>
                  <span className="block truncate text-xs text-muted">
                    {labelOf(CATEGORIES, p.category)}
                    {p.distance != null && ` · ${p.distance}m`} · {p.roadAddress || p.address}
                  </span>
                </span>
                {p.hasPrice ? (
                  <span className="price-sticker">제보 {p.priceCount}건</span>
                ) : (
                  <span className="shrink-0 text-xs text-muted">첫 제보하기 →</span>
                )}
              </Link>
            </li>
          ))}
          {!loading && places.length === 0 && (
            <li className="py-8 text-center text-sm text-muted">
              결과가 없어요. 반경을 넓히거나 다른 키워드로 검색해보세요.
            </li>
          )}
        </ul>
      </div>

      {/* 선택 업체 미니 카드 */}
      {selected && (
        <div className="absolute bottom-[44%] left-1/2 z-30 w-[92%] max-w-md -translate-x-1/2 rounded-2xl border border-line bg-paper p-4 shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-base font-bold">{selected.name}</p>
              <p className="truncate text-xs text-muted">
                {selected.roadAddress || selected.address}
              </p>
            </div>
            <button
              onClick={() => setSelected(null)}
              aria-label="닫기"
              className="focusable -mr-1 -mt-1 rounded-full p-1 text-muted"
            >
              ✕
            </button>
          </div>
          <div className="mt-3 flex items-center justify-between">
            {selected.hasPrice ? (
              <span className="price-sticker">가격 제보 {selected.priceCount}건</span>
            ) : (
              <span className="text-xs text-muted">아직 가격 정보가 없어요</span>
            )}
            <Link
              href={placeHref(selected)}
              className="focusable rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-paper"
            >
              {selected.hasPrice ? "가격 보기" : "첫 제보 남기기"}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function LocateArrow() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 2v3M12 19v3M22 12h-3M5 12H2"
        stroke="#17181C"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12" r="7" fill="none" stroke="#17181C" strokeWidth="2" />
      <circle cx="12" cy="12" r="2.8" fill="#2563EB" />
    </svg>
  );
}
