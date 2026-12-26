-- AVISOS NO CELULAR, passo 1: Supabase > SQL Editor > New query > colar tudo > Run.
-- Pode rodar de novo sem problema. Não tem senha aqui: as chaves são criadas dentro do banco.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- aparelhos que ativaram os avisos
create table if not exists public.push_subs (
  endpoint text primary key check (length(endpoint) < 1000),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  manha boolean not null default true,
  sexta boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists ps_all on public.push_subs;
create policy ps_all on public.push_subs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.push_subs from anon;
grant select, insert, update, delete on public.push_subs to authenticated, service_role;

-- resumo do casal para os avisos (este fica legível no servidor: próximas faturas, quanto falta e quanto guardaram)
create table if not exists public.push_resumo (
  household_id uuid primary key references public.households(id) on delete cascade,
  dados jsonb not null check (length(dados::text) < 20000),
  updated_at timestamptz not null default now()
);
alter table public.push_resumo enable row level security;
drop policy if exists pr_all on public.push_resumo;
create policy pr_all on public.push_resumo for all to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));
revoke all on public.push_resumo from anon;
grant select, insert, update, delete on public.push_resumo to authenticated, service_role;
grant select on public.members to service_role;

-- ninguém do casal com aviso ligado: apaga o resumo
create or replace function public.push_limpa() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from push_resumo r where exists (select 1 from members m where m.household_id = r.household_id and m.user_id = old.user_id)
    and not exists (select 1 from members m join push_subs s on s.user_id = m.user_id where m.household_id = r.household_id);
  return null;
end $$;
revoke all on function public.push_limpa() from public, anon, authenticated;
drop trigger if exists push_limpa on public.push_subs;
create trigger push_limpa after delete on public.push_subs for each row execute function public.push_limpa();

-- chaves do envio: só o servidor lê
create table if not exists public.push_config (
  id int primary key default 1 check (id = 1),
  cron_secret text not null default (gen_random_uuid()::text || gen_random_uuid()::text),
  vapid jsonb
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
grant select, update on public.push_config to service_role;
insert into public.push_config (id) values (1) on conflict do nothing;

-- horários (o banco usa UTC): 5h30 todo dia e 18h na sexta, no horário de Recife
select cron.schedule('avisos-manha', '30 8 * * *', $$
  select net.http_post(url := 'https://umcclicdqdhdbkavtmgm.supabase.co/functions/v1/avisos',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVtY2NsaWNkcWRoZGJrYXZ0bWdtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQxMDQ4OTEsImV4cCI6MjEwOTY4MDg5MX0.NZa-2hKttMoITHVtAsi0Fr46-jgUkWem9HSexZhtap0', 'x-cron', (select cron_secret from public.push_config)),
    body := '{"op":"cron","slot":"manha"}'::jsonb, timeout_milliseconds := 20000) $$);
select cron.schedule('avisos-sexta', '0 21 * * 5', $$
  select net.http_post(url := 'https://umcclicdqdhdbkavtmgm.supabase.co/functions/v1/avisos',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVtY2NsaWNkcWRoZGJrYXZ0bWdtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQxMDQ4OTEsImV4cCI6MjEwOTY4MDg5MX0.NZa-2hKttMoITHVtAsi0Fr46-jgUkWem9HSexZhtap0', 'x-cron', (select cron_secret from public.push_config)),
    body := '{"op":"cron","slot":"sexta"}'::jsonb, timeout_milliseconds := 20000) $$);

select 'Tudo certo! Agora crie a função avisos.' as resultado;
