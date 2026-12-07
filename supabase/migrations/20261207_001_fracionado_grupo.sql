-- Link de grupo: um único URL por transportadora agrupa vários convites.
-- O transportador acessa /api/fracionado-cotacao/grupo/<grupo_token>
-- e vê todas as suas tabelas pendentes de uma vez, identificando-se só uma vez.
ALTER TABLE public.fracionado_convites
  ADD COLUMN IF NOT EXISTS grupo_token text;
CREATE INDEX IF NOT EXISTS idx_fracionado_convites_grupo
  ON public.fracionado_convites (grupo_token) WHERE grupo_token IS NOT NULL;
