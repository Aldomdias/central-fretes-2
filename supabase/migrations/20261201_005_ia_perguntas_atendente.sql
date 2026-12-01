-- Perguntas para a IA: escolha de quem atende cada pergunta.
-- Pre-requisito: 20261201_003 e 20261201_004 aplicadas.
-- atendente: CLAUDE (padrao; IA do Aldo pelo script local) | OPENAI | KIMI (agente da nuvem /api/ia-perguntas).
-- trabalho: progresso da formatacao de tabela em partes (lotes ja processados pela IA), limpo ao concluir.

alter table public.ia_perguntas
  add column if not exists atendente text not null default 'CLAUDE',
  add column if not exists trabalho jsonb;

create index if not exists ia_perguntas_atendente_idx on public.ia_perguntas (atendente, status);
