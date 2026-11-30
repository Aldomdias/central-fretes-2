-- Fila curta do robo de partidas: CT-es cujo XML acabou de ser enviado a Verum/OMS pela fatura (painel
-- "CT-es sem chave no OMS"). Na rodada seguinte (a cada 10 min) o robo reprocessa SO essas chaves na
-- ZMMCTE_PED_LOG e, depois da FBL1N, confere se a partida (MIRO) saiu.
-- status: PENDENTE (aguardando o robo) | ESCRITURADO (partida achada) | SEM_PARTIDA (desistiu apos o prazo)
create table if not exists public.sap_reprocessar_chaves (
  chave_cte text primary key,
  cnpj_emitente text,
  numero_cte text,
  serie_cte text,
  oms_invoice_id text,
  numero_fatura text,
  origem text default 'XML_VERUM',
  status text not null default 'PENDENTE' check (status in ('PENDENTE', 'ESCRITURADO', 'SEM_PARTIDA')),
  tentativas integer not null default 0,
  ultima_tentativa timestamptz,
  miro text,
  data_lancamento date,
  motivo text,
  criado_por text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists sap_reprocessar_chaves_status_idx on public.sap_reprocessar_chaves (status);
create index if not exists sap_reprocessar_chaves_invoice_idx on public.sap_reprocessar_chaves (oms_invoice_id);

alter table public.sap_reprocessar_chaves enable row level security;
grant select, insert, update, delete on public.sap_reprocessar_chaves to anon, authenticated;
drop policy if exists "central_fretes_access" on public.sap_reprocessar_chaves;
create policy "central_fretes_access" on public.sap_reprocessar_chaves for all to anon, authenticated using (true) with check (true);
