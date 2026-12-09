-- Correcao geral: documento gerado antes da emissao da fatura nao pode ser vinculado.
--
-- Regra: um pagamento ou partida SAP com data anterior a data_emissao da fatura e
-- impossivel — nao existia quando a fatura foi emitida. Isso acontece quando a
-- transportadora zera a numeracao dos documentos e o sistema casa o numero antigo.
--
-- Cobertura: todas as transportadoras, qualquer status.

-- ============================================================
-- PASSO 1 — Verificar pagamentos a desvincular
-- ============================================================
SELECT
  f.transportadora,
  f.numero_fatura,
  f.status,
  f.data_emissao,
  fp.data_pagamento,
  (f.data_emissao::date - fp.data_pagamento::date) AS dias_antes_emissao,
  fp.id AS pagamento_id
FROM financeiro_pagamentos fp
JOIN faturas f ON f.id = fp.fatura_id
WHERE f.data_emissao IS NOT NULL
  AND fp.data_pagamento IS NOT NULL
  AND fp.data_pagamento < f.data_emissao
ORDER BY f.transportadora, f.numero_fatura;

-- ============================================================
-- PASSO 2 — Verificar faturas com link ERP anterior a emissao
-- ============================================================
SELECT
  transportadora,
  numero_fatura,
  status,
  data_emissao,
  data_envio_erp,
  partida,
  (data_emissao::date - data_envio_erp::date) AS dias_antes_emissao
FROM faturas
WHERE data_emissao IS NOT NULL
  AND data_envio_erp IS NOT NULL
  AND data_envio_erp < data_emissao
  AND status IN ('PAGA','PAGA_COM_DIVERGENCIA','ENVIADA_AO_FINANCEIRO','RECEBIDA')
ORDER BY transportadora, numero_fatura;

-- ============================================================
-- PASSO 3 — Desvincular pagamentos com data anterior a emissao
-- ============================================================
UPDATE financeiro_pagamentos
SET fatura_id = NULL
WHERE id IN (
  SELECT fp.id
  FROM financeiro_pagamentos fp
  JOIN faturas f ON f.id = fp.fatura_id
  WHERE f.data_emissao IS NOT NULL
    AND fp.data_pagamento IS NOT NULL
    AND fp.data_pagamento < f.data_emissao
);

-- ============================================================
-- PASSO 4 — Limpar link ERP incorreto e reverter status
--           Margem de 15 dias para lag legítimo de processamento
--           (ex.: CIT EXPRESS envia ao ERP dias antes do sistema
--           registrar a data_emissao). Acima de 15 dias e vínculo
--           de outro período (transportadora zerou numeração).
-- ============================================================
UPDATE faturas
SET status                = 'RECEBIDA',
    partida               = NULL,
    lancamento_financeiro = NULL,
    data_envio_erp        = NULL,
    enviado_por           = NULL,
    valor_pago            = NULL,
    data_pagamento        = NULL
WHERE data_emissao IS NOT NULL
  AND data_envio_erp IS NOT NULL
  AND data_envio_erp < (data_emissao::date - interval '15 days')
  AND status IN ('PAGA','PAGA_COM_DIVERGENCIA','ENVIADA_AO_FINANCEIRO','RECEBIDA');

-- ============================================================
-- PASSO 5 — Reverter faturas cujos pagamentos foram todos
--           desvinculados no passo 3 (e ainda estao como PAGA*)
-- ============================================================
UPDATE faturas
SET status        = 'ENVIADA_AO_FINANCEIRO',
    valor_pago    = NULL,
    data_pagamento = NULL
WHERE status IN ('PAGA','PAGA_COM_DIVERGENCIA')
  AND partida IS NOT NULL
  AND id NOT IN (
    SELECT DISTINCT fatura_id FROM financeiro_pagamentos WHERE fatura_id IS NOT NULL
  );
