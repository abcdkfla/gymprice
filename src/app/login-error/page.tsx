import Link from "next/link";

export const dynamic = "force-dynamic";

/**
 * 카카오 로그인이 실패했을 때 원인을 사람이 읽을 수 있게 보여주는 페이지.
 * 대부분은 카카오 개발자 콘솔 설정 문제라서, 체크리스트를 함께 안내한다.
 */
export default function LoginErrorPage({
  searchParams
}: {
  searchParams: { reason?: string };
}) {
  const reason = searchParams.reason ?? "알 수 없는 오류";

  return (
    <main className="mx-auto max-w-2xl px-4 pb-24 pt-16">
      <h1 className="text-2xl font-extrabold">로그인하지 못했어요</h1>

      <p className="mt-4 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">{reason}</p>

      <section className="mt-8 rounded-2xl border border-line p-6">
        <h2 className="text-xl font-semibold">카카오 개발자 콘솔에서 확인해주세요</h2>
        <ol className="mt-4 space-y-3 text-sm leading-relaxed">
          <li>
            <b>1. 카카오 로그인 활성화</b>
            <br />
            <span className="text-muted">[제품 설정] → [카카오 로그인] → 활성화 상태 ON</span>
          </li>
          <li>
            <b>2. Redirect URI 등록</b>
            <br />
            <span className="text-muted">
              [카카오 로그인] → [Redirect URI]에 아래 두 개를 등록
            </span>
            <code className="mt-2 block rounded-lg bg-mist px-3 py-2 text-xs">
              http://localhost:3000/api/auth/kakao/callback
              <br />
              https://gymprice.vercel.app/api/auth/kakao/callback
            </code>
          </li>
          <li>
            <b>3. 동의항목 설정</b>
            <br />
            <span className="text-muted">
              [카카오 로그인] → [동의항목] → 닉네임·프로필 사진을 &ldquo;필수 동의&rdquo; 또는
              &ldquo;선택 동의&rdquo;로 설정
            </span>
          </li>
        </ol>
      </section>

      <div className="mt-6 flex gap-3">
        <Link
          href="/"
          className="focusable flex h-12 flex-1 items-center justify-center rounded-xl bg-ink text-sm font-semibold text-paper"
        >
          지도로 돌아가기
        </Link>
        <a
          href="/api/auth/kakao?next=/me"
          className="focusable flex h-12 flex-1 items-center justify-center rounded-xl bg-[#FEE500] text-sm font-bold text-[#191500]"
        >
          다시 시도
        </a>
      </div>
    </main>
  );
}
