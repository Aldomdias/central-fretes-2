-- Adiciona origem e data do documento às tabelas físicas de transportadoras.
-- PENDENTE: aplicar manualmente no Supabase.

alter table public.transportadoras_tabelas_fisicas
  add column if not exists origem text,
  add column if not exists data_documento date;

comment on column public.transportadoras_tabelas_fisicas.origem is
  'Cidade/origem a que esta tabela se refere (ex: Itajaí, Serra). Livre, sem FK.';

comment on column public.transportadoras_tabelas_fisicas.data_documento is
  'Data de vigência ou emissão do documento original (preenchida pelo usuário).';
