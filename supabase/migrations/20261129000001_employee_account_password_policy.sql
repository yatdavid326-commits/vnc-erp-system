create table public.user_password_permissions (
  profile_id uuid primary key references public.user_profiles(id) on delete cascade,
  can_change_own_password boolean not null default false
);

alter table public.user_password_permissions enable row level security;
revoke all on public.user_password_permissions from public, anon, authenticated;
grant select, insert, update on public.user_password_permissions to service_role;

alter table public.empleados
  add column account_profile_id uuid references public.user_profiles(id) on delete set null,
  add constraint empleados_account_profile_id_key unique (account_profile_id);
