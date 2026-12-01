-- Perguntas para a IA: anexos e atendimento pela IA externa (Claude) alem do agente automatico.
-- Pre-requisito: 20261201_003_ia_perguntas.sql aplicada.
-- Os arquivos ficam no Storage (bucket ia-perguntas-anexos); cada mensagem da conversa (ia_perguntas.mensagens)
-- leva sua lista "anexos": [{nome, tamanho, path, url}] — do usuario (planilha para formatar, base para analise)
-- e da IA/equipe (tabela pronta no modelo Verum/AMD, resultado da analise).

alter table public.ia_perguntas
  add column if not exists atendido_por text,          -- quem respondeu por ultimo: 'IA (Claude)', 'IA (OpenAI)', nome da equipe
  add column if not exists qtd_anexos integer not null default 0;

insert into storage.buckets (id, name, public)
values ('ia-perguntas-anexos', 'ia-perguntas-anexos', true)
on conflict (id) do nothing;

drop policy if exists "ia_perguntas_anexos_select" on storage.objects;
create policy "ia_perguntas_anexos_select" on storage.objects
  for select to anon, authenticated using (bucket_id = 'ia-perguntas-anexos');

drop policy if exists "ia_perguntas_anexos_insert" on storage.objects;
create policy "ia_perguntas_anexos_insert" on storage.objects
  for insert to anon, authenticated with check (bucket_id = 'ia-perguntas-anexos');
