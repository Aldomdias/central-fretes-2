-- Devolutiva do fornecedor por CT-e: alem de aceitar ou rejeitar a resposta, a auditoria pode
-- aceitar com ajuste ("meio termo"), gravando o desconto acordado naquele CT-e.
-- Nulo = vale o que o fornecedor respondeu (desconto informado se concordou, zero se nao concordou).
alter table public.fatura_cte_divergencias add column if not exists desconto_acordado numeric(14,2);
