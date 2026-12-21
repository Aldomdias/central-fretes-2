-- Reforma Tributaria (PIS/Cofins -> CBS/IBS). Camada de calculo: NAO altera nenhuma tabela de frete.
-- As configuracoes ficam em tabelas proprias para nenhuma rotina de salvamento de tabelas sobrescrever.

create table if not exists public.reforma_global (
  id integer primary key default 1 check (id = 1),
  data_inicio date not null default '2027-01-01',
  auditoria_usa_bruto_reforma boolean not null default true,
  regimes jsonb not null default '{"REAL":{"pisCofins":9.25,"desconto":0},"PRESUMIDO":{"pisCofins":3.65,"desconto":5.81},"SIMPLES":{"pisCofins":0,"desconto":0}}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

insert into public.reforma_global (id) values (1) on conflict (id) do nothing;

create table if not exists public.reforma_aliquotas (
  id uuid primary key default gen_random_uuid(),
  data_inicio date not null,
  data_fim date,
  cbs_pct numeric not null default 0,
  ibs_pct numeric not null default 0,
  created_at timestamptz not null default now(),
  check (data_fim is null or data_fim >= data_inicio)
);

create unique index if not exists reforma_aliquotas_inicio_unico on public.reforma_aliquotas (data_inicio);

-- Valores de simulacao (CBS 10,4 + IBS 0,1 = 10,5), editaveis em Ferramentas > Reforma Tributaria.
insert into public.reforma_aliquotas (data_inicio, cbs_pct, ibs_pct)
values ('2027-01-01', 10.4, 0.1) on conflict (data_inicio) do nothing;

create table if not exists public.reforma_transportadoras (
  transportadora_id uuid primary key,
  nome text,
  regime text check (regime in ('REAL', 'PRESUMIDO', 'SIMPLES')),
  pis_cofins_pct numeric,          -- null = default do regime
  desconto_pct numeric,            -- null = default do regime
  aplicar_reducao boolean,         -- null = ligado
  updated_at timestamptz not null default now(),
  updated_by text
);

-- chave: 'org:<origem_id>|<grupo>' (tabela oficial) ou 'neg:<tabela_negociacao_id>'
create table if not exists public.reforma_tabelas (
  chave text primary key,
  transportadora_id uuid,
  origem_id uuid,
  grupo text not null default '',
  negociacao_id uuid,
  tipo_precificacao text check (tipo_precificacao in ('PRE', 'POS')),  -- null = PRE
  aplicar_reducao boolean,         -- null = herda da transportadora
  pis_cofins_pct numeric,
  desconto_pct numeric,
  arquivada boolean not null default false,
  grupo_versao text,               -- grupo da versao efetivada
  fator_efetivacao numeric,
  vigencia_efetivacao date,
  efetivada_em timestamptz,
  efetivada_por text,
  updated_at timestamptz not null default now(),
  updated_by text
);

create index if not exists reforma_tabelas_transportadora_idx on public.reforma_tabelas (transportadora_id);

create table if not exists public.reforma_log (
  id bigint generated always as identity primary key,
  entidade text not null check (entidade in ('global', 'transportadora', 'tabela')),
  entidade_id text,
  entidade_nome text,
  campo text not null,
  valor_anterior text,
  valor_novo text,
  origem text not null check (origem in ('manual', 'propagacao', 'massa', 'efetivacao')),
  usuario text,
  created_at timestamptz not null default now()
);

create index if not exists reforma_log_entidade_idx on public.reforma_log (entidade, entidade_id, created_at desc);

-- Tabelas criadas/importadas a partir da data de inicio nascem "Pos-reforma" (editavel na tela).
create or replace function public.reforma_marcar_tabela_nova() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  inicio date;
begin
  select data_inicio into inicio from public.reforma_global where id = 1;
  if inicio is null or current_date < inicio then
    return new;
  end if;
  if tg_table_name = 'origens' then
    insert into public.reforma_tabelas (chave, transportadora_id, origem_id, tipo_precificacao, updated_by)
    values ('org:' || new.id || '|', new.transportadora_id, new.id, 'POS', 'automatico')
    on conflict (chave) do nothing;
  else
    insert into public.reforma_tabelas (chave, transportadora_id, negociacao_id, tipo_precificacao, updated_by)
    values ('neg:' || new.id, new.transportadora_id, new.id, 'POS', 'automatico')
    on conflict (chave) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists reforma_origem_nova on public.origens;
create trigger reforma_origem_nova after insert on public.origens
  for each row execute function public.reforma_marcar_tabela_nova();

drop trigger if exists reforma_negociacao_nova on public.tabelas_negociacao;
create trigger reforma_negociacao_nova after insert on public.tabelas_negociacao
  for each row execute function public.reforma_marcar_tabela_nova();

-- Mesmo padrao de acesso das demais tabelas do app (chave anon; a permissao e controlada na tela).
do $$
declare
  t text;
begin
  foreach t in array array['reforma_global', 'reforma_aliquotas', 'reforma_transportadoras', 'reforma_tabelas', 'reforma_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists acesso_interno on public.%I', t);
    execute format('create policy acesso_interno on public.%I for all using (true) with check (true)', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
