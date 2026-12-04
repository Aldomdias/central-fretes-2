-- Equivalência de IBGE para CARVALIMA: CD de Itajaí/SC.
-- O CD está fisicamente em Navegantes/SC (IBGE 4211306), mas os CT-es chegam
-- com ibge_origem = 4208203 (Itajaí). Sem isso o motor não casa a origem e os
-- CT-es ficam SEM_ORIGEM — especialmente devoluções de PA/MS/RO → Itajaí.
-- Detectado na auditoria da fatura 3447929 (10 CT-es sem cálculo, 8 devoluções).

insert into public.origem_equivalencias
  (transportadora, transportadora_norm,
   origem_tabela,  origem_tabela_norm,
   origem_cte,     origem_cte_norm,
   uf, ibge_cte, ibge_tabela)
values
  ('CARVALIMA TRANSPORTES', 'carvalima',
   'Itajai',               'itajai',
   'Itajai',               'itajai',
   'SC', '4208203', '4211306')
on conflict (transportadora_norm, origem_tabela_norm, origem_cte_norm) do update
  set ibge_cte    = excluded.ibge_cte,
      ibge_tabela = excluded.ibge_tabela,
      uf          = excluded.uf,
      updated_at  = now();
