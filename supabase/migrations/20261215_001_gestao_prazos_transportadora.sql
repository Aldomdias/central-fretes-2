-- Regras de prazo próprias (para análise de desempenho com prazos corretos)
CREATE TABLE IF NOT EXISTS prazo_transportadora_regra (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transportadora text NOT NULL,
  nome_cd text NOT NULL,                   -- nome amigável do CD (Jaboatão, Serra, etc.)
  uf_origem text,                          -- NULL = todas as origens
  uf_destino text,                         -- NULL = todos os destinos
  prazo_base_dias integer NOT NULL DEFAULT 1,
  dias_expedicao integer NOT NULL DEFAULT 1,
  acrescimo_apos_almoco boolean NOT NULL DEFAULT false,
  dias_adicionais integer NOT NULL DEFAULT 0,
  vigencia_inicio date,
  vigencia_fim date,
  descricao text,
  ativo boolean NOT NULL DEFAULT true,
  criado_por text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prazo_regra_transportadora ON prazo_transportadora_regra (transportadora);
CREATE INDEX IF NOT EXISTS idx_prazo_regra_uf_origem ON prazo_transportadora_regra (uf_origem);

-- Solicitações de alteração de prazo (workflow transportadora → AMD → Verum)
CREATE TABLE IF NOT EXISTS prazo_solicitacao_alteracao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  protocolo text UNIQUE NOT NULL,          -- ex: PSA-2026-001
  transportadora text NOT NULL,
  canal text,                              -- B2C, ATACADO ou NULL = ambos
  status text NOT NULL DEFAULT 'PENDENTE', -- PENDENTE, EM_ANALISE, APROVADO, REJEITADO, APLICADO
  tipo text NOT NULL DEFAULT 'ALTERACAO',  -- ALTERACAO, NOVO
  descricao text,
  observacao_transportadora text,
  observacao_interna text,
  solicitado_por text,
  solicitado_em timestamptz NOT NULL DEFAULT now(),
  analisado_por text,
  analisado_em timestamptz,
  aprovado_por text,
  aprovado_em timestamptz,
  aplicado_por text,
  aplicado_em timestamptz,
  verum_arquivo_nome text,                 -- nome do arquivo gerado para o Verum
  amd_protocolo text,                      -- protocolo gerado na Central de Solicitações
  total_itens integer NOT NULL DEFAULT 0,
  total_alteracoes integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prazo_solicitacao_transportadora ON prazo_solicitacao_alteracao (transportadora);
CREATE INDEX IF NOT EXISTS idx_prazo_solicitacao_status ON prazo_solicitacao_alteracao (status);

-- Itens individuais de cada solicitação (uma linha = uma rota com prazo proposto)
CREATE TABLE IF NOT EXISTS prazo_solicitacao_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  solicitacao_id uuid NOT NULL REFERENCES prazo_solicitacao_alteracao (id) ON DELETE CASCADE,
  transportadora text NOT NULL,
  canal text,
  uf_origem text,
  cidade_origem text,
  uf_destino text,
  cidade_destino text,
  prazo_atual integer,                     -- prazo registrado hoje no sistema
  prazo_proposto integer NOT NULL,         -- prazo que a transportadora quer
  motivo text,
  status_item text NOT NULL DEFAULT 'PENDENTE', -- PENDENTE, APROVADO, REJEITADO, PARCIAL
  observacao_revisao text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prazo_item_solicitacao ON prazo_solicitacao_item (solicitacao_id);
CREATE INDEX IF NOT EXISTS idx_prazo_item_transportadora ON prazo_solicitacao_item (transportadora);

-- Histórico de alterações de prazo (rastreabilidade)
CREATE TABLE IF NOT EXISTS prazo_historico_alteracao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  solicitacao_id uuid REFERENCES prazo_solicitacao_alteracao (id),
  transportadora text NOT NULL,
  canal text,
  uf_origem text,
  cidade_origem text,
  uf_destino text,
  cidade_destino text,
  prazo_anterior integer,
  prazo_novo integer,
  alterado_por text,
  alterado_em timestamptz NOT NULL DEFAULT now(),
  motivo text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prazo_historico_transportadora ON prazo_historico_alteracao (transportadora);

-- Função para gerar protocolo automático
CREATE OR REPLACE FUNCTION gerar_protocolo_prazo_solicitacao()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  seq integer;
BEGIN
  SELECT COALESCE(MAX(CAST(SPLIT_PART(protocolo, '-', 3) AS integer)), 0) + 1
  INTO seq
  FROM prazo_solicitacao_alteracao
  WHERE protocolo LIKE 'PSA-' || EXTRACT(YEAR FROM now()) || '-%';

  NEW.protocolo := 'PSA-' || EXTRACT(YEAR FROM now()) || '-' || LPAD(seq::text, 3, '0');
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_protocolo_prazo_solicitacao
  BEFORE INSERT ON prazo_solicitacao_alteracao
  FOR EACH ROW
  WHEN (NEW.protocolo = 'PSA-2026-001' OR NEW.protocolo IS NULL)
  EXECUTE FUNCTION gerar_protocolo_prazo_solicitacao();

-- RLS
ALTER TABLE prazo_transportadora_regra ENABLE ROW LEVEL SECURITY;
ALTER TABLE prazo_solicitacao_alteracao ENABLE ROW LEVEL SECURITY;
ALTER TABLE prazo_solicitacao_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE prazo_historico_alteracao ENABLE ROW LEVEL SECURITY;

CREATE POLICY "acesso_autenticado" ON prazo_transportadora_regra FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "acesso_autenticado" ON prazo_solicitacao_alteracao FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "acesso_autenticado" ON prazo_solicitacao_item FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "acesso_autenticado" ON prazo_historico_alteracao FOR ALL USING (auth.role() = 'authenticated');
