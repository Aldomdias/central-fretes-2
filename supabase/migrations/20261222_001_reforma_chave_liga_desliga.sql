-- Reforma Tributaria: chave liga/desliga (stand-by) e novo inicio em 01/03/2027.
alter table public.reforma_global add column if not exists ativa boolean not null default false;

update public.reforma_global set data_inicio = '2027-03-01', updated_at = now() where id = 1;

-- Em stand-by, tabela nova nao nasce "Pos-reforma".
create or replace function public.reforma_marcar_tabela_nova() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  inicio date;
  ligada boolean;
begin
  select data_inicio, ativa into inicio, ligada from public.reforma_global where id = 1;
  if not coalesce(ligada, false) or inicio is null or current_date < inicio then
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

notify pgrst, 'reload schema';
