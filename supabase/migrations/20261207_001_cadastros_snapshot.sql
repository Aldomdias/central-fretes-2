-- Snapshots de tabelas de frete para backup recuperável antes de cada cadastro direto pela ADA.
-- Usada por cadastrarTabelaDireto em scripts/ada/cadastro.mjs.
--
-- PENDENTE: aplicar manualmente no Supabase.

create table if not exists public.cadastros_snapshot (
  id          uuid        primary key default gen_random_uuid(),
  chave       text        not null unique,
  payload     jsonb       not null,
  criado_em   timestamptz not null default now()
);

comment on table public.cadastros_snapshot is
  'Backup de rotas/cotacoes/taxas/generalidades antes de cada espelhamento de tabela pela ADA. Restaurável via payload.';

create index if not exists idx_cadastros_snapshot_criado_em
  on public.cadastros_snapshot (criado_em desc);

alter table public.cadastros_snapshot enable row level security;

create policy "acesso_interno" on public.cadastros_snapshot
  for all using (true) with check (true);
