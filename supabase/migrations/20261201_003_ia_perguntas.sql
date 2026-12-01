-- Modulo "Perguntas para a IA".
-- Usuarios registram perguntas sobre AMD, faturas, auditoria, CT-es e tabelas ("por que nao auditou a fatura X?").
-- O agente /api/ia-perguntas (cron da Vercel de hora em hora) pega as PENDENTES, consulta o banco em modo
-- somente leitura, responde e avalia cada solicitacao (tipo, prioridade, se precisa de uma pessoa).
-- A conversa fica em "mensagens" (usuario pode responder/replicar; volta para PENDENTE).
-- status: PENDENTE | EM_ANALISE | RESPONDIDA | AGUARDANDO_HUMANO | ERRO | ENCERRADA

create table if not exists public.ia_perguntas (
  id uuid primary key default gen_random_uuid(),
  numero bigserial,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  usuario_id text,
  usuario_nome text,
  usuario_email text,
  categoria text not null default 'GERAL',        -- FATURA | AUDITORIA | CTE | TABELA | AMD | GERAL
  referencia text,                                 -- numero da fatura, chave/numero do CT-e, transportadora...
  pergunta text not null,
  mensagens jsonb not null default '[]'::jsonb,    -- [{autor:'usuario'|'ia'|'humano', nome, texto, em}]
  status text not null default 'PENDENTE',
  resposta text,                                   -- ultima resposta (IA ou humano)
  -- avaliacao da IA: tipo (DUVIDA | PROBLEMA_DADOS | BUG_SISTEMA | MELHORIA | OUTRO), prioridade (BAIXA|MEDIA|ALTA),
  -- precisa_humano, acao_sugerida, resumo
  avaliacao jsonb,
  consultas jsonb,                                 -- rastro das consultas feitas pela IA (ferramenta, args, linhas)
  modelo text,
  tokens integer not null default 0,
  tentativas integer not null default 0,
  erro text,
  respondido_em timestamptz,
  em_analise_desde timestamptz,
  util boolean,                                    -- feedback do usuario (resposta ajudou?)
  encerrado_em timestamptz
);

create index if not exists ia_perguntas_status_idx on public.ia_perguntas (status, criado_em);
create index if not exists ia_perguntas_usuario_idx on public.ia_perguntas (usuario_id, criado_em desc);

-- Historico das rodadas do agente (para a tela mostrar quando a IA passou e o que fez).
create table if not exists public.ia_perguntas_rodadas (
  id uuid primary key default gen_random_uuid(),
  iniciado_em timestamptz not null default now(),
  finalizado_em timestamptz,
  origem text,                                     -- cron | manual
  pendentes integer not null default 0,
  respondidas integer not null default 0,
  erros integer not null default 0,
  tokens integer not null default 0,
  detalhe text
);

create index if not exists ia_perguntas_rodadas_inicio_idx on public.ia_perguntas_rodadas (iniciado_em desc);

alter table public.ia_perguntas enable row level security;
alter table public.ia_perguntas_rodadas enable row level security;

grant select, insert, update, delete on public.ia_perguntas to anon, authenticated;
grant select on public.ia_perguntas_rodadas to anon, authenticated;
grant usage, select on sequence public.ia_perguntas_numero_seq to anon, authenticated;

drop policy if exists "central_fretes_access" on public.ia_perguntas;
create policy "central_fretes_access" on public.ia_perguntas
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "central_fretes_leitura" on public.ia_perguntas_rodadas;
create policy "central_fretes_leitura" on public.ia_perguntas_rodadas
  for select to anon, authenticated using (true);
