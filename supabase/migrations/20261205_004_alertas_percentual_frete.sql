-- Controle de frete fracionado: alerta quando frete/NF ultrapassa o limiar em %.
-- Config por canal (cada canal tem seu próprio limiar e lista de e-mails).
-- Tabela de exclusões (transportadoras ignoradas, por canal ou globalmente).

-- Config por canal: cada linha = um canal monitorado (ATACADO, B2C, etc.)
-- Canais sem linha ativa (ex.: "A DEFINIR") não geram alertas.
CREATE TABLE IF NOT EXISTS public.cte_alerta_percentual_config (
  id BIGSERIAL PRIMARY KEY,
  canal TEXT NOT NULL UNIQUE,
  limiar_percentual NUMERIC NOT NULL DEFAULT 10,
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  enviar_email BOOLEAN NOT NULL DEFAULT TRUE,
  emails TEXT NOT NULL DEFAULT '',
  atualizado_em TIMESTAMPTZ DEFAULT NOW(),
  atualizado_por TEXT
);

-- Seed padrão: ATACADO e B2C já criados com limiar 10%
INSERT INTO public.cte_alerta_percentual_config (canal) VALUES ('ATACADO'), ('B2C')
ON CONFLICT (canal) DO NOTHING;

-- Transportadoras excluídas dos alertas de % da NF.
-- canal NULL = excluída de todos os canais; canal preenchido = excluída só daquele.
CREATE TABLE IF NOT EXISTS public.cte_alerta_percentual_excluidos (
  id BIGSERIAL PRIMARY KEY,
  transportadora TEXT NOT NULL,
  canal TEXT,
  motivo TEXT,
  criado_em TIMESTAMPTZ DEFAULT NOW(),
  criado_por TEXT,
  UNIQUE (transportadora, canal)
);

-- Alertas gerados: um registro por CT-e acima do limiar do seu canal.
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
ALTER TABLE public.cte_alerta_percentual_excluidos ENABLE ROW LEVEL SECURITY;

CREATE POLICY "anon_all_alertas_percentual"
  ON public.cte_alertas_percentual FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "anon_all_config_percentual"
  ON public.cte_alerta_percentual_config FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "anon_all_excluidos_percentual"
  ON public.cte_alerta_percentual_excluidos FOR ALL USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_alertas_percentual_canal      ON public.cte_alertas_percentual (canal);
CREATE INDEX IF NOT EXISTS idx_alertas_percentual_uf         ON public.cte_alertas_percentual (uf_origem);
CREATE INDEX IF NOT EXISTS idx_alertas_percentual_transp     ON public.cte_alertas_percentual (transportadora);
CREATE INDEX IF NOT EXISTS idx_alertas_percentual_status     ON public.cte_alertas_percentual (status);
CREATE INDEX IF NOT EXISTS idx_alertas_percentual_pct        ON public.cte_alertas_percentual (percentual_frete DESC);
CREATE INDEX IF NOT EXISTS idx_alertas_percentual_enviado    ON public.cte_alertas_percentual (email_enviado_em);
