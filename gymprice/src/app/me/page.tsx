import type { Metadata } from "next";
import Link from "next/link";
import MyActivity from "@/components/MyActivity";

export const metadata: Metadata = {
  title: "내 기록",
  description: "내가 남긴 가격 제보와 코멘트를 한눈에 확인하고 수정하세요."
};

export const dynamic = "force-dynamic";

export default function MePage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pb-24 pt-4">
      <nav className="mb-3">
        <Link href="/" className="focusable text-sm text-muted">
          ← 지도로 돌아가기
        </Link>
      </nav>
      <h1 className="mb-4 text-2xl font-extrabold">내 기록</h1>
      <MyActivity />
    </main>
  );
}
