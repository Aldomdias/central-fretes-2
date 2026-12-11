-- Adiciona campo de e-mail de contato da transportadora.
-- Usado pelo envio direto do laudo de auditoria via botão na tela de Auditoria de CT-es.
ALTER TABLE transportadoras ADD COLUMN IF NOT EXISTS email_contato text;
