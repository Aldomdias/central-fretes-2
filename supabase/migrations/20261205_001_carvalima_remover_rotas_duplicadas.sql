-- Remove rotas duplicadas da CARVALIMA Itajaí detectadas na comparação com a tabela oficial.
-- Dois municípios do Pará estavam cadastrados em dois grupos de rota simultaneamente.
--
-- IBGE 1500602 (Altamira/PA): tinha PA-INT1 e PA-POLO → correto é PA-INT1
-- IBGE 1508001 (Uruará/PA):   tinha PA-INT1 e PA-INT2 → correto é PA-INT1
--   (confirmado pelo IBGE 1502756 da mesma cotação NORDESTE PARAENSE 0076, que é PA-INT1)

delete from public.rotas
where id in (
  'b2c3c8b5-bdee-4b79-ba3b-fbf32f581043',  -- PA-POLO  / 1500602 Altamira/PA  (errado)
  'b5300157-320b-445a-8334-e0300163a70e'   -- PA-INT2  / 1508001 Uruará/PA    (errado)
);
