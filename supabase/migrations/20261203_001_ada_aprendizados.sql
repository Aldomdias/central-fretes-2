-- Migration: tabela de aprendizados da ADA
-- Registra cada acao de escrita bem-sucedida executada pela IA nuvem (OpenAI/Kimi/Claude).
-- A ADA usa esses registros para reconhecer padroes e redirecionar melhor.
-- Data: 2026-12-03

CREATE TABLE IF NOT EXISTS ada_aprendizados (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ferramenta       TEXT NOT NULL,           -- criar_tratativa | criar_negociacao | atualizar_tratativa
  pergunta_resumo  TEXT,                    -- primeiros 300 chars da pergunta original
  args_resumo      TEXT,                    -- args passados para a ferramenta (sanitizados)
  resultado_resumo TEXT,                    -- protocolo/ID gerado ou descricao do resultado
  modelo           TEXT,                    -- openai | kimi | claude
  pergunta_id      UUID,                    -- id em ia_perguntas (opcional)
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ada_aprendizados_ferramenta
  ON ada_aprendizados(ferramenta, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ada_aprendizados_recentes
  ON ada_aprendizados(created_at DESC);

-- RLS: somente service role escreve; anon pode ler (ADA local usa anon key)
ALTER TABLE ada_aprendizados ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ada_aprendizados_select" ON ada_aprendizados
  FOR SELECT USING (true);

CREATE POLICY "ada_aprendizados_insert" ON ada_aprendizados
  FOR INSERT WITH CHECK (true);
