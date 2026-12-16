-- =============================================================================
-- Calibrador de Prazo por OTD (B2C)
-- Calcula o prazo mínimo em dias úteis que garante a meta de OTD configurada.
-- Roda diariamente via robô; resultado alimenta o envio ao Verum.
-- =============================================================================

-- ── Função: dias úteis entre duas datas (seg–sex, sem feriados) ──────────────
-- Conta dias de trabalho de (p_inicio+1) até p_fim inclusive.
-- Ex: seg→ter = 1 du; sex→seg = 1 du; sex→seg = 1 du
CREATE OR REPLACE FUNCTION dias_uteis_entre(p_inicio DATE, p_fim DATE)
RETURNS INTEGER
LANGUAGE SQL
IMMUTABLE
AS $$
  SELECT COALESCE(
    (SELECT COUNT(*)::integer
     FROM generate_series(p_inicio + 1, p_fim, '1 day'::interval) d
     WHERE EXTRACT(DOW FROM d) NOT IN (0, 6)),
    0
  )
$$;

-- ── Configuração: uma linha por rota a calibrar ──────────────────────────────
CREATE TABLE IF NOT EXISTS prazo_calibracao_config (
  id              UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
  transportadora  TEXT    NOT NULL,
  uf_origem       TEXT,                       -- NULL = todas as origens
  uf_destino      TEXT,                       -- NULL = todos os destinos
  canal           TEXT    NOT NULL DEFAULT 'B2C',
  meta_otd_pct    NUMERIC NOT NULL DEFAULT 95,
  janela_dias     INTEGER NOT NULL DEFAULT 30, -- janela de lookback em dias
  amostra_minima  INTEGER NOT NULL DEFAULT 30, -- mínimo de entregas para calibrar
  teto_dias_uteis INTEGER,                    -- teto fixo em du (substitui teto_fator se preenchido)
  piso_dias_uteis INTEGER NOT NULL DEFAULT 1,
  ativo           BOOLEAN NOT NULL DEFAULT TRUE,
  criado_por      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pcc_transportadora ON prazo_calibracao_config(transportadora);

-- ── Histórico: snapshot diário do resultado de cada rota ────────────────────
CREATE TABLE IF NOT EXISTS prazo_calibracao_historico (
  id                      UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
  config_id               UUID    REFERENCES prazo_calibracao_config(id),
  transportadora          TEXT    NOT NULL,
  uf_origem               TEXT,
  uf_destino              TEXT,
  canal                   TEXT,
  data_referencia         DATE    NOT NULL DEFAULT CURRENT_DATE,
  entregas_consideradas   INTEGER,
  prazo_recomendado_du    INTEGER,            -- dias úteis recomendados
  otd_com_recomendado     NUMERIC,            -- OTD% que o prazo recomendado atinge
  prazo_contratado_du     INTEGER,            -- prazo da tabela negociada (referência)
  acao                    TEXT,               -- REDUZIR / MANTER / AUMENTAR / SEM_DADOS / TETO
  enviado_verum           BOOLEAN NOT NULL DEFAULT FALSE,
  enviado_em              TIMESTAMPTZ,
  payload_verum           JSONB,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- UNIQUE com COALESCE precisa ser índice (não constraint de tabela)
CREATE UNIQUE INDEX IF NOT EXISTS idx_pch_unique
  ON prazo_calibracao_historico(transportadora, COALESCE(uf_origem,''), COALESCE(uf_destino,''), canal, data_referencia);

CREATE INDEX IF NOT EXISTS idx_pch_data ON prazo_calibracao_historico(data_referencia DESC);
CREATE INDEX IF NOT EXISTS idx_pch_transp ON prazo_calibracao_historico(transportadora);

-- ── RPC principal: simula calibração para qualquer filtro ────────────────────
-- Retorna por rota: prazo mínimo em du que atinge a meta OTD + tabela completa.
CREATE OR REPLACE FUNCTION rpc_prazo_calibracao_simular(
  p_transportadora TEXT    DEFAULT NULL,
  p_uf_origem      TEXT    DEFAULT NULL,
  p_uf_destino     TEXT    DEFAULT NULL,
  p_canal          TEXT    DEFAULT 'B2C',
  p_meta_otd       NUMERIC DEFAULT 95,
  p_janela_dias    INTEGER DEFAULT 30,
  p_amostra_minima INTEGER DEFAULT 30
)
RETURNS TABLE (
  transportadora        TEXT,
  uf_origem             TEXT,
  uf_destino            TEXT,
  total_entregas        BIGINT,
  prazo_recomendado_du  INTEGER,
  otd_com_recomendado   NUMERIC,
  otd_por_prazo         JSONB   -- [{du, qtd, no_prazo, otd_pct}]
)
LANGUAGE SQL
STABLE
SET search_path TO 'public'
AS $$
  WITH base AS (
    SELECT
      tr.transportadora,
      NULLIF(TRIM(COALESCE(tr.uf_origem,'')), '') AS uf_origem,
      NULLIF(TRIM(COALESCE(tr.uf_destino,'')), '') AS uf_destino,
      -- Se entregue: usa data real; se ainda em trânsito: usa CURRENT_DATE.
      -- Isso evita inflação do OTD — pacotes atrasados sem baixa contam como atrasados.
      dias_uteis_entre(
        tr.data_transporte::date,
        COALESCE(tr.data_entrega::date, CURRENT_DATE)
      ) AS du,
      tr.data_entrega IS NOT NULL AS entregue
    FROM tracking_rows tr
    WHERE tr.data_transporte IS NOT NULL
      AND tr.data_transporte::date >= CURRENT_DATE - p_janela_dias
      -- Exclui cancelados e devolvidos (não são entregas válidas)
      AND UPPER(COALESCE(tr.status_pedido,'')) NOT LIKE '%CAN%'
      AND UPPER(COALESCE(tr.status_pedido,'')) NOT LIKE '%DEV%'
      AND (p_transportadora IS NULL OR tr.transportadora ILIKE '%' || p_transportadora || '%')
      AND (p_uf_origem      IS NULL OR tr.uf_origem = p_uf_origem)
      AND (p_uf_destino     IS NULL OR tr.uf_destino = p_uf_destino)
      AND (p_canal          IS NULL OR tr.canal ILIKE '%' || p_canal || '%')
  ),
  contagem AS (
    SELECT transportadora, uf_origem, uf_destino, du, COUNT(*) AS qtd
    FROM base
    WHERE du >= 0
    GROUP BY transportadora, uf_origem, uf_destino, du
  ),
  rotas AS (
    SELECT transportadora, uf_origem, uf_destino, SUM(qtd) AS total
    FROM contagem
    GROUP BY transportadora, uf_origem, uf_destino
    HAVING SUM(qtd) >= p_amostra_minima
  ),
  acumulado AS (
    SELECT
      c.transportadora, c.uf_origem, c.uf_destino,
      c.du, c.qtd, r.total,
      SUM(c.qtd) OVER (
        PARTITION BY c.transportadora, c.uf_origem, c.uf_destino
        ORDER BY c.du
      ) AS no_prazo,
      ROUND(
        100.0 * SUM(c.qtd) OVER (
          PARTITION BY c.transportadora, c.uf_origem, c.uf_destino
          ORDER BY c.du
        ) / r.total,
      1) AS otd_pct
    FROM contagem c
    JOIN rotas r USING (transportadora, uf_origem, uf_destino)
  ),
  recomendado AS (
    -- primeiro prazo (mínimo) que atinge a meta
    SELECT DISTINCT ON (transportadora, uf_origem, uf_destino)
      transportadora, uf_origem, uf_destino, total,
      du  AS prazo_recomendado_du,
      otd_pct AS otd_com_recomendado
    FROM acumulado
    WHERE otd_pct >= p_meta_otd
    ORDER BY transportadora, uf_origem, uf_destino, du
  ),
  detalhes AS (
    SELECT
      transportadora, uf_origem, uf_destino,
      jsonb_agg(
        jsonb_build_object('du', du, 'qtd', qtd, 'no_prazo', no_prazo, 'otd_pct', otd_pct)
        ORDER BY du
      ) AS otd_por_prazo
    FROM acumulado
    GROUP BY transportadora, uf_origem, uf_destino
  )
  SELECT
    r.transportadora, r.uf_origem, r.uf_destino,
    r.total AS total_entregas,
    r.prazo_recomendado_du,
    r.otd_com_recomendado,
    d.otd_por_prazo
  FROM recomendado r
  JOIN detalhes d USING (transportadora, uf_origem, uf_destino)
  ORDER BY r.transportadora, r.uf_origem, r.uf_destino;
$$;

-- RLS: leitura pública (anon key), escrita só autenticado
ALTER TABLE prazo_calibracao_config    ENABLE ROW LEVEL SECURITY;
ALTER TABLE prazo_calibracao_historico ENABLE ROW LEVEL SECURITY;

CREATE POLICY "anon_read_config"    ON prazo_calibracao_config    FOR SELECT USING (true);
CREATE POLICY "anon_read_historico" ON prazo_calibracao_historico FOR SELECT USING (true);
CREATE POLICY "auth_write_config"   ON prazo_calibracao_config    FOR ALL USING (true);
CREATE POLICY "auth_write_historico"ON prazo_calibracao_historico FOR ALL USING (true);
