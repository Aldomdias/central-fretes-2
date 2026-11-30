# API de aprovação de Lotação (para o sistema do parceiro)

Substitui a entrada na tela **Autorizações de transporte — Lotação**: o parceiro lê a fila,
aprova/recusa no sistema dele e devolve a decisão. A decisão grava na mesma tabela da tela
(`transporte_autorizacoes`, canal `LOTACAO`), então a tela atualiza sozinha e o valor autorizado
**soma ao CT-e na fatura** na próxima reauditoria (mesmo caminho da aprovação manual).

**Base:** `https://central-fretes-2.vercel.app/api/autorizacoes-lotacao`
**Autenticação:** header `x-api-key: <AUTORIZACOES_LOTACAO_API_KEY>` (variável da Vercel; sem ela o endpoint responde 503).

## GET — fila
Padrão: só `PENDENTE`. Filtros: `status` (`PENDENTE|AUTORIZADA|RECUSADA|TODAS`), `transportadora`, `chave_cte`,
`numero_pedido`, `desde` (AAAA-MM-DD), `limite` (máx. 500), `pagina`.

```json
{ "succeeded": true, "total": 10, "pagina": 1, "limite": 200, "data": [{
  "id": "uuid", "status": "PENDENTE",
  "chave_cte": "...", "chave_nfe": "...", "numero_pedido": "DIST-17661",
  "transportadora": "TRANSGP", "origem": "ITAJAI", "destino": "SAO BERNARDO DO CAMPO",
  "valor_nf": 122719.63, "valor_cte": 8723.18, "frete_atual": 6170.46,
  "percentual_nf_atual": 5.03, "adicional": 2552.72, "frete_com_adicional": 8723.18,
  "percentual_nf_com_adicional": 7.11, "observacao_auditoria": "[ROBO] Viagem ...",
  "valor_sugerido": 2552.72, "enviado_em": "...", "decisao": null }] }
```

## POST — decisões (até 100 por chamada)
```json
{ "decisoes": [
  { "id": "uuid", "decisao": "AUTORIZAR", "valor_autorizado": 2552.72,
    "justificativa": "Aprovado pela operação", "decidido_por": "maria@parceiro.com" },
  { "id": "uuid", "decisao": "RECUSAR", "justificativa": "Acima da tabela" } ] }
```
Regras (iguais às da tela): `justificativa` obrigatória; `valor_autorizado` > 0 para autorizar (aceita `2552.72` ou `"2.552,72"`).

Resposta por item em `resultados[]`: `AUTORIZADA`, `RECUSADA`, `ja_decidido` (idempotente: não sobrescreve),
`nao_encontrado`, `invalido`, `erro`. HTTP 200 se tudo ok; **207** se algum item falhou (os demais foram gravados).
`decidido_por` aparece na tela como `API - <nome>`.

## Configuração
1. Vercel → Environment Variables: `AUTORIZACOES_LOTACAO_API_KEY` (valor longo e aleatório) e redeploy.
2. Passar a chave ao parceiro por canal seguro.
