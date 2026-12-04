-- Tabelas físicas (originais) enviadas pelas transportadoras.
-- Permite guardar PDFs, XLS ou outros arquivos originais enviados pela transportadora,
-- para consulta e comparação com o cadastro do sistema ou envio para a IA.
--
-- PENDENTE: aplicar manualmente no Supabase.
-- PENDENTE: criar bucket "tabelas-fisicas-transportadoras" no Supabase Storage
--   (pode ser público, pois os caminhos já são opacos; ou privado com URL assinada).

create table if not exists public.transportadoras_tabelas_fisicas (
  id uuid primary key default gen_random_uuid(),
  transportadora_id text not null,
  transportadora_nome text not null,
  nome_arquivo text not null,
  caminho_storage text not null,
  tamanho_bytes bigint,
  tipo_mime text,
  observacao text,
  enviado_por text,
  enviado_em timestamptz not null default now()
);

create index if not exists idx_tabelas_fisicas_transportadora
  on public.transportadoras_tabelas_fisicas (transportadora_id);

alter table public.transportadoras_tabelas_fisicas enable row level security;

create policy "acesso_interno" on public.transportadoras_tabelas_fisicas
  for all using (true) with check (true);
