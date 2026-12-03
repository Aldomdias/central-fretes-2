# Mapa do Supabase para a ADA

## Estado verificado em 02/12/2026

O projeto `Central de Fretes` possui 176 tabelas, 6 views e 142 funcoes no schema `public`. A ADA nao recebe acesso irrestrito ao schema. O mapa operacional e uma lista curada, somente leitura, de fontes com significado conhecido.

O catalogo executavel fica em `api/_adaMapaSupabase.mjs`. Ele organiza as fontes em seis dominios: faturas, auditoria de CT-e, tabelas de frete, SAP/financeiro, provisao e operacao.

## Regras de uso

1. Identificar o dominio antes da consulta.
2. Consultar a fonte primaria do fato.
3. Usar chave, ID, transportadora ou periodo para limitar bases grandes.
4. Registrar tabela, filtros e data da evidencia na resposta.
5. Nao concluir que algo inexiste com base em uma consulta vazia.
6. Nao acessar senhas, tokens, sessoes, dados bancarios, backups, temporarias ou lixeiras.
7. Toda ferramenta da ADA continua somente leitura.

## Caminhos principais

| Pergunta | Caminho de dados |
| --- | --- |
| Situacao de uma fatura | `faturas -> fatura_detalhes -> auditoria_fatura_historico` |
| Pagamento de uma fatura | `faturas -> financeiro_pagamentos` |
| Calculo ou divergencia de CT-e | `fatura_detalhes -> auditoria_cte_resultados -> fatura_cte_divergencias` |
| Lancamento no SAP | `fatura_detalhes.chave_cte -> ctes_lancamentos_sap.chave` |
| Tabela aplicada ao frete | `transportadoras -> origens -> rotas/cotacoes/generalidades` |
| Provisao | `provisao_ctes_snapshots -> provisao_ctes_snapshot_itens` |
| Entrega | `faturas/fatura_detalhes -> entrega_pendencias` |

## Evolucao planejada

O catalogo deve crescer por dominio, depois que o significado e os filtros seguros de cada fonte forem validados. Quantidade de tabelas expostas nao e medida de inteligencia; respostas corretas, rastreaveis e reproduziveis sao.

## Pendencia de seguranca observada

Na verificacao, quatro tabelas estavam com RLS desativada: `canal_transportadora_parametrizacoes`, `simulacao_realizado_mensal` e dois backups de Sao Joao B2C. A correcao requer definir as politicas antes de habilitar RLS para nao interromper o sistema.
