-- 관리자 ↔ 기자 메시지(채팅) 기능.
--
-- staff_messages: 기자 한 명당 대화방 하나. 모든 메시지는 해당 기자(reporter_id)의 대화에 쌓인다.
--   - sender='admin'    : 관리자가 보낸 메시지(전체 발송이면 broadcast=true로 기자마다 한 줄씩 저장)
--   - sender='reporter' : 기자가 관리자에게 보낸 메시지
--   - read_at           : 상대방이 읽은 시각(관리자 메시지는 기자가, 기자 메시지는 관리자가 읽음)
-- message_email_log: 기자별 알림 메일 마지막 발송 시각(2주에 한 번 제한용).
--
-- 두 표 모두 서버(service_role) 전용 — 클라이언트는 /api/admin/messages 를 통해서만 접근한다.
-- RLS를 켜고 정책을 두지 않으며, anon/authenticated 권한도 회수한다(20260608_least_privilege.sql 과 같은 원칙).
--
-- 적용: 수파베이스 대시보드 → SQL Editor → 이 파일 전체 붙여넣기 → Run. (여러 번 실행해도 안전)

create table if not exists public.staff_messages (
  id           bigint generated always as identity primary key,
  reporter_id  uuid not null references public.profiles(id) on delete cascade,
  sender       text not null check (sender in ('admin', 'reporter')),
  sender_name  text,
  body         text not null check (char_length(body) between 1 and 2000),
  broadcast    boolean not null default false,
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);

create index if not exists staff_messages_reporter_created_idx
  on public.staff_messages (reporter_id, created_at desc);
create index if not exists staff_messages_unread_idx
  on public.staff_messages (sender, reporter_id) where read_at is null;

alter table public.staff_messages enable row level security;
revoke all on public.staff_messages from anon, authenticated;

create table if not exists public.message_email_log (
  reporter_id   uuid primary key references public.profiles(id) on delete cascade,
  last_sent_at  timestamptz not null default now()
);

alter table public.message_email_log enable row level security;
revoke all on public.message_email_log from anon, authenticated;

-- PostgREST가 새 표를 바로 인식하도록 스키마 캐시 새로고침
notify pgrst, 'reload schema';
