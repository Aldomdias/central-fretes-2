-- Alerta de frete % da NF: só considera CT-e cuja NF (valor da venda) é >= valor mínimo do canal.
-- Vendas pequenas pagam frete mínimo, então o % da NF não indica anomalia.
ALTER TABLE public.cte_alerta_percentual_config
  ADD COLUMN IF NOT EXISTS valor_minimo_nf NUMERIC NOT NULL DEFAULT 0;

-- ATACADO: só NF a partir de R$ 3.000
UPDATE public.cte_alerta_percentual_config SET valor_minimo_nf = 3000 WHERE canal = 'ATACADO';
