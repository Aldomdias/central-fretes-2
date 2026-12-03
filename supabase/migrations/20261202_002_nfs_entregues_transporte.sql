-- NFs entregues vindas da API do Transporte (nfs-entregues). Uma linha por chave da NF.
-- Alimentada pelo cron /api/sync-nfs-entregues (desde = 7 dias, upsert pela chave).
-- A Auditoria usa como mais uma fonte de "Entregue" (casa pela chave da NF do CT-e).
create table if not exists public.nfs_entregues_transporte (
  chave_nf text primary key,
  pedido text,
  nf text,
  transportadora text,
  cd_origem text,
  cidade_origem text,
  cidade_destino text,
  uf_destino text,
  data_faturamento date,
  prazo_cliente date,
  data_entrega date,
  situacao_prazo text,
  dias_diferenca integer,
  ultima_ocorrencia text,
  data_ultima_ocorrencia date,
  base_publicada date,
  publicada_em timestamptz,
  sincronizado_em timestamptz not null default now()
);

create index if not exists nfs_entregues_transporte_data_entrega_idx on public.nfs_entregues_transporte (data_entrega);

-- Registro de cada rodada do sync (para mostrar a ultima atualizacao e erros).
create table if not exists public.nfs_entregues_sync_log (
  id bigserial primary key,
  iniciado_em timestamptz not null default now(),
  finalizado_em timestamptz,
  desde date,
  recebidas integer default 0,
  paginas integer default 0,
  base_publicada date,
  erro text
);

alter table public.nfs_entregues_transporte enable row level security;
grant select, insert, update, delete on public.nfs_entregues_transporte to anon, authenticated;
drop policy if exists "central_fretes_access" on public.nfs_entregues_transporte;
create policy "central_fretes_access" on public.nfs_entregues_transporte for all to anon, authenticated using (true) with check (true);

alter table public.nfs_entregues_sync_log enable row level security;
grant select on public.nfs_entregues_sync_log to anon, authenticated;
grant usage, select on sequence public.nfs_entregues_sync_log_id_seq to anon, authenticated;
drop policy if exists "central_fretes_access" on public.nfs_entregues_sync_log;
create policy "central_fretes_access" on public.nfs_entregues_sync_log for select to anon, authenticated using (true);
