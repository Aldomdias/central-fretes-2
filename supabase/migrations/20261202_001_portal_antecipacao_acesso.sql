-- Painel de antecipação: acesso da transportadora por USUÁRIO E SENHA (no lugar do link com token).
-- Usuário = CNPJ principal da transportadora; a senha é gerada pela Central (tela de Transportadoras) e mostrada uma vez.
-- Só o servidor (service_role) lê e grava estas tabelas: sem policy para anon/authenticated, então a anon key do app
-- NÃO enxerga hash de senha nem sessões. A tela do app fala com elas pela função /api/portal-antecipacao-acesso.
-- Aplicar manualmente no SQL Editor do Supabase.

create table if not exists public.transportadora_portal_usuarios (
  id                 uuid primary key default gen_random_uuid(),
  transportadora_id  text not null unique,          -- transportadoras.id
  transportadora     text,                          -- nome (só exibição)
  login              text not null unique,          -- CNPJ principal, 14 dígitos
  senha_hash         text not null,                 -- scrypt (64 bytes, hex)
  senha_sal          text not null,
  ativo              boolean not null default true,
  criado_por         text,
  criado_em          timestamptz not null default now(),
  senha_gerada_por   text,
  senha_gerada_em    timestamptz,
  tentativas_falhas  integer not null default 0,    -- 5 erradas seguidas bloqueiam 15 min
  bloqueado_ate      timestamptz,
  ultimo_login_em    timestamptz,
  acessos            integer not null default 0
);

create table if not exists public.transportadora_portal_sessoes (
  id                 uuid primary key default gen_random_uuid(),
  token_hash         text not null unique,          -- sha256 do cookie (o valor do cookie não fica no banco)
  usuario_id         uuid not null references public.transportadora_portal_usuarios(id) on delete cascade,
  transportadora_id  text not null,
  criado_em          timestamptz not null default now(),
  expira_em          timestamptz not null,
  encerrada_em       timestamptz,
  ip                 text
);
create index if not exists idx_portal_sessoes_usuario on public.transportadora_portal_sessoes (usuario_id);

alter table public.transportadora_portal_usuarios enable row level security;
alter table public.transportadora_portal_sessoes enable row level security;
-- Sem policy: anon/authenticated não leem nem gravam. A service_role ignora RLS.
revoke all on public.transportadora_portal_usuarios from anon, authenticated;
revoke all on public.transportadora_portal_sessoes from anon, authenticated;
