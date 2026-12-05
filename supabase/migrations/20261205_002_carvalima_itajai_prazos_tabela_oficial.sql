-- Atualiza prazo_entrega_dias das rotas CARVALIMA Itajaí a partir da tabela oficial (Black Friday 2026).
-- Fonte: tabelas-black-corrigidas-2026-11-26/tabela-black-b2c-itajai-carvalima-transportes-rotas-verum.xlsx
-- Origem Carvalima Itajaí: 9326c322-bd99-48b5-873b-a430604174ea
-- 241 municípios, 16 prazos distintos (4 a 25 dias)

-- 4 dias (3 municípios)
update public.rotas set prazo_entrega_dias = 4 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('5007695', '5000708', '5005608');

-- 5 dias (20 municípios)
update public.rotas set prazo_entrega_dias = 5 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('5003306', '5006002', '5002951', '5000609', '5006200', '5007109', '5007208', '5006309', '5007901', '5002704', '5007935', '5003207', '5000203', '5006606', '5002100', '5005004', '5005707', '5002605', '5002209', '5007406');

-- 6 dias (5 municípios)
update public.rotas set prazo_entrega_dias = 6 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('5002407', '5003702', '5108402', '5103403', '5008305');

-- 7 dias (50 municípios)
update public.rotas set prazo_entrega_dias = 7 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('5100250', '5101803', '5101258', '5107925', '5107305', '5105622', '5100201', '5106224', '5102678', '5105903', '5101704', '1100114', '5105101', '5106240', '5108055', '5106257', '5105606', '5107958', '5104104', '5106422', '1100023', '5107065', '5103304', '5104807', '5108006', '1100122', '5107040', '5102686', '5103502', '5103205', '5100409', '5106752', '5103858', '5100300', '5105150', '1100155', '5102702', '5102637', '5100607', '5107180', '5107875', '5107602', '5106182', '5106307', '5107107', '5104526', '5102504', '5101902', '5106828', '5101308');

-- 8 dias (10 municípios)
update public.rotas set prazo_entrega_dias = 8 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('5108600', '5105176', '1100049', '5004700', '1100288', '1200401', '5100359', '5108501', '1100189', '5103353');

-- 9 dias (3 municípios)
update public.rotas set prazo_entrega_dias = 9 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('5005400', '5108956', '5106232');

-- 10 dias (6 municípios)
update public.rotas set prazo_entrega_dias = 10 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('1100106', '1505031', '5101407', '5105259', '5107909', '5103254');

-- 11 dias (12 municípios)
update public.rotas set prazo_entrega_dias = 11 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('1506195', '1504208', '1508050', '1503606', '1505536', '1507953', '1506708', '1506807', '1502939', '1500602', '1505502', '1504703');

-- 12 dias (22 municípios)
update public.rotas set prazo_entrega_dias = 12 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('1508407', '1500800', '1503093', '1505486', '1505064', '1501402', '1508100', '1501576', '1502400', '1501782', '1500859', '1506187', '1504422', '1500131', '1504604', '1506138', '1501501', '1501303', '1503309', '1504976', '1506500', '1508126');

-- 13 dias (40 municípios)
update public.rotas set prazo_entrega_dias = 13 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('1503705', '1501600', '1507979', '1508084', '1508159', '1501725', '1502152', '1503457', '1505106', '1500404', '1504455', '1503044', '1506161', '1501907', '1507755', '1507151', '1507508', '1502772', '1505304', '1502707', '1500107', '1500958', '1507300', '1500206', '1504802', '1507458', '1502756', '1502954', '1506302', '1505437', '1100205', '1507607', '1506005', '1502103', '1505551', '1501204', '1100304', '1503002', '1504059', '1505635');

-- 14 dias (26 municípios)
update public.rotas set prazo_entrega_dias = 14 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('1507201', '1504901', '1500909', '1506609', '1507904', '1501006', '1505700', '1501709', '1502608', '1500701', '1502806', '1504000', '1501451', '1500347', '1501808', '1502004', '1506401', '1505205', '1505809', '1507706', '1504505', '1503903', '1501253', '1501105', '1505650', '1502202');

-- 15 dias (8 municípios)
update public.rotas set prazo_entrega_dias = 15 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('1502301', '1507805', '1504752', '1508357', '1501758', '1503101', '1508001', '1505494');

-- 16 dias (33 municípios)
update public.rotas set prazo_entrega_dias = 16 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('1501956', '1505601', '1504109', '1504950', '1508035', '1506583', '1506112', '1507003', '1504307', '1505403', '1506351', '1502764', '1500305', '1503507', '1506104', '1507409', '1507961', '1506906', '1502905', '1502855', '1505007', '1507474', '1506203', '1507102', '1507466', '1503408', '1500503', '1506559', '1503077', '1508308', '1503200', '1504406', '1508209');

-- 18 dias (1 municípios)
update public.rotas set prazo_entrega_dias = 18 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('1503804');

-- 22 dias (1 municípios)
update public.rotas set prazo_entrega_dias = 22 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('1503754');

-- 25 dias (1 municípios)
update public.rotas set prazo_entrega_dias = 25 where origem_id = '9326c322-bd99-48b5-873b-a430604174ea' and ibge_destino in ('1505908');

