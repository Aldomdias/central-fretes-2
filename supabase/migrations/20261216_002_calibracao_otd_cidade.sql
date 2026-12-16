-- =============================================================================
-- Calibrador OTD v2: cidade a cidade + fonte nfs_entregues_transporte (B2C)
-- =============================================================================

-- Adiciona colunas de cidade nas tabelas de configuração e histórico
ALTER TABLE prazo_calibracao_config
  ADD COLUMN IF NOT EXISTS cidade_origem TEXT,
  ADD COLUMN IF NOT EXISTS cidade_destino TEXT,
  ADD COLUMN IF NOT EXISTS cd_origem TEXT;

ALTER TABLE prazo_calibracao_historico
  ADD COLUMN IF NOT EXISTS cidade_origem TEXT,
  ADD COLUMN IF NOT EXISTS cidade_destino TEXT,
  ADD COLUMN IF NOT EXISTS cd_origem TEXT;

-- Recria o índice único incluindo cidade (mantém compatibilidade com uf como fallback)
DROP INDEX IF EXISTS idx_pch_unique;
CREATE UNIQUE INDEX idx_pch_unique
  ON prazo_calibracao_historico(
    transportadora,
    COALESCE(cidade_origem, COALESCE(uf_origem,'')),
    COALESCE(cidade_destino, COALESCE(uf_destino,'')),
    COALESCE(canal,''),
    data_referencia
  );

-- =============================================================================
-- RPC v2: usa nfs_entregues_transporte (B2C, atualizada diariamente pela equipe)
-- Granularidade: cidade a cidade (não UF)
-- Em trânsito sem baixa → usa CURRENT_DATE como data provisória de entrega
-- Inclui prazo_contratado_du (mediana do prazo prometido ao cliente)
-- =============================================================================
CREATE OR REPLACE FUNCTION rpc_prazo_calibracao_simular(
  p_transportadora  TEXT    DEFAULT NULL,
  p_cidade_origem   TEXT    DEFAULT NULL,
  p_cidade_destino  TEXT    DEFAULT NULL,
  p_canal           TEXT    DEFAULT 'B2C',  -- reservado p/ B2B futuro
  p_meta_otd        NUMERIC DEFAULT 95,
  p_janela_dias     INTEGER DEFAULT 30,
  p_amostra_minima  INTEGER DEFAULT 30
)
RETURNS TABLE (
  transportadora        TEXT,
  cd_origem             TEXT,
  cidade_origem         TEXT,
  cidade_destino        TEXT,
  uf_destino            TEXT,
  total_entregas        BIGINT,
  prazo_contratado_du   INTEGER,  -- mediana do prazo prometido (dias úteis)
  prazo_recomendado_du  INTEGER,  -- mínimo para atingir a meta OTD
  otd_com_recomendado   NUMERIC,
  otd_por_prazo         JSONB     -- [{du, qtd, no_prazo, otd_pct}]
)
LANGUAGE SQL
STABLE
SET search_path TO 'public'
AS $$
  WITH base AS (
    SELECT
      n.transportadora,
      n.cd_origem,
      n.cidade_origem,
      n.cidade_destino,
      n.uf_destino,
      -- Dias úteis reais: entregue = data_entrega; em trânsito = hoje (dado provisório)
      dias_uteis_entre(n.data_faturamento, COALESCE(n.data_entrega, CURRENT_DATE)) AS du,
      -- Prazo contratado: distância útil entre faturamento e data prometida ao cliente
      CASE WHEN n.prazo_cliente IS NOT NULL
        THEN dias_uteis_entre(n.data_faturamento, n.prazo_cliente)
        ELSE NULL
      END AS prazo_prometido_du
    FROM nfs_entregues_transporte n
    WHERE n.data_faturamento IS NOT NULL
      AND n.data_faturamento >= CURRENT_DATE - p_janela_dias
      AND (p_transportadora IS NULL OR n.transportadora ILIKE '%' || p_transportadora || '%')
      AND (p_cidade_origem  IS NULL OR n.cidade_origem  ILIKE '%' || p_cidade_origem  || '%')
      AND (p_cidade_destino IS NULL OR n.cidade_destino ILIKE '%' || p_cidade_destino || '%')
  ),
  contagem AS (
    SELECT transportadora, cd_origem, cidade_origem, cidade_destino, uf_destino, du, COUNT(*) AS qtd
    FROM base WHERE du >= 0
    GROUP BY transportadora, cd_origem, cidade_origem, cidade_destino, uf_destino, du
  ),
  rotas AS (
    SELECT transportadora, cd_origem, cidade_origem, cidade_destino, uf_destino,
           SUM(qtd) AS total
    FROM contagem
    GROUP BY transportadora, cd_origem, cidade_origem, cidade_destino, uf_destino
    HAVING SUM(qtd) >= p_amostra_minima
  ),
  prazo_contratado AS (
    -- Mediana do prazo prometido por rota (dias úteis)
    SELECT transportadora, cidade_origem, cidade_destino,
           PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY prazo_prometido_du)::integer AS prazo_contratado_du
    FROM base
    WHERE prazo_prometido_du IS NOT NULL AND prazo_prometido_du > 0
    GROUP BY transportadora, cidade_origem, cidade_destino
  ),
  acumulado AS (
    SELECT
      c.transportadora, c.cd_origem, c.cidade_origem, c.cidade_destino, c.uf_destino,
      c.du, c.qtd, r.total,
      SUM(c.qtd) OVER (
        PARTITION BY c.transportadora, c.cidade_origem, c.cidade_destino ORDER BY c.du
      ) AS no_prazo,
      ROUND(
        100.0 * SUM(c.qtd) OVER (
          PARTITION BY c.transportadora, c.cidade_origem, c.cidade_destino ORDER BY c.du
        ) / r.total,
      1) AS otd_pct
    FROM contagem c
    JOIN rotas r USING (transportadora, cd_origem, cidade_origem, cidade_destino, uf_destino)
  ),
  recomendado AS (
    SELECT DISTINCT ON (transportadora, cidade_origem, cidade_destino)
      transportadora, cd_origem, cidade_origem, cidade_destino, uf_destino, total,
      du AS prazo_recomendado_du, otd_pct AS otd_com_recomendado
    FROM acumulado WHERE otd_pct >= p_meta_otd
    ORDER BY transportadora, cidade_origem, cidade_destino, du
  ),
  detalhes AS (
    SELECT transportadora, cidade_origem, cidade_destino,
      jsonb_agg(
        jsonb_build_object('du',du,'qtd',qtd,'no_prazo',no_prazo,'otd_pct',otd_pct)
        ORDER BY du
      ) AS otd_por_prazo
    FROM acumulado
    GROUP BY transportadora, cidade_origem, cidade_destino
  )
  SELECT
    r.transportadora, r.cd_origem, r.cidade_origem, r.cidade_destino, r.uf_destino,
    r.total AS total_entregas,
    pc.prazo_contratado_du,
    r.prazo_recomendado_du,
    r.otd_com_recomendado,
    d.otd_por_prazo
  FROM recomendado r
  LEFT JOIN prazo_contratado pc USING (transportadora, cidade_origem, cidade_destino)
  JOIN detalhes d USING (transportadora, cidade_origem, cidade_destino)
  ORDER BY r.transportadora, r.cidade_origem, r.cidade_destino;
$$;
