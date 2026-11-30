# Guia de Integração — Aprovação de Lotação (API Central de Fretes)

Versão 1.0 · Público: equipe de TI/Operação do parceiro

## 1. O que é e para que serve

Hoje o responsável aprova os excedentes de frete de lotação entrando na tela **Autorizações de transporte — Lotação** da Central de Fretes. Com esta API, o parceiro **não precisa entrar nesse sistema**:

1. O sistema do parceiro **consulta** a fila de CT-es de lotação aguardando decisão.
2. A pessoa aprova ou recusa **dentro do sistema do parceiro**.
3. O sistema do parceiro **devolve a decisão** por esta API.
4. A Central registra a decisão: a tela é atualizada e o valor autorizado passa a valer na auditoria da fatura do CT-e.

```
 Central de Fretes                         Sistema do parceiro
 ┌──────────────────┐   1. GET fila       ┌───────────────────────┐
 │ Auditoria acha   │ ◄────────────────── │ busca pendências      │
 │ excedente e põe  │ ──────────────────► │ (a cada X minutos)    │
 │ na fila (PENDENTE)│  lista de itens    │                       │
 │                  │                     │ 2. usuário aprova/    │
 │ grava decisão,   │   3. POST decisões  │    recusa no sistema  │
 │ atualiza a tela e│ ◄────────────────── │    do parceiro        │
 │ libera o CT-e na │ ──────────────────► │                       │
 │ fatura           │  resultado por item └───────────────────────┘
 └──────────────────┘
```

É uma integração **servidor a servidor** (REST/JSON sobre HTTPS). Não há login de usuário nem navegador envolvido.

## 2. O que o parceiro precisa receber de nós

| Item | Valor | Como é entregue |
|---|---|---|
| URL base | `https://central-fretes-2.vercel.app` | neste documento |
| Endpoint | `/api/autorizacoes-lotacao` | neste documento |
| **Token (API key)** | string secreta | **canal seguro** (nunca por e-mail aberto/chat público) |

Não existe cadastro de usuário/senha nem OAuth: a credencial é **uma chave fixa** enviada em cada chamada.

## 3. Autenticação

Toda chamada deve levar o header:

```
x-api-key: <SUA_CHAVE>
```

| Situação | Resposta |
|---|---|
| Chave correta | processa normalmente |
| Chave ausente ou errada | `401` `{"succeeded":false,"error":"x-api-key invalida ou ausente."}` |
| Integração ainda não ativada do nosso lado | `503` |

Boas práticas para o parceiro:
- Guardar a chave em cofre/variável de ambiente do servidor. **Nunca** colocar em front-end, app mobile ou repositório.
- Só chamar por HTTPS.
- Se a chave vazar, avisar a Central: ela é trocada e a antiga deixa de valer na hora.

## 4. Fluxo recomendado de implementação

1. **A cada N minutos** (sugestão: 5 a 15) chamar `GET` com `status=PENDENTE`.
2. Guardar o `id` de cada item (é o identificador único; use-o para devolver a decisão).
3. Mostrar ao aprovador os campos da seção 6 (mesmas colunas da tela original).
4. Quando o aprovador decidir, chamar `POST` com a decisão.
5. Ler o resultado **por item** (seção 8) e marcar como concluído só o que voltou `AUTORIZADA`, `RECUSADA` ou `ja_decidido`.
6. Se houver erro de rede/timeout, **pode reenviar a mesma decisão**: a API é idempotente (não sobrescreve decisão já gravada; devolve `ja_decidido`).

## 5. Endpoints

Base: `https://central-fretes-2.vercel.app/api/autorizacoes-lotacao`
Formato: JSON UTF-8. Nos `POST`, enviar `Content-Type: application/json`.

### 5.1 `GET` — consultar a fila

Parâmetros de query (todos opcionais):

| Parâmetro | Descrição | Padrão |
|---|---|---|
| `status` | `PENDENTE`, `AUTORIZADA`, `RECUSADA` ou `TODAS` | `PENDENTE` |
| `transportadora` | trecho do nome (busca parcial, sem diferenciar maiúsculas) | — |
| `chave_cte` | chave do CT-e (44 dígitos) | — |
| `numero_pedido` | número do pedido/DIST | — |
| `desde` | `AAAA-MM-DD`; itens enviados a partir da data | — |
| `limite` | itens por página (1–500) | 200 |
| `pagina` | número da página (a partir de 1) | 1 |

Ordenação: do mais antigo para o mais novo (`enviado_em`). Para varrer tudo, aumente `pagina` até receber lista vazia ou `pagina × limite >= total`.

Resposta `200`:

```json
{
  "succeeded": true,
  "total": 10,
  "pagina": 1,
  "limite": 200,
  "data": [
    {
      "id": "3f9c1c4e-7f0e-4c0b-9a3e-0a6f1f2b9c11",
      "status": "PENDENTE",
      "chave_cte": "35261012345678000190570010000123451000012345",
      "chave_nfe": "35261098765432000110550020000098761000054321",
      "numero_pedido": "DIST-17661",
      "transportadora": "TRANSGP",
      "origem": "ITAJAI",
      "destino": "SAO BERNARDO DO CAMPO",
      "valor_nf": 122719.63,
      "valor_cte": 8723.18,
      "frete_atual": 6170.46,
      "percentual_nf_atual": 5.03,
      "adicional": 2552.72,
      "frete_com_adicional": 8723.18,
      "percentual_nf_com_adicional": 7.11,
      "observacao_auditoria": "[ROBO] Viagem HUB 310 SP (ITAJAI -> SÃO BERNARDO DO CAMPO ...) excedente R$ 2552,72.",
      "valor_sugerido": 2552.72,
      "enviado_em": "2026-11-30T14:03:22.000Z",
      "decisao": null
    }
  ],
  "error": null
}
```

### 5.2 `POST` — enviar decisões

Aceita até **100 decisões por chamada**. (`PUT` também é aceito, com o mesmo comportamento.)

```json
{
  "decisoes": [
    {
      "id": "3f9c1c4e-7f0e-4c0b-9a3e-0a6f1f2b9c11",
      "decisao": "AUTORIZAR",
      "valor_autorizado": 2552.72,
      "justificativa": "Aprovado: reentrega por indisponibilidade da doca.",
      "decidido_por": "maria.silva@parceiro.com.br"
    },
    {
      "id": "8d2a77b0-1c3e-4f55-8b61-5e9a0c7d2a44",
      "decisao": "RECUSAR",
      "justificativa": "Acima da tabela negociada; sem comprovação."
    }
  ]
}
```

| Campo | Obrigatório | Regra |
|---|---|---|
| `id` | sim | o `id` recebido no `GET` |
| `decisao` | sim | `AUTORIZAR` ou `RECUSAR` (aceita também `APROVAR`/`OK` e `REPROVAR`, em qualquer caixa) |
| `justificativa` | **sim**, nas duas decisões | texto livre; fica registrado como justificativa do gestor |
| `valor_autorizado` | sim para `AUTORIZAR` | número **> 0**, em reais. Aceita `2552.72` ou `"2.552,72"`. Ignorado em `RECUSAR` |
| `decidido_por` | recomendado | nome/e-mail de quem aprovou no sistema do parceiro (auditoria). Aparece na Central como `API - <valor>` |

**Sobre `valor_autorizado`:** é o valor **adicional** liberado, o que passa do calculado. O campo `valor_sugerido` do `GET` traz o excedente cobrado (é o que a tela pré-preenche), mas o aprovador pode autorizar um valor menor. O valor autorizado **soma** ao frete calculado pela Central na auditoria do CT-e.

Resposta (`200` se tudo ok, **`207`** se algum item falhou — os demais já foram gravados):

```json
{
  "succeeded": true,
  "resultados": [
    { "id": "3f9c1c4e-...", "resultado": "AUTORIZADA" },
    { "id": "8d2a77b0-...", "resultado": "RECUSADA" }
  ],
  "error": null
}
```

## 6. Dicionário de campos (`GET`)

| Campo | Tipo | Significado | Coluna na tela |
|---|---|---|---|
| `id` | texto (UUID) | identificador único da solicitação | — |
| `status` | texto | `PENDENTE`, `AUTORIZADA`, `RECUSADA` | — |
| `chave_cte` | texto | chave de acesso do CT-e (44 dígitos) | NF / Série |
| `chave_nfe` | texto | chave da NF-e vinculada | NF / Série |
| `numero_pedido` | texto | pedido / DIST da viagem | — |
| `transportadora` | texto | nome da transportadora | Transportadora |
| `origem` / `destino` | texto | cidades | Origem → Destino |
| `valor_nf` | número | valor da nota fiscal (R$) | Valor NF |
| `valor_cte` | número | valor cobrado no CT-e (R$) | Valor CT-e |
| `frete_atual` | número | frete calculado/saldo pela Central (R$) | Frete atual (AMD) |
| `percentual_nf_atual` | número ou `null` | frete atual ÷ valor da NF (%) | % NF atual |
| `adicional` | número | excedente cobrado acima do calculado (R$) | Adicional |
| `frete_com_adicional` | número | frete atual + adicional (R$) | Frete c/ adicional |
| `percentual_nf_com_adicional` | número ou `null` | frete com adicional ÷ valor da NF (%) | % NF c/ adicional |
| `observacao_auditoria` | texto | explicação gerada pela auditoria | Obs. auditoria |
| `valor_sugerido` | número | valor sugerido para autorizar (= adicional) | Valor autorizado (pré-preenchido) |
| `enviado_em` | data/hora ISO 8601 (UTC) | quando entrou na fila | — |
| `decisao` | objeto ou `null` | preenchido se já decidido: `valor_autorizado`, `justificativa`, `decidido_por`, `decidido_em` | — |

Valores monetários são números decimais em reais com 2 casas (ponto como separador decimal). Campos sem informação vêm `null`.

## 7. Códigos HTTP

| Código | Quando | Ação do parceiro |
|---|---|---|
| `200` | sucesso | — |
| `207` | `POST` com algum item rejeitado | ler `resultados[]` e tratar os que falharam |
| `400` | corpo vazio, mais de 100 decisões, `status` inválido | corrigir a chamada |
| `401` | chave ausente/errada | conferir `x-api-key` |
| `405` | método diferente de GET/POST/PUT | — |
| `500` | erro interno | tentar novamente com espera (1 min, 5 min...) |
| `503` | integração não ativada | avisar a Central |

## 8. Resultado por item no `POST`

| `resultado` | Significado | Reenviar? |
|---|---|---|
| `AUTORIZADA` | gravada como autorizada | não |
| `RECUSADA` | gravada como recusada | não |
| `ja_decidido` | o item já tinha sido decidido (por esta API ou na tela). **Nada foi alterado.** Vem `status_atual` | não — apenas reconcilie o status no seu lado |
| `nao_encontrado` | `id` não existe na fila de lotação (ou foi removido) | não; verificar o `id` |
| `invalido` | faltou justificativa/valor ou `decisao` inválida (vem `erro`) | corrigir e reenviar |
| `erro` | falha ao gravar (vem `erro`) | reenviar depois |

## 9. Exemplos prontos

### cURL — consultar pendências
```bash
curl -s "https://central-fretes-2.vercel.app/api/autorizacoes-lotacao?status=PENDENTE" \
  -H "x-api-key: $CENTRAL_API_KEY"
```

### cURL — autorizar e recusar
```bash
curl -s -X POST "https://central-fretes-2.vercel.app/api/autorizacoes-lotacao" \
  -H "x-api-key: $CENTRAL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"decisoes":[
        {"id":"<ID_1>","decisao":"AUTORIZAR","valor_autorizado":2552.72,"justificativa":"Aprovado pela operacao","decidido_por":"maria@parceiro.com.br"},
        {"id":"<ID_2>","decisao":"RECUSAR","justificativa":"Acima da tabela"}
      ]}'
```

### Node.js (18+)
```js
const BASE = 'https://central-fretes-2.vercel.app/api/autorizacoes-lotacao';
const headers = { 'x-api-key': process.env.CENTRAL_API_KEY, 'Content-Type': 'application/json' };

const fila = await (await fetch(`${BASE}?status=PENDENTE`, { headers })).json();
for (const item of fila.data) { /* mostrar ao aprovador */ }

const r = await fetch(BASE, {
  method: 'POST', headers,
  body: JSON.stringify({ decisoes: [{ id: fila.data[0].id, decisao: 'AUTORIZAR',
    valor_autorizado: fila.data[0].valor_sugerido, justificativa: 'Aprovado', decidido_por: 'maria@parceiro.com.br' }] }),
});
console.log(r.status, await r.json());
```

### Python
```python
import os, requests
BASE = "https://central-fretes-2.vercel.app/api/autorizacoes-lotacao"
H = {"x-api-key": os.environ["CENTRAL_API_KEY"]}

fila = requests.get(BASE, headers=H, params={"status": "PENDENTE"}, timeout=30).json()["data"]
r = requests.post(BASE, headers=H, timeout=30, json={"decisoes": [{
    "id": fila[0]["id"], "decisao": "AUTORIZAR", "valor_autorizado": fila[0]["valor_sugerido"],
    "justificativa": "Aprovado", "decidido_por": "maria@parceiro.com.br"}]})
print(r.status_code, r.json())
```

Há também a especificação **OpenAPI 3** em `docs/openapi-autorizacoes-lotacao.json`, que pode ser importada no Postman/Insomnia/Swagger.

## 10. Roteiro de homologação (testar antes de produção)

1. `GET` sem chave → deve retornar `401`.
2. `GET` com chave → `200` e lista de pendentes.
3. `POST` de uma decisão **sem justificativa** → item `invalido`.
4. `POST` `AUTORIZAR` de 1 item de teste combinado com a Central → `AUTORIZADA`; conferir na tela da Central que o item saiu da fila e aparece como `API - <nome>`.
5. Reenviar a mesma decisão → `ja_decidido` (sem alterar nada).
6. `POST` `RECUSAR` de outro item → `RECUSADA`.
7. Central confirma que o valor autorizado aparece no CT-e da fatura após a reauditoria.

## 11. Regras de negócio e limites

- A decisão **só vale para item `PENDENTE`**. Depois de decidido, mudar exige ação da Central.
- O valor autorizado só afeta a fatura **na próxima reauditoria** da fatura do CT-e, não instantaneamente.
- Máximo de 100 decisões por `POST` e 500 itens por página de `GET`.
- Não há limite formal de chamadas, mas pedimos no máximo 1 consulta a cada 5 minutos.
- Todas as decisões ficam registradas com quem decidiu (`decidido_por`), a justificativa e a data/hora, para a auditoria.

## 12. Ativação do lado da Central (checklist interno)

1. Gerar a chave: `openssl rand -hex 32`
2. Vercel → projeto → Settings → Environment Variables → criar `AUTORIZACOES_LOTACAO_API_KEY` (Production) com esse valor.
3. Fazer **redeploy** (variáveis só valem em novo deploy).
4. Testar: `curl -i https://central-fretes-2.vercel.app/api/autorizacoes-lotacao -H "x-api-key: <chave>"` → deve dar `200`.
5. Enviar ao parceiro, por canal seguro: a chave + este guia + o arquivo OpenAPI.
6. Para trocar a chave: alterar a variável, redeploy e enviar a nova ao parceiro.

## 13. Suporte

Dúvidas ou problemas: informe a data/hora da chamada, o `id` do item e a resposta recebida ao contato da Central de Fretes responsável pela integração.
