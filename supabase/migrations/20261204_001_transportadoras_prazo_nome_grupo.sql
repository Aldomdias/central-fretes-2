-- Migration: adiciona prazo de pagamento negociado e nome de grupo ao cadastro de transportadoras.
-- Usado no relatório "Controle de Prazos de Pagamento" para unificar nomes (ex: todas as filiais FL Brasil
-- como "FL BRASIL") e comparar o prazo faturado com o prazo contratual negociado.
--
-- PENDENTE: aplicar manualmente no Supabase.

alter table public.transportadoras
  add column if not exists prazo_pagamento_negociado integer,
  add column if not exists nome_grupo text;

comment on column public.transportadoras.prazo_pagamento_negociado is
  'Prazo de pagamento negociado contratualmente (dias). Usado para detectar discrepâncias no relatório de prazos.';

comment on column public.transportadoras.nome_grupo is
  'Nome unificado do grupo para o relatório de prazos. Ex: "FL BRASIL" agrupa todas as filiais FL Brasil. Quando vazio, usa o próprio nome.';
