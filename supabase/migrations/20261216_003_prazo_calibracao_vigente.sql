-- =============================================================================
-- Tabela de prazos calibrados vigentes (separada das tabelas oficiais)
-- O robô diário escreve aqui; quando a API Verum estiver pronta, lê e envia.
-- As tabelas oficiais (tabelas_negociacao_itens) nunca são tocadas.
-- =============================================================================

CREATE TABLE IF NOT EXISTS prazo_calibracao_vigente (
  id                    UUID    PRIMARY KEY DEFAULT gen_random_uuid(),

  -- Vínculo com a rota oficial (obrigatório: só atualiza quem já existe na tabela)
  -- O robô NUNCA cria rota nova no Verum — apenas atualiza o prazo de rotas existentes.
  tabela_id             UUID    REFERENCES tabelas_negociacao(id),
  item_id               UUID    REFERENCES tabelas_negociacao_itens(id),

  -- Identificação da rota (B2C)
  transportadora        TEXT    NOT NULL,
  cd_origem             TEXT,
  cidade_origem         TEXT    NOT NULL,
  cidade_destino        TEXT    NOT NULL,
  uf_destino            TEXT,
  canal                 TEXT    NOT NULL DEFAULT 'B2C',

  -- Prazos
  prazo_oficial_du      INTEGER,            -- mediana do prazo_cliente da rota (referência)
  prazo_calibrado_du    INTEGER,            -- calculado pelo robô para atingir a meta OTD
  meta_otd_pct          NUMERIC NOT NULL DEFAULT 95,
  otd_com_calibrado     NUMERIC,            -- OTD% que o prazo calibrado atinge
  total_entregas        INTEGER,
  janela_dias           INTEGER,

  -- Controle de envio ao Verum
  status                TEXT    NOT NULL DEFAULT 'PENDENTE_VERUM',
  -- PENDENTE_VERUM  → calculado, aguardando envio
  -- ENVIADO_VERUM   → enviado com sucesso (só o prazo — rota intocada)
  -- ERRO_VERUM      → falha no envio (ver log_envio)
  -- SEM_ROTA        → não encontrou a rota na tabela negociada (não envia)
  -- MANUAL          → prazo definido manualmente (robô não sobrescreve)
  enviado_verum         BOOLEAN NOT NULL DEFAULT FALSE,
  enviado_em            TIMESTAMPTZ,
  payload_verum         JSONB,
  log_envio             TEXT,

  -- Auditoria
  data_referencia       DATE    NOT NULL DEFAULT CURRENT_DATE,
  gerado_por            TEXT    NOT NULL DEFAULT 'ROBO',   -- ROBO | MANUAL
  aprovado_por          TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (transportadora, cidade_origem, cidade_destino, canal)
);

CREATE INDEX IF NOT EXISTS idx_pcv_transp  ON prazo_calibracao_vigente(transportadora);
CREATE INDEX IF NOT EXISTS idx_pcv_status  ON prazo_calibracao_vigente(status);
CREATE INDEX IF NOT EXISTS idx_pcv_data    ON prazo_calibracao_vigente(data_referencia DESC);

-- RLS
ALTER TABLE prazo_calibracao_vigente ENABLE ROW LEVEL SECURITY;
CREATE POLICY "anon_read_vigente"  ON prazo_calibracao_vigente FOR SELECT USING (true);
CREATE POLICY "auth_write_vigente" ON prazo_calibracao_vigente FOR ALL    USING (true);

-- Trigger: atualiza updated_at automaticamente
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$;

CREATE OR REPLACE TRIGGER trg_pcv_updated_at
  BEFORE UPDATE ON prazo_calibracao_vigente
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
