-- De-para codigo do fornecedor no SAP (Conta) -> CNPJ.
-- A FBL1N (relatorio de partidas do SAP GUI, usado pelo robo) traz so a Conta do fornecedor, sem CNPJ;
-- a conciliacao de faturas (raiz do CNPJ) e de CT-e (CNPJ completo + numero + serie) precisa do CNPJ.
-- No SAP cada CNPJ (inclusive filial) tem a sua conta, entao a conta leva ao CNPJ completo.
-- Alimentado pela importacao do relatorio do Fiori (traz conta e CNPJ juntos), pela LFA1 (robo) e
-- pelas partidas de CT-e ja gravadas.
create table if not exists public.sap_fornecedores_cnpj (
  codigo_fornecedor text primary key,
  cnpj text not null,
  nome text,
  origem text,
  atualizado_em timestamptz default now()
);

create index if not exists sap_fornecedores_cnpj_cnpj_idx on public.sap_fornecedores_cnpj (cnpj);

alter table public.sap_fornecedores_cnpj enable row level security;
grant select, insert, update, delete on public.sap_fornecedores_cnpj to anon, authenticated;
drop policy if exists "central_fretes_access" on public.sap_fornecedores_cnpj;
create policy "central_fretes_access" on public.sap_fornecedores_cnpj for all to anon, authenticated using (true) with check (true);

-- Carga inicial: a conta e o CNPJ de cada fornecedor que ja tem partida de CT-e gravada.
insert into public.sap_fornecedores_cnpj (codigo_fornecedor, cnpj, nome, origem)
select distinct on (codigo_fornecedor)
  case when codigo_fornecedor ~ '^[0-9]+$' then ltrim(codigo_fornecedor, '0') else upper(codigo_fornecedor) end,
  cnpj_emitente, fornecedor, 'PARTIDAS_CTE'
from public.ctes_lancamentos_sap
where coalesce(codigo_fornecedor, '') <> '' and coalesce(cnpj_emitente, '') <> ''
order by codigo_fornecedor, imported_at desc nulls last
on conflict (codigo_fornecedor) do nothing;
