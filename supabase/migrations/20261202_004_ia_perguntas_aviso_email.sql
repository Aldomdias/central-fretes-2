-- Perguntas para a IA: aviso por e-mail quando entra chamado para o Claude (novo ou reaberto).
-- aviso_claude_msgs = quantas mensagens do usuario ja foram avisadas (cada chamado/replica avisa uma vez so).
-- O update abaixo marca como avisado o que ja existe, para nao mandar e-mail de chamado antigo ja encerrado.

alter table public.ia_perguntas
  add column if not exists aviso_claude_msgs integer not null default 0,
  add column if not exists aviso_claude_em timestamptz;

update public.ia_perguntas
set aviso_claude_msgs = (
  select count(*) from jsonb_array_elements(mensagens) m where m->>'autor' = 'usuario'
)
where status <> 'PENDENTE' and aviso_claude_msgs = 0;
