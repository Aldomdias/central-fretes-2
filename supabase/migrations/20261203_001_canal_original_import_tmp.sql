-- Adiciona canal_original na tabela temporaria de import de CT-es.
-- Sem ela o trigger em realizado_local_ctes sobrescrevia canal_original
-- com o valor canonico (B2C/ATACADO), perdendo o sub-canal da coluna
-- "Canal de Vendas" (AG) da planilha Verum (Amazon, Magazine Luiza, etc.).
alter table public.realizado_ctes_import_tmp
  add column if not exists canal_original text;
