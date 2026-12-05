-- Controle de frete fracionado: alerta quando frete/NF ultrapassa o limiar em %.
-- Tabela de configuração (singleton) e tabela de alertas.

CREATE TABLE IF NOT EXISTS public.cte_alerta_percentual_config (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  limiar_percentual NUMERIC NOT NULL DEFAULT 10,
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  enviar_email BOOLEAN NOT NULL DEFAULT TRUE,
  emails TEXT NOT NULL DEFAULT '',
  atualizado_em TIMESTAMPTZ DEFAULT NOW(),
  atualizado_por TEXT
);

CREATE TABLE IF NOT EXISTS public.cte_alertas_percentual (
  id BIGSERIAL PRIMARY KEY,
  chave_cte TEXT NOT NULL UNIQUE,
  numero_cte TEXT,
  transportadora TEXT,
  tomador_servico TEXT,
  cnpj_transportadora TEXT,
  competencia TEXT,
  data_emissao DATE,
  valor_cte NUMERIC,
  valor_nf NUMERIC,
  percentual_frete NUMERIC,
  limiar_aplicado NUMERIC,
  canal TEXT,
  cidade_origem TEXT,
  uf_origem TEXT,
  cidade_destino TEXT,
  uf_destino TEXT,
  peso NUMERIC,
  arquivo_origem TEXT,
  status TEXT NOT NULL DEFAULT 'novo' CHECK (status IN ('novo', 'ok', 'anomalia')),
  observacao TEXT,
  analisado_por TEXT,
  analisado_em TIMESTAMPTZ,
  email_enviado_em TIMESTAMPTZ,
  criado_em TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.cte_alertas_percentual ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cte_alerta_percentual_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "anon_all_alertas_percentual"
  ON public.cte_alertas_percentual FOR ALL USING (true) WITH CHECK (true);

CREATE POLICY "anon_all_config_percentual"
  ON public.cte_alerta_percentual_config FOR ALL USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_alertas_percentual_canal
  ON public.cte_alertas_percentual (canal);

CREATE INDEX IF NOT EXISTS idx_alertas_percentual_uf_origem
  ON public.cte_alertas_percentual (uf_origem);

CREATE INDEX IF NOT EXISTS idx_alertas_percentual_transportadora
  ON public.cte_alertas_percentual (transportadora);

CREATE INDEX IF NOT EXISTS idx_alertas_percentual_status
  ON public.cte_alertas_percentual (status);

CREATE INDEX IF NOT EXISTS idx_alertas_percentual_percentual
  ON public.cte_alertas_percentual (percentual_frete DESC);
