-- Conferencia diaria: faturas recebidas por e-mail (caixa de faturas e caixa de EDI) x faturas integradas na AMD.
-- Todo dia as 8h (Brasilia) o agendador cria na fila de Perguntas para a IA uma tarefa para o Claude, com a janela de
-- datas a conferir (2 dias antes; segunda-feira cobre o fim de semana). O Claude levanta as faturas dos e-mails e grava
-- com scripts/conferencia-faturas-email.mjs, que compara com a AMD (numero da fatura + raiz do CNPJ) e atribui o auditor
-- da carteira. A tela Automacao > Robos > "Faturas do e-mail x AMD" mostra o que nao integrou, por auditor.
-- Pre-requisito: 20261201_003 (ia_perguntas).

-- Tarefas fixas da IA (geradas sozinhas na fila em horario fixo).
create table if not exists public.ia_tarefas_fixas (
  id text primary key,                         -- ex.: CONFERENCIA_FATURAS_EMAIL
  titulo text not null,
  instrucoes text not null,                    -- texto que vai na pergunta (a janela de datas e acrescentada)
  hora integer not null default 8,             -- hora de Brasilia
  dias_semana integer[] not null default '{1,2,3,4,5}', -- 0=domingo
  atendente text not null default 'CLAUDE',
  ativo boolean not null default true,
  config jsonb not null default '{}'::jsonb,   -- {caixas:[...], defasagem_dias:2}
  ultima_geracao_em timestamptz,
  ultima_pergunta_numero bigint,
  updated_at timestamptz not null default now()
);

-- Resultado: uma linha por fatura encontrada nos e-mails.
create table if not exists public.conferencia_faturas_email (
  id uuid primary key default gen_random_uuid(),
  chave text not null unique,                  -- raiz CNPJ (ou nome) + numero sem zeros: evita duplicar entre rodadas
  rodada_id uuid,
  recebido_em timestamptz,                     -- data/hora do e-mail
  caixa text,                                  -- FATURAS | EDI | outra
  tipo text,                                   -- FATURA | DOCCOB | BOLETO | OUTRO
  remetente text,
  assunto text,
  transportadora_email text,                   -- nome como veio no e-mail
  cnpj text,
  cnpj_raiz text,
  numero_fatura text not null,
  valor numeric(14,2),
  vencimento date,
  status text not null default 'NAO_INTEGRADA', -- INTEGRADA | NAO_INTEGRADA | VALOR_DIVERGENTE | IGNORADA
  fatura_id uuid,
  transportadora_amd text,
  valor_amd numeric(14,2),
  integrada_em timestamptz,                    -- created_at da fatura na AMD
  auditor_nome text,
  auditor_email text,
  observacao text,                             -- da IA ou do auditor
  tratado_por text,
  tratado_em timestamptz,
  conferido_em timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists conferencia_faturas_email_status_idx on public.conferencia_faturas_email (status, auditor_email);
create index if not exists conferencia_faturas_email_recebido_idx on public.conferencia_faturas_email (recebido_em desc);

create table if not exists public.conferencia_faturas_rodadas (
  id uuid primary key default gen_random_uuid(),
  executado_em timestamptz not null default now(),
  janela_inicio date,
  janela_fim date,
  pergunta_numero bigint,
  caixas text,
  total integer not null default 0,
  integradas integer not null default 0,
  nao_integradas integer not null default 0,
  divergentes integer not null default 0,
  resumo text,
  executado_por text
);

create index if not exists conferencia_faturas_rodadas_exec_idx on public.conferencia_faturas_rodadas (executado_em desc);

alter table public.ia_tarefas_fixas enable row level security;
alter table public.conferencia_faturas_email enable row level security;
alter table public.conferencia_faturas_rodadas enable row level security;
grant select, insert, update, delete on public.ia_tarefas_fixas to anon, authenticated;
grant select, insert, update, delete on public.conferencia_faturas_email to anon, authenticated;
grant select, insert, update, delete on public.conferencia_faturas_rodadas to anon, authenticated;
drop policy if exists "central_fretes_access" on public.ia_tarefas_fixas;
create policy "central_fretes_access" on public.ia_tarefas_fixas for all to anon, authenticated using (true) with check (true);
drop policy if exists "central_fretes_access" on public.conferencia_faturas_email;
create policy "central_fretes_access" on public.conferencia_faturas_email for all to anon, authenticated using (true) with check (true);
drop policy if exists "central_fretes_access" on public.conferencia_faturas_rodadas;
create policy "central_fretes_access" on public.conferencia_faturas_rodadas for all to anon, authenticated using (true) with check (true);

-- Tarefa fixa: conferencia diaria das faturas do e-mail x AMD (seg a sex, 8h).
insert into public.ia_tarefas_fixas (id, titulo, instrucoes, hora, dias_semana, atendente, config)
values (
  'CONFERENCIA_FATURAS_EMAIL',
  'Conferência diária: faturas do e-mail x AMD',
  'Tarefa fixa diária. Levantar TODAS as faturas de frete recebidas por e-mail na janela abaixo, nas caixas de faturas e de EDI (corpo do e-mail, anexos PDF/XML, DOCCOB/EDI), e conferir com a AMD.
Para cada fatura, anotar: data/hora do e-mail, caixa (FATURAS ou EDI), tipo (FATURA, DOCCOB, BOLETO), remetente, assunto, transportadora, CNPJ, número da fatura, valor e vencimento.
Gravar com: node scripts/conferencia-faturas-email.mjs gravar <arquivo.csv|json> --pergunta <número desta pergunta>
O script compara com a AMD (número + raiz do CNPJ), atribui o auditor da carteira e gera o relatório; anexe o relatório na resposta.
Na resposta: totais (recebidas, integradas, não integradas, valor divergente) e a lista das NÃO integradas separada por auditor.
O painel Automação > Robôs > "Faturas do e-mail x AMD" é atualizado na hora.',
  8, '{1,2,3,4,5}', 'CLAUDE',
  '{"caixas": ["fatura@corpcantuinc.onmicrosoft.com", "edi@verumoms.com.br"], "defasagem_dias": 2}'::jsonb
)
on conflict (id) do nothing;
