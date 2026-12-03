-- Perguntas para a IA: de onde veio o pedido (para devolver o resultado na tela de origem).
-- Pre-requisito: 20261201_003 a 005 aplicadas.
-- origem: {"tipo":"FRACIONADO_PORTAL","convite_id":"<uuid>","canal":"B2C|ATACADO","transportadora":"..."}
-- (pedido "Formatar com IA" de uma tabela propria enviada pelo transportador no Portal de tabelas fracionado).

alter table public.ia_perguntas
  add column if not exists origem jsonb;

create index if not exists ia_perguntas_origem_convite_idx on public.ia_perguntas ((origem->>'convite_id'));
