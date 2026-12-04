-- Adiciona Rosário Oeste/MT (ibge 5107701) na rota MTP da CARVALIMA Itajaí
-- CT-e 96794 da fatura 3447929 tem destino Rosário Oeste/MT mas a cidade não
-- constava no cadastro de rotas da CARVALIMA (MTP cobre MT interior, mas faltava este IBGE).
insert into public.rotas
  (origem_id, nome_rota, ibge_origem, ibge_destino, canal,
   prazo_entrega_dias, valor_minimo_frete, inicio_vigencia,
   codigo_unidade, cep_inicial, cep_final, metodo_envio, extra, payload)
values
  ('9326c322-bd99-48b5-873b-a430604174ea', 'MTP', '4211306', '5107701', 'B2C',
   999, 0, '2026-08-19',
   '', '', '', '',
   '{"ufOrigem":"SC","ufDestino":"MT","cidadeOrigem":"Itajai","cidadeDestino":"Rosario Oeste","origemNegociacao":true}'::jsonb,
   '{}'::jsonb)
on conflict do nothing;
