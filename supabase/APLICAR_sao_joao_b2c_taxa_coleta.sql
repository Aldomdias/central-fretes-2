-- São João Transportes (25088047000180): B2C passa a ter taxa de coleta (ctrc) de R$ 24 (12 + 12).
-- ATACADO continua em R$ 12.
--
--  1) Itajaí (4201) e Santa Maria (161) estão como "ATACADO+B2C": a origem atual vira só ATACADO (ctrc 12)
--     e é criada uma cópia B2C (rotas, cotacoes, taxas_especiais e generalidades iguais), com ctrc 24.
--  2) Gravataí (4202) B2C: ctrc 12 -> 24.
--
-- Rode tudo de uma vez no SQL Editor do Supabase. É uma transação só: se qualquer conferência falhar, nada é gravado.
-- No fim há um SELECT de conferência. Se o resultado não for o esperado, troque COMMIT por ROLLBACK.

begin;

-- Backup das linhas que serão alteradas (para desfazer, se precisar)
create table if not exists public.bkp_sao_joao_b2c_origens_20261130 as
  select * from public.origens
  where id in ('873199e1-1db8-4eff-88f3-fe938bbc604c','c475ab5b-16d6-4b5a-b67b-4fc5524b5e44','af2ac87a-b8b0-4540-8e87-671f3bd7e982');
create table if not exists public.bkp_sao_joao_b2c_generalidades_20261130 as
  select * from public.generalidades
  where origem_id in ('873199e1-1db8-4eff-88f3-fe938bbc604c','c475ab5b-16d6-4b5a-b67b-4fc5524b5e44','af2ac87a-b8b0-4540-8e87-671f3bd7e982');

-- Conferência de estado: as 3 origens precisam estar como no levantamento (senão aborta)
do $$
declare n int;
begin
  select count(*) into n from public.origens
   where (id = '873199e1-1db8-4eff-88f3-fe938bbc604c' and canal = 'ATACADO+B2C' and cidade = 'Itajaí')
      or (id = 'c475ab5b-16d6-4b5a-b67b-4fc5524b5e44' and canal = 'ATACADO+B2C' and cidade = 'Santa Maria')
      or (id = 'af2ac87a-b8b0-4540-8e87-671f3bd7e982' and canal = 'B2C'         and cidade = 'Gravataí');
  if n <> 3 then raise exception 'Origens não estão no estado esperado (achou %). Abortado.', n; end if;

  select count(*) into n from public.generalidades
   where origem_id in ('873199e1-1db8-4eff-88f3-fe938bbc604c','c475ab5b-16d6-4b5a-b67b-4fc5524b5e44','af2ac87a-b8b0-4540-8e87-671f3bd7e982')
     and ctrc = 12;
  if n <> 3 then raise exception 'ctrc não está em 12 nas 3 origens (achou %). Abortado.', n; end if;
end $$;

-- Mapa origem atual -> nova origem B2C
create temp table _map_b2c on commit drop as
select o.id as old_id, gen_random_uuid() as new_id
from public.origens o
where o.id in ('873199e1-1db8-4eff-88f3-fe938bbc604c','c475ab5b-16d6-4b5a-b67b-4fc5524b5e44');

-- 1) Nova origem B2C (cópia da origem atual)
insert into public.origens
  (id, transportadora_id, cidade, canal, status, validado, validado_em, validado_por,
   cnpj, cnpj_raiz, codigo_centro, hub, hub_cidades_emissao, hub_vigencia_inicio, hub_custo_transferencia_pct)
select m.new_id, o.transportadora_id, o.cidade, 'B2C', o.status, o.validado, o.validado_em, o.validado_por,
       o.cnpj, o.cnpj_raiz, o.codigo_centro, o.hub, o.hub_cidades_emissao, o.hub_vigencia_inicio, o.hub_custo_transferencia_pct
from public.origens o join _map_b2c m on m.old_id = o.id;

-- 2) Rotas (canal da rota passa a B2C na cópia, como já é na origem B2C de Gravataí)
insert into public.rotas
  (id, origem_id, payload, nome_rota, ibge_origem, ibge_destino, canal, prazo_entrega_dias, valor_minimo_frete,
   codigo_unidade, cep_inicial, cep_final, metodo_envio, inicio_vigencia, fim_vigencia, extra, grupo_tabela_alternativa)
select gen_random_uuid(), m.new_id, r.payload, r.nome_rota, r.ibge_origem, r.ibge_destino, 'B2C', r.prazo_entrega_dias, r.valor_minimo_frete,
       r.codigo_unidade, r.cep_inicial, r.cep_final, r.metodo_envio, r.inicio_vigencia, r.fim_vigencia, r.extra, r.grupo_tabela_alternativa
from public.rotas r join _map_b2c m on m.old_id = r.origem_id;

-- 3) Cotações (faixas de peso)
insert into public.cotacoes
  (id, origem_id, payload, rota, peso_min, peso_max, rs_kg, excesso, percentual, valor_fixo, extra, grupo_tabela_alternativa)
select gen_random_uuid(), m.new_id, c.payload, c.rota, c.peso_min, c.peso_max, c.rs_kg, c.excesso, c.percentual, c.valor_fixo, c.extra, c.grupo_tabela_alternativa
from public.cotacoes c join _map_b2c m on m.old_id = c.origem_id;

-- 4) Taxas especiais
insert into public.taxas_especiais
  (id, origem_id, payload, ibge_destino, tda, tdr, trt, suframa, outras, gris, gris_minimo, ad_val, ad_val_minimo, extra, taxas_extras, grupo_tabela_alternativa)
select gen_random_uuid(), m.new_id, t.payload, t.ibge_destino, t.tda, t.tdr, t.trt, t.suframa, t.outras, t.gris, t.gris_minimo, t.ad_val, t.ad_val_minimo, t.extra, t.taxas_extras, t.grupo_tabela_alternativa
from public.taxas_especiais t join _map_b2c m on m.old_id = t.origem_id;

-- 5) Generalidades da cópia B2C: iguais às da origem atual, mas com ctrc = 24
insert into public.generalidades
  (origem_id, payload, incide_icms, aliquota_icms, ad_valorem, ad_valorem_minimo, pedagio, gris, gris_minimo, tas, ctrc,
   cubagem, tipo_calculo, observacoes, frete_minimo, regra_calculo, taxa_emergencial, grupo_tabela_alternativa, vigencia_inicio, vigencia_fim)
select m.new_id, g.payload, g.incide_icms, g.aliquota_icms, g.ad_valorem, g.ad_valorem_minimo, g.pedagio, g.gris, g.gris_minimo, g.tas, 24,
       g.cubagem, g.tipo_calculo, g.observacoes, g.frete_minimo, g.regra_calculo, g.taxa_emergencial, g.grupo_tabela_alternativa, g.vigencia_inicio, g.vigencia_fim
from public.generalidades g join _map_b2c m on m.old_id = g.origem_id;

-- 6) Origem atual (Itajaí e Santa Maria) fica só ATACADO, ctrc segue 12
update public.origens set canal = 'ATACADO'
 where id in ('873199e1-1db8-4eff-88f3-fe938bbc604c','c475ab5b-16d6-4b5a-b67b-4fc5524b5e44');

-- 7) Gravataí B2C: ctrc 12 -> 24
update public.generalidades set ctrc = 24
 where origem_id = 'af2ac87a-b8b0-4540-8e87-671f3bd7e982' and ctrc = 12;

-- Conferência: esperado = 13 ATACADO + Itajaí/Santa Maria ATACADO (ctrc 12) e 3 B2C (ctrc 24); contagens iguais às do original
select o.cidade, o.canal, o.codigo_centro, g.ctrc,
       (select count(*) from public.rotas r where r.origem_id = o.id)           as rotas,
       (select count(*) from public.cotacoes c where c.origem_id = o.id)        as cotacoes,
       (select count(*) from public.taxas_especiais t where t.origem_id = o.id) as taxas_especiais
from public.origens o
join public.generalidades g on g.origem_id = o.id
where o.transportadora_id = '44e0a37c-624c-43ec-8de8-5b3ea321d37e'
order by o.canal, o.cidade;

commit;  -- se a conferência acima não estiver certa, troque por: rollback;
