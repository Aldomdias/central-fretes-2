-- Painel de antecipação da transportadora (portal externo /api/portal-antecipacao/<token>).
-- Um token por transportadora (com flag faz_antecipacao). O token libera SÓ as faturas cuja raiz de CNPJ
-- é do grupo daquela transportadora (principal + origens + transportadora_cnpjs ativos). A página é
-- renderizada no servidor com a service_role: a transportadora nunca recebe a anon key nem entra no app.
-- Aplicar manualmente no SQL Editor do Supabase.

create table if not exists public.transportadora_portal_antecipacao_tokens (
  id                uuid primary key default gen_random_uuid(),
  token             text unique not null,          -- 32 bytes aleatórios em hex (64 caracteres)
  transportadora_id text not null,                 -- transportadoras.id
  transportadora    text,                          -- nome no momento da geração (só exibição)
  criado_por        text,
  criado_em         timestamptz not null default now(),
  expira_em         timestamptz,                   -- null = sem prazo (até revogar)
  revogado          boolean not null default false,
  revogado_por      text,
  revogado_em       timestamptz,
  acessos           integer not null default 0,
  ultimo_acesso_em  timestamptz
);

create index if not exists idx_portal_antecipacao_tokens_transp
  on public.transportadora_portal_antecipacao_tokens (transportadora_id, revogado);

alter table public.transportadora_portal_antecipacao_tokens enable row level security;
-- Mesmo acesso das demais tabelas do app (a tela de Transportadoras gera/copia/revoga pelo navegador).
-- O portal lê pela service_role.
drop policy if exists "central_fretes_access" on public.transportadora_portal_antecipacao_tokens;
create policy "central_fretes_access" on public.transportadora_portal_antecipacao_tokens
  for all to anon, authenticated using (true) with check (true);
grant select, insert, update on public.transportadora_portal_antecipacao_tokens to anon, authenticated;

-- Indicador "XML via portal" no Diagnóstico: busca por ação no histórico da fatura.
create index if not exists idx_auditoria_fatura_historico_acao
  on public.auditoria_fatura_historico (acao, fatura_id);
