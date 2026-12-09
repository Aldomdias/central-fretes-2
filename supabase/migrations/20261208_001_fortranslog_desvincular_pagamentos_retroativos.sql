-- Correcao: faturas FORTRANSLOG dez/2026 vinculadas a pagamentos retroativos
--
-- Causa: a transportadora zerou a numeracao dos documentos e reutilizou os mesmos
-- numeros (85-97) em dezembro/2026. O sistema casou esses numeros com pagamentos
-- antigos (mar/2026 ate out/2023), gerando PAGA_COM_DIVERGENCIA incorretamente.
--
-- A nova regra em auditoriaFretesDomain.js (commit a9e9219) bloqueia isso na proxima
-- importacao. Esta migration corrige os 10 registros ja gravados no banco.
--
-- Faturas afetadas (emissao 01/12/2026, CNPJ 37502693000120):
--   85 (pgto 16/03/2026), 86 (pgto 16/03/2026), 88 (pgto 16/03/2026),
--   91 (pgto 13/04/2026), 92 (pgto 14/04/2026), 93 (pgto 11/05/2026),
--   94 (pgto 11/05/2026), 95 (pgto 11/05/2026), 96 (pgto 20/10/2023),
--   97 (pgto 15/06/2026)

-- 1. Verificacao: quantas faturas serao corrigidas
SELECT
  f.id,
  f.numero_fatura,
  f.status,
  f.data_vencimento,
  f.data_pagamento AS data_pagamento_errada,
  f.valor_pago,
  fp.id AS pagamento_id,
  fp.resultado AS resultado_pagamento,
  fp.data_pagamento AS data_pagamento_fp
FROM faturas f
LEFT JOIN financeiro_pagamentos fp ON fp.fatura_id = f.id
WHERE f.cnpj_transportadora = '37502693000120'
  AND f.status = 'PAGA_COM_DIVERGENCIA'
  AND f.numero_fatura IN ('85','86','88','91','92','93','94','95','96','97')
  AND f.data_emissao >= '2026-12-01';

-- 2. Desvincular pagamentos retroativos:
--    seta fatura_id = NULL para que o pagamento fique disponivel como nao localizado
--    e nao seja reaplicado no proximo carregamento da pagina.
UPDATE financeiro_pagamentos
SET fatura_id = NULL
WHERE fatura_id IN (
  SELECT id FROM faturas
  WHERE cnpj_transportadora = '37502693000120'
    AND status = 'PAGA_COM_DIVERGENCIA'
    AND numero_fatura IN ('85','86','88','91','92','93','94','95','96','97')
    AND data_emissao >= '2026-12-01'
);

-- 3. Reverter faturas para ENVIADA_AO_FINANCEIRO (todas tem partida SAP e lancamento),
--    limpando os campos de pagamento preenchidos erroneamente.
UPDATE faturas
SET status        = 'ENVIADA_AO_FINANCEIRO',
    valor_pago    = NULL,
    data_pagamento = NULL
WHERE cnpj_transportadora = '37502693000120'
  AND status = 'PAGA_COM_DIVERGENCIA'
  AND numero_fatura IN ('85','86','88','91','92','93','94','95','96','97')
  AND data_emissao >= '2026-12-01';
