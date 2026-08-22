-- =============================================================
-- 짐프라이스 마이그레이션 002
-- 카카오 로그인 · 내 기록 · 제보 수정/삭제 · 검색 속도 개선
--
-- Supabase SQL Editor에 이 파일 전체를 붙여넣고 Run 하세요.
-- 이미 실행한 경우 다시 실행해도 안전합니다 (if not exists / or replace).
-- =============================================================

-- -------------------------------------------------------------
-- 1) 사용자 테이블 (카카오 로그인)
-- -------------------------------------------------------------
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  kakao_id text unique not null,
  nickname text not null default '익명',
  profile_image_url text,
  created_at timestamptz not null default now(),
  last_login_at timestamptz not null default now()
);
create index if not exists idx_users_kakao on users (kakao_id);

-- -------------------------------------------------------------
-- 2) 기존 테이블에 컬럼 추가
--    user_id: 로그인 사용자의 글이면 채워짐 (비로그인은 null)
--    updated_at / edit_count: 수정 기능용
--    receipt_image_url / verified: 영수증 인증 기능(다음 단계) 대비
-- -------------------------------------------------------------
alter table price_reports add column if not exists user_id uuid references users(id) on delete set null;
alter table price_reports add column if not exists updated_at timestamptz;
alter table price_reports add column if not exists edit_count integer not null default 0;
alter table price_reports add column if not exists receipt_image_url text;
alter table price_reports add column if not exists verified boolean not null default false;

alter table comments add column if not exists user_id uuid references users(id) on delete set null;
alter table comments add column if not exists updated_at timestamptz;
alter table comments add column if not exists edit_count integer not null default 0;

create index if not exists idx_prices_user on price_reports (user_id, created_at desc);
create index if not exists idx_comments_user on comments (user_id, created_at desc);

-- -------------------------------------------------------------
-- 3) 검색 속도 개선: places.price_count 비정규화 + 자동 동기화 트리거
--    기존에는 검색할 때마다 price_reports를 조인 집계해서 느렸음.
--    이제 places 한 줄만 읽으면 됨.
-- -------------------------------------------------------------
alter table places add column if not exists price_count integer not null default 0;

create or replace function sync_place_price_count() returns trigger
language plpgsql
as $$
declare
  target uuid;
begin
  target := coalesce(new.place_id, old.place_id);
  update places
     set price_count = (
       select count(*) from price_reports
        where place_id = target and status = 'active'
     )
   where id = target;
  return null;
end;
$$;

drop trigger if exists trg_sync_price_count on price_reports;
create trigger trg_sync_price_count
after insert or update or delete on price_reports
for each row execute function sync_place_price_count();

-- 기존 데이터 1회 백필
update places p
   set price_count = (
     select count(*) from price_reports r
      where r.place_id = p.id and r.status = 'active'
   );

-- -------------------------------------------------------------
-- 4) RLS
--    users 테이블은 서버(service role)를 통해서만 접근한다.
-- -------------------------------------------------------------
alter table users enable row level security;

-- -------------------------------------------------------------
-- 5) 확인 쿼리 (실행 후 결과가 보이면 정상)
-- -------------------------------------------------------------
select
  (select count(*) from users)         as users_rows,
  (select count(*) from places)        as places_rows,
  (select count(*) from price_reports) as price_rows;
