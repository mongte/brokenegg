-- 결제(견적 결제 링크) · 환불 · 납품 · 이벤트 로그 테이블.
-- 기획 단일 출처: brokenegg-doc/wiki/결제 - 개요 (견적 결제 링크).md (+ 환불·취소 / 거래 내역·정산 / 납품 연결)
--
-- 접근 모델 (keepalive 테이블과 동일):
--   RLS on + 정책 없음 + anon/authenticated 권한 회수 → 브라우저(Data API)에서는 읽기·쓰기 모두 불가.
--   서버(Route Handler·Server Action)만 service role 로 접근하고, 관리자 확인은 앱의 getAdminUser 가 한다.
--   고객 결제 페이지도 서버가 토큰으로 필요한 필드만 골라 읽는다.
--
-- 금액은 통화의 최소 단위 정수다 (KRW 1원, USD 1센트: $1.50 → 150).
-- 기록은 지우지 않는다: 하위 행이 있는 부모는 FK on delete restrict, 이벤트 로그는 수정·삭제를 트리거로 막는다.

-- ─────────────────────────────────────────────────────────────
-- 공용 트리거 함수
-- ─────────────────────────────────────────────────────────────

create or replace function public.payments_set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 발급된 결제 요청의 금액·통화·토큰은 바꿀 수 없다(고객이 본 금액과 결제 금액이 달라지는 것을 막는다).
-- 바꾸려면 취소 후 새로 발급한다.
create or replace function public.payment_requests_guard_immutable()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.amount is distinct from old.amount
     or new.currency is distinct from old.currency
     or new.token is distinct from old.token then
    raise exception 'payment_requests: amount, currency and token are immutable (cancel and reissue instead)'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- 감사 로그는 추가만 한다.
create or replace function public.payment_events_append_only()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception 'payment_events is append-only'
    using errcode = 'insufficient_privilege';
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 결제 요청 (= 의뢰 1건)
-- ─────────────────────────────────────────────────────────────

create table public.payment_requests (
  id              uuid primary key default gen_random_uuid(),
  token           text not null unique check (char_length(token) >= 32),
  client_company  text not null check (char_length(client_company) between 1 and 200),
  client_name     text check (client_name is null or char_length(client_name) <= 100),
  client_email    text check (client_email is null or client_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  title           text not null check (char_length(title) between 1 and 200),
  description     text,
  amount          bigint not null check (amount > 0),
  currency        text not null check (currency in ('KRW', 'USD')),
  locale          text not null default 'ko' check (locale in ('ko', 'en')),
  -- 만료(expired)는 저장하지 않고 expires_at 으로 조회 시점에 판단한다.
  status          text not null default 'pending'
                  check (status in ('pending', 'paid', 'partially_refunded', 'refunded', 'canceled')),
  expires_at      timestamptz not null,
  paid_at         timestamptz,
  canceled_at     timestamptz,
  cancel_reason   text,
  -- 납품 상태 중 「작업중」 표시용. 나머지(없음·납품완료·중지)는 deliveries 에서 계산한다.
  work_started_at timestamptz,
  memo            text,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint payment_requests_paid_at_chk
    check (status in ('pending', 'canceled') or paid_at is not null),
  constraint payment_requests_canceled_at_chk
    check (status <> 'canceled' or canceled_at is not null)
);

comment on table public.payment_requests is '견적 결제 링크 1건 = 의뢰 1건. 고객은 token 이 든 링크로 비회원 결제한다.';
comment on column public.payment_requests.amount is '통화 최소 단위 정수 (KRW 원, USD 센트). 발급 후 변경 불가.';
comment on column public.payment_requests.token is '결제 링크의 추측 불가 토큰. 발급 후 변경 불가.';

create index payment_requests_created_at_idx on public.payment_requests (created_at desc);
create index payment_requests_status_created_at_idx on public.payment_requests (status, created_at desc);
create index payment_requests_created_by_idx on public.payment_requests (created_by);

create trigger payment_requests_set_updated_at
  before update on public.payment_requests
  for each row execute function public.payments_set_updated_at();

create trigger payment_requests_guard_immutable
  before update on public.payment_requests
  for each row execute function public.payment_requests_guard_immutable();

-- ─────────────────────────────────────────────────────────────
-- 결제 (시도 여러 번 가능, 성공은 요청당 1건)
-- ─────────────────────────────────────────────────────────────

create table public.payments (
  id                 uuid primary key default gen_random_uuid(),
  request_id         uuid not null references public.payment_requests (id) on delete restrict,
  portone_payment_id text not null unique,
  status             text not null default 'ready'
                     check (status in ('ready', 'paid', 'failed', 'partial_cancelled', 'cancelled')),
  amount             bigint not null check (amount > 0),
  currency           text not null check (currency in ('KRW', 'USD')),
  cancelled_amount   bigint not null default 0,
  pg_provider        text,
  method             text,
  receipt_url        text,
  payer_name         text,
  payer_email        text,
  -- 결제 직전 고지에 동의한 약관 버전과 시각
  terms_version      text not null,
  agreed_at          timestamptz not null,
  paid_at            timestamptz,
  failure_reason     text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint payments_cancelled_amount_chk
    check (cancelled_amount >= 0 and cancelled_amount <= amount),
  constraint payments_paid_at_chk
    check (status in ('ready', 'failed') or paid_at is not null)
);

comment on table public.payments is '포트원 결제 시도. 상태는 웹훅 + 포트원 조회 결과로만 바꾼다.';

create index payments_request_id_idx on public.payments (request_id);
-- 한 결제 요청에 성공한 결제는 하나뿐 (이중 결제 기록 방지)
create unique index payments_one_success_per_request_idx
  on public.payments (request_id)
  where status in ('paid', 'partial_cancelled', 'cancelled');

create trigger payments_set_updated_at
  before update on public.payments
  for each row execute function public.payments_set_updated_at();

-- ─────────────────────────────────────────────────────────────
-- 환불 (결제 1건에 여러 번 가능 — 부분 환불)
-- ─────────────────────────────────────────────────────────────

create table public.payment_refunds (
  id                      uuid primary key default gen_random_uuid(),
  payment_id              uuid not null references public.payments (id) on delete restrict,
  amount                  bigint not null check (amount > 0),
  reason                  text not null check (char_length(reason) between 1 and 500),
  status                  text not null default 'requested'
                          check (status in ('requested', 'succeeded', 'failed')),
  portone_cancellation_id text unique,
  failure_reason          text,
  requested_by            uuid references auth.users (id) on delete set null,
  created_at              timestamptz not null default now(),
  completed_at            timestamptz,
  constraint payment_refunds_completed_at_chk
    check (status = 'requested' or completed_at is not null)
);

comment on table public.payment_refunds is '관리자가 실행한 환불(포트원 결제 취소). 취소 가능 잔액 검증은 포트원 currentCancellableAmount 로 한다.';

create index payment_refunds_payment_id_idx on public.payment_refunds (payment_id);
create index payment_refunds_requested_by_idx on public.payment_refunds (requested_by);

-- ─────────────────────────────────────────────────────────────
-- 납품 뷰어 (의뢰 1건에 뷰어 N개, 뷰어 하나는 한 의뢰에만)
-- ─────────────────────────────────────────────────────────────

create table public.deliveries (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references public.payment_requests (id) on delete restrict,
  -- R2 폴더 id (sanitizeModelId 규칙: 소문자·숫자·한글·하이픈, 64자 이하)
  viewer_id    text not null unique check (viewer_id ~ '^[a-z0-9가-힣-]{1,64}$'),
  title        text,
  status       text not null default 'active' check (status in ('active', 'suspended')),
  delivered_at timestamptz not null default now(),
  delivered_by uuid references auth.users (id) on delete set null,
  suspended_at timestamptz,
  note         text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint deliveries_suspended_at_chk
    check (status <> 'suspended' or suspended_at is not null)
);

comment on table public.deliveries is '의뢰에 연결된 3D 뷰어(QR). 파일은 R2, 누구 것인지는 여기.';

create index deliveries_request_id_idx on public.deliveries (request_id);
create index deliveries_delivered_by_idx on public.deliveries (delivered_by);

create trigger deliveries_set_updated_at
  before update on public.deliveries
  for each row execute function public.payments_set_updated_at();

-- ─────────────────────────────────────────────────────────────
-- 이벤트 로그 (추가만 — 거래 내역 타임라인)
-- ─────────────────────────────────────────────────────────────

create table public.payment_events (
  id         bigint generated always as identity primary key,
  request_id uuid not null references public.payment_requests (id) on delete restrict,
  -- 예: request.created, request.canceled, payment.failed, payment.paid,
  --     refund.requested, refund.succeeded, refund.failed, delivery.linked, delivery.suspended, sync.portone
  type       text not null check (type ~ '^[a-z_]+\.[a-z_]+$'),
  -- 'admin:<이메일>' | 'webhook' | 'customer' | 'system'
  actor      text not null check (char_length(actor) between 1 and 200),
  payload    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

comment on table public.payment_events is '결제·환불·납품·관리자 조작 감사 로그. 수정·삭제 불가.';

create index payment_events_request_id_created_at_idx
  on public.payment_events (request_id, created_at);

create trigger payment_events_no_update
  before update or delete on public.payment_events
  for each row execute function public.payment_events_append_only();

-- ─────────────────────────────────────────────────────────────
-- 접근: RLS on, 정책 없음, 브라우저 역할 권한 회수 (service role 은 RLS 를 우회한다)
-- ─────────────────────────────────────────────────────────────

alter table public.payment_requests enable row level security;
alter table public.payments         enable row level security;
alter table public.payment_refunds  enable row level security;
alter table public.deliveries       enable row level security;
alter table public.payment_events   enable row level security;

revoke all on table
  public.payment_requests,
  public.payments,
  public.payment_refunds,
  public.deliveries,
  public.payment_events
from anon, authenticated;

revoke all on sequence public.payment_events_id_seq from anon, authenticated;

revoke execute on function
  public.payments_set_updated_at(),
  public.payment_requests_guard_immutable(),
  public.payment_events_append_only()
from public, anon, authenticated;
