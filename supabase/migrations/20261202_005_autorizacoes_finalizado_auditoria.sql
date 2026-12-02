-- Autorizacoes Lotacao: a Auditoria Lotacao finaliza (confere) o excedente ja decidido pela Operacao.
-- Coluna propria: ciencia_auditor_em pertence ao aviso "Ciente" do auditor e nao deve ser reaproveitada.
alter table public.transporte_autorizacoes
  add column if not exists finalizado_auditoria_em timestamptz,
  add column if not exists finalizado_auditoria_por text;

notify pgrst, 'reload schema';
