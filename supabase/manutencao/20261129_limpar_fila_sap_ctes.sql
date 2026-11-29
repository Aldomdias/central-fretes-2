-- Limpeza da fila de vinculo manual do SAP (financeiro_sap_sem_vinculo).
--
-- O que sai: linhas de CT-e que entraram na fila por engano. Sao partidas de CT-e (lancamento contabil 51...,
-- referencia no formato numero-serie, ex. 742790-3) que nao acharam fatura e entraram so porque o valor do CT-e
-- coincidia com o de alguma fatura em aberto. CT-e nao e fatura: a partida dele ja fica em ctes_lancamentos_sap.
-- A importacao nao manda mais esse tipo de linha para a fila (src/services/importacaoSapCore.js).
--
-- O que NAO sai: qualquer linha ja vinculada (vinculado_fatura_id ou vinculado_por preenchido), linhas de fatura,
-- e linhas de CT-e com outro motivo (CNPJ divergente, ambiguo).
--
-- Rode no SQL Editor do Supabase, UM PASSO POR VEZ, na ordem. Medido em 29/11/2026: ~213.935 linhas saem,
-- 263 vinculadas ficam.

-- ============================================================ PASSO 1: conferir (so leitura)
select
  count(*)                                                                  as total_na_fila,
  count(*) filter (where vinculado_fatura_id is not null or vinculado_por is not null) as ja_vinculadas_ficam,
  count(*) filter (
    where motivo = 'NAO_LOCALIZADO'
      and vinculado_fatura_id is null
      and vinculado_por is null
      and lancamento_contabil like '51%'
      and numero_fatura ~ '^0*[0-9]+-0*[0-9]+$'
  )                                                                         as vao_sair
from public.financeiro_sap_sem_vinculo;

-- ============================================================ PASSO 2: backup das linhas que vao sair
-- Cria uma copia so dessas linhas no esquema "backup" (fora do "public": a API do site nao enxerga).
-- Se a tabela ja existir (rodou antes), apague ou troque o nome.
create schema if not exists backup;
revoke all on schema backup from anon, authenticated;
create table backup.bkp_20261129_sap_sem_vinculo_ctes as
select *
from public.financeiro_sap_sem_vinculo
where motivo = 'NAO_LOCALIZADO'
  and vinculado_fatura_id is null
  and vinculado_por is null
  and lancamento_contabil like '51%'
  and numero_fatura ~ '^0*[0-9]+-0*[0-9]+$';

-- Conferir: tem que dar o mesmo numero de "vao_sair" do passo 1.
select count(*) as linhas_no_backup from backup.bkp_20261129_sap_sem_vinculo_ctes;

-- ============================================================ PASSO 3: apagar (so o que esta no backup)
-- Apaga pela chave das linhas copiadas: nada fora do backup pode sair.
delete from public.financeiro_sap_sem_vinculo f
using backup.bkp_20261129_sap_sem_vinculo_ctes b
where f.chave = b.chave
  and f.vinculado_fatura_id is null
  and f.vinculado_por is null;

-- Conferir depois: as vinculadas continuam todas la.
select
  count(*) as total_na_fila_agora,
  count(*) filter (where vinculado_fatura_id is not null or vinculado_por is not null) as ja_vinculadas
from public.financeiro_sap_sem_vinculo;

-- ============================================================ SE PRECISAR DESFAZER
-- insert into public.financeiro_sap_sem_vinculo
-- select * from backup.bkp_20261129_sap_sem_vinculo_ctes
-- on conflict (chave) do nothing;

-- ============================================================ DEPOIS DE UNS DIAS, se estiver tudo certo
-- drop table backup.bkp_20261129_sap_sem_vinculo_ctes;
