# Integração AMD Log → Verum OMS: publicação de tabelas de frete fracionado

| | |
|---|---|
| Versão do contrato | v1 (proposta), 26/11/2026 |
| Situação | **Proposta do AMD Log para a Verum.** A Verum revisa, aponta o que não consegue suportar (seção 9) e devolve a URL de homologação |
| Quem lê | o time da Verum e o assistente de código que vai implementar as rotas no OMS |
| Relação com outros contratos | usa a mesma autenticação da integração de faturas (VLOG-3813) |

> **Para o assistente de código (lado Verum):** este documento descreve as rotas que o OMS precisa **expor** para o AMD
> publicar tabelas. O AMD é o dono do cadastro; o OMS recebe, valida, guarda e passa a calcular o frete com exatamente estas
> regras. Implemente o que está aqui. Onde a regra de cálculo do OMS hoje for diferente da seção 7, o OMS precisa se adaptar,
> porque o objetivo é o frete do OMS bater centavo a centavo com o do AMD. Decida sempre pelo `code` do erro, nunca pelo texto.

---

## 1. O que a integração faz

Hoje a tabela é cadastrada duas vezes: no AMD (onde é negociada, simulada e aprovada) e no OMS (por planilha de Fretes e Rotas).
As duas cópias divergem com o tempo, e a planilha do OMS não tem lugar para várias taxas do AMD, que hoje vão "embutidas" no
nome da rota.

Com esta integração:

1. **O cadastro passa a ser 100% no AMD.** Quando uma negociação é aprovada pelo gestor e publicada na base oficial do AMD, ou
   quando uma tabela oficial é alterada no AMD, o AMD publica a tabela no OMS.
2. **O OMS guarda a tabela inteira** (generalidades, rotas, faixas de frete e taxas por destino) e ativa a nova versão de uma
   vez só, na data de início de vigência.
3. **O OMS calcula igual ao AMD.** A seção 7 descreve o motor de cálculo do AMD regra por regra. A rota de cotação (5.5) existe
   para o AMD conferir automaticamente que os dois cálculos batem antes de cada tabela entrar em vigor.
4. **Tabela integrada não é editada na tela do OMS.** As tabelas das transportadoras integradas ficam somente leitura no OMS; a
   correção é feita no AMD e republicada.

Fora do escopo desta versão: tabelas de lotação (dedicado/DIST), que seguem o processo atual.

## 2. Ambientes e credenciais

Os mesmos da integração de faturas.

| Item | Valor |
|---|---|
| `{OMS_BASE_URL}` | o mesmo já enviado pela Verum (homologação e produção) |
| `{CLIENT_ID}` | `amd-log` |
| `{CLIENT_SECRET}` | o mesmo. **Pedido:** incluir no papel do cliente `amd-log` as rotas da seção 5 |

## 3. Autenticação

Igual à seção 3 do contrato de faturas: OAuth2 client credentials em
`POST {OMS_BASE_URL}/verumoms/api/v1/authentication/oauth/token`, token reaproveitado até faltar 60 s, um token novo e uma
repetição no `401`.

## 4. Convenções

| Tema | Regra |
|---|---|
| Formato | JSON, `Content-Type: application/json`, UTF-8. Partes grandes podem ir com `Content-Encoding: gzip` |
| Nomes de campo | camelCase |
| Datas | `AAAA-MM-DD` para vigência (dia inteiro, horário de Brasília); data e hora em ISO 8601 UTC. Sem valor, `null` |
| Valores em reais | número com até 4 casas (`0.9050`). O OMS **não arredonda** valores intermediários; só o total final do frete é arredondado para 2 casas |
| Percentuais | número em pontos percentuais: `0.3` significa 0,3%. Nunca fração (`0.003`) |
| Peso | kg, número com até 3 casas. `50.001` é cinquenta quilos e um grama, **nunca** cinquenta mil e um |
| IBGE | 7 dígitos, texto (`"4205407"`) |
| CEP | 8 dígitos, texto, sem traço (`"88010000"`) |
| CNPJ | 14 dígitos, texto, sem pontuação |
| Erro | `{ "code": "...", "message": "texto para humanos", "details": { ... } }` |
| Tempo limite | 60 s nas rotas de envio, 30 s nas consultas |

### 4.1 O que é "uma tabela"

No AMD, uma tabela é a combinação **transportadora + origem + canal + grupo alternativo**:

- **origem**: a unidade de onde a carga sai (CD da Cantu ou cidade de coleta), com IBGE e o código da unidade no OMS;
- **canal**: `ATACADO`, `B2C`, `AMBOS` (atende os dois), `REVERSA` ou `INTERCOMPANY`;
- **grupo alternativo**: `null` para a tabela principal da origem. Um texto (ex.: `"OTR / Fora de estrada"`, `"Rodas"`) para
  uma tabela alternativa da mesma transportadora e origem, com preços e vigência próprios (seção 7.10).

Cada tabela tem um identificador estável do AMD, `tableId` (UUID), que não muda entre versões. Cada publicação leva a tabela
**inteira** com um `version` crescente: o OMS substitui o conteúdo anterior por completo, nunca mescla.

## 5. Rotas que o OMS expõe

| | Rota | Para quê |
|---|---|---|
| 5.1 | `POST /verumoms/api/v1/logistic/freight-tables/publications` | abrir uma publicação (cabeçalho da tabela e generalidades) |
| 5.2 | `PUT /verumoms/api/v1/logistic/freight-tables/publications/{publicationId}/parts/{part}` | enviar rotas, faixas e taxas em partes |
| 5.3 | `POST /verumoms/api/v1/logistic/freight-tables/publications/{publicationId}/commit` | validar e agendar a ativação |
| 5.4 | `GET /verumoms/api/v1/logistic/freight-tables/publications/{publicationId}` | acompanhar a publicação |
| 5.5 | `POST /verumoms/api/v1/logistic/freight-tables/quote` | calcular um frete com uma tabela (conferência) |
| 5.6 | `GET /verumoms/api/v1/logistic/freight-tables/{tableId}` | ver a versão ativa e a agendada de uma tabela |
| 5.7 | `POST /verumoms/api/v1/logistic/freight-tables/{tableId}/end-validity` | encerrar a vigência de uma tabela |

Por que em partes: uma origem de transportadora nacional passa de 50 mil rotas. O cabeçalho vai em 5.1, o conteúdo em partes de
até 5.000 linhas (5.2) e só no `commit` (5.3) o OMS valida o conjunto e agenda a troca. Até o `commit`, nada muda no OMS.

### 5.1 Abrir uma publicação

```http
POST {OMS_BASE_URL}/verumoms/api/v1/logistic/freight-tables/publications
Authorization: Bearer {access_token}
Content-Type: application/json
```

```json
{
  "requestId": "9b1e4c22-7f3a-4d0e-8c55-1a2b3c4d5e6f",
  "performedBy": { "id": "usr-0017", "name": "Nome de quem aprovou" },
  "source": { "negotiationId": "1f0c...", "negotiationNumber": "AMD-2026-0412", "approvedAt": "2026-11-25T18:20:00Z" },
  "table": {
    "tableId": "0d6f3b8e-2a41-4c1f-9d7e-5b3a2c1d0e9f",
    "version": 7,
    "carrier": { "cnpj": "12345678000190", "name": "TRANSPORTADORA EXEMPLO LTDA" },
    "origin": { "city": "ITAJAI", "uf": "SC", "ibge": "4208203", "unitCode": "1020", "cnpj": "12345678000271" },
    "channel": "B2C",
    "alternativeGroup": null,
    "calculationType": "FAIXA_DE_PESO",
    "validFrom": "2026-12-01",
    "validTo": null,
    "replacesPrevious": true,
    "counts": { "routes": 5570, "rates": 61270, "destinationFees": 812 },
    "generalities": {
      "cubageFactor": 300,
      "minimumFreight": 0,
      "freightComposition": "MAIOR_VALOR",
      "adValorem": { "percent": 0.2, "minimum": 3.00 },
      "gris": { "percent": 0.3, "minimum": 5.00 },
      "tollPer100Kg": 4.50,
      "tas": 3.00,
      "ctrc": 0,
      "emergencySurchargePercent": 0,
      "icms": { "applies": true, "mode": "BY_DESTINATION_UF", "ratePercent": null,
                "ratesByDestinationUf": { "SC": 17, "SP": 12, "PR": 12, "BA": 7 } },
      "tdeByRecipientCnpj": [ { "cnpj": "33000167000101", "customerName": "Cliente X", "value": 35.00 } ],
      "notes": "Texto livre da tabela"
    }
  }
}
```

| Campo | Obrigatório | Regra |
|---|---|---|
| `requestId` | sim | UUID gerado pelo AMD, até 64 caracteres. Mesmo `requestId` com o mesmo corpo devolve a mesma publicação |
| `performedBy` | sim | quem aprovou/publicou no AMD. Aparece no OMS como responsável pela versão |
| `source` | não | referência da negociação no AMD; `null` quando a alteração foi feita direto no cadastro oficial |
| `table.tableId` | sim | identificador estável da tabela no AMD |
| `table.version` | sim | inteiro crescente por `tableId`. O OMS recusa versão menor ou igual à última com `commit` feito (`VERSION_OUTDATED`) |
| `table.carrier.cnpj` | sim | CNPJ da transportadora. O OMS localiza a transportadora por ele |
| `table.origin.unitCode` | sim | o "Código da unidade" do OMS |
| `table.origin.ibge` | sim | IBGE da origem |
| `table.channel` | sim | `ATACADO`, `B2C`, `AMBOS`, `REVERSA`, `INTERCOMPANY` (7.11) |
| `table.alternativeGroup` | não | `null` = principal; texto = tabela alternativa (7.10) |
| `table.calculationType` | sim | `PERCENTUAL` ou `FAIXA_DE_PESO`: o tipo padrão das faixas desta tabela (7.2) |
| `table.validFrom` | sim | primeiro dia de vigência. Pode ser futuro: o OMS agenda |
| `table.validTo` | não | último dia de vigência; `null` = sem fim |
| `table.replacesPrevious` | não, padrão `true` | `true`: a versão anterior da mesma tabela termina no dia anterior a `validFrom` |
| `table.counts` | sim | quantas linhas virão em cada parte. O `commit` confere |
| `generalities.*` | ver 7 | todos os campos numéricos aceitam `0`; nenhum é opcional no sentido de "o OMS escolhe um padrão" |

Resposta `201`: `{ "publicationId": "6570...", "status": "open", "expiresAt": "2026-11-26T20:00:00Z" }`. A publicação aberta
expira em 6 horas sem `commit`.

### 5.2 Enviar as partes

```http
PUT {OMS_BASE_URL}/verumoms/api/v1/logistic/freight-tables/publications/{publicationId}/parts/{part}
Authorization: Bearer {access_token}
Content-Type: application/json
```

`{part}` é `routes`, `rates` ou `destinationFees`, seguido do número da página: `routes-1`, `routes-2`, `rates-1`... Cada página
tem até **5.000 linhas** e até 10 MB. Reenviar a mesma página substitui a anterior (é seguro repetir).

```json
{ "page": 1, "items": [ ... ] }
```

**Rotas (`routes`)**: uma linha por destino atendido.

```json
{ "routeName": "SC-INT1", "destinationIbge": "4205407", "cepStart": null, "cepEnd": null,
  "deliveryDays": 3, "minimumFreight": 0, "shippingMethod": "RODOVIARIO" }
```

| Campo | Obrigatório | Regra |
|---|---|---|
| `routeName` | sim | nome da rota. Liga a rota às suas faixas em `rates`. **Não leva taxa no nome** (seção 9.1) |
| `destinationIbge` | sim | IBGE do destino |
| `cepStart`, `cepEnd` | não | faixa de CEP quando a transportadora precifica partes da mesma cidade de forma diferente (7.9) |
| `deliveryDays` | sim | prazo de entrega em dias |
| `minimumFreight` | não | frete mínimo da rota (7.5) |
| `shippingMethod` | não | método de envio, como no OMS hoje |

**Faixas de frete (`rates`)**: uma linha por faixa de peso de cada `routeName`.

```json
{ "routeName": "SC-INT1", "weightMin": 0, "weightMax": 30, "calculationType": "FAIXA_DE_PESO",
  "bandValue": 45.00, "freightPercent": 0.5, "guaranteedRatePerKg": 0,
  "excessPerKg": 0, "excessThresholdKg": null, "minimumFreight": 0,
  "cepStart": null, "cepEnd": null }
```

| Campo | Obrigatório | Regra |
|---|---|---|
| `routeName` | sim | rota que existe em `routes` |
| `weightMin`, `weightMax` | sim | limites da faixa, **os dois inclusivos**. `weightMax: null` = faixa aberta (sem teto). A faixa seguinte começa em `weightMax + 0.001` |
| `calculationType` | não | sobrepõe o tipo da tabela nesta faixa (7.2) |
| `bandValue` | sim | "Taxa aplicada" da faixa (valor fixo em R$). Define a regra: maior que zero = soma; zero = maior valor (7.3) |
| `freightPercent` | sim | frete percentual sobre o valor da NF |
| `guaranteedRatePerKg` | sim | R$/kg ("kg garantia") das tabelas percentuais (7.4) |
| `excessPerKg` | sim | R$ por kg excedente (7.3) |
| `excessThresholdKg` | não | a partir de quantos kg cobra excedente. `null` = regra da seção 7.3 |
| `minimumFreight` | sim | frete mínimo da faixa |
| `cepStart`, `cepEnd` | não | desempate por CEP (7.9) |

**Taxas por destino (`destinationFees`)**: uma linha por IBGE de destino que tem taxa própria. Destino sem linha aqui usa só as
generalidades.

```json
{ "destinationIbge": "4205407", "tda": 25.00, "tdr": 0, "trt": 0, "suframa": 0, "other": 0,
  "gris": { "percent": null, "minimum": null }, "adValorem": { "percent": 0.5, "minimum": null },
  "extraFees": [
    { "name": "Taxa de entrega", "percentNf": 0, "minimum": 12.00, "fixed": 0,
      "perWeight": null, "perKg": { "value": 0.10, "franchiseKg": 100 } }
  ] }
```

| Campo | Regra |
|---|---|
| `tda`, `tdr`, `trt`, `suframa`, `other` | valores fixos em R$ por CT-e, somados ao frete (7.6) |
| `gris`, `adValorem` | substituem a generalidade neste destino. `null` ou `0` = usa a generalidade (7.7) |
| `extraFees` | taxas "coringa" que a transportadora cobra com nome próprio (balsa, entrega, dificuldade, etc.), cada uma com até quatro componentes somados (7.8) |

Resposta `200`: `{ "part": "rates-3", "received": 5000 }`. Erro de formato numa linha devolve `400 INVALID_ITEM` com
`details.line` e `details.field`, e a página inteira é recusada.

### 5.3 Commit: validar e agendar

```http
POST {OMS_BASE_URL}/verumoms/api/v1/logistic/freight-tables/publications/{publicationId}/commit
Authorization: Bearer {access_token}
Content-Type: application/json

{ "requestId": "9b1e4c22-7f3a-4d0e-8c55-1a2b3c4d5e6f", "contentHash": "sha256:4f1c..." }
```

`contentHash` é o SHA-256 do conteúdo das partes na ordem enviada, para o OMS confirmar que recebeu tudo. O OMS então valida o
conjunto (seção 5.3.1) e:

- tudo certo: `202`, a publicação passa a `scheduled` (vigência futura) ou `active` (vigência a partir de hoje);
- algum problema: `422 VALIDATION_FAILED` com a lista de problemas em `details.issues`. **Nada é ativado** e a versão anterior
  continua valendo.

#### 5.3.1 Validações do commit

| `code` | Quando |
|---|---|
| `COUNT_MISMATCH` | quantidade recebida diferente de `table.counts` |
| `HASH_MISMATCH` | `contentHash` não confere |
| `RATE_WITHOUT_ROUTE` | faixa com `routeName` que não existe em `routes` |
| `ROUTE_WITHOUT_RATE` | rota sem nenhuma faixa |
| `WEIGHT_GAP` | buraco entre faixas da mesma rota (ex.: 0–30 e 31–50 deixam 30,001–30,999 sem preço) |
| `WEIGHT_OVERLAP` | duas faixas da mesma rota e mesma faixa de CEP cobrindo o mesmo peso |
| `DUPLICATED_DESTINATION` | o mesmo IBGE (e faixa de CEP) em duas rotas da mesma tabela |
| `UNKNOWN_IBGE` | IBGE que não existe |
| `UNKNOWN_UNIT` | `unitCode` que não existe no OMS |
| `CARRIER_NOT_FOUND` | CNPJ de transportadora que não existe no OMS |
| `VERSION_OUTDATED` | `version` menor ou igual à última ativa ou agendada |

### 5.4 Acompanhar a publicação

```http
GET {OMS_BASE_URL}/verumoms/api/v1/logistic/freight-tables/publications/{publicationId}
```

```json
{
  "publicationId": "6570...",
  "requestId": "9b1e4c22-...",
  "tableId": "0d6f3b8e-...",
  "version": 7,
  "status": "scheduled",
  "validFrom": "2026-12-01",
  "omsTableRef": "referência interna da tabela no OMS",
  "received": { "routes": 5570, "rates": 61270, "destinationFees": 812 },
  "issues": [],
  "committedAt": "2026-11-26T14:05:12Z",
  "activatedAt": null
}
```

`status`: `open` (recebendo partes), `validating`, `scheduled`, `active`, `superseded` (substituída por versão nova),
`rejected` (veja `issues`) ou `expired` (aberta sem `commit` por mais de 6 horas).

### 5.5 Cotação para conferência

O OMS calcula um frete com uma tabela específica e devolve o detalhamento. O AMD usa esta rota para conferir, antes da vigência,
que o OMS calcula igual ao AMD (seção 6.3).

```http
POST {OMS_BASE_URL}/verumoms/api/v1/logistic/freight-tables/quote
Authorization: Bearer {access_token}
Content-Type: application/json
```

```json
{
  "tableId": "0d6f3b8e-...",
  "version": 7,
  "cases": [
    { "caseId": "c1", "destinationIbge": "4205407", "destinationCep": "88010000",
      "weightKg": 22, "cubageM3": 0.1, "invoiceValue": 2000.00, "recipientCnpj": null }
  ]
}
```

Até 500 casos por chamada. `version` pode ser de uma publicação `scheduled` (ainda não vigente). Resposta `200`:

```json
{
  "results": [
    { "caseId": "c1", "found": true, "routeName": "SC-INT1", "rateWeightMin": 0, "rateWeightMax": 30,
      "weightConsidered": 30, "cubedWeight": 30, "rule": "SOMA",
      "components": { "bandValue": 45.00, "freightPercent": 10.00, "guaranteedKg": 0, "excess": 0, "minimum": 0,
                      "base": 55.00, "adValorem": 4.00, "gris": 6.00, "toll": 4.50, "tas": 3.00, "ctrc": 0,
                      "tda": 25.00, "tdr": 0, "trt": 0, "suframa": 0, "other": 0, "tde": 0, "extraFees": 0,
                      "subtotalBeforeEmergency": 97.50, "emergency": 0, "subtotal": 97.50,
                      "icmsRate": 12, "icms": 13.30 },
      "total": 110.80, "deliveryDays": 3 }
  ]
}
```

Caso sem rota ou sem faixa: `found: false` com `reason`: `NO_ROUTE` ou `NO_RATE_FOR_WEIGHT`.

### 5.6 Situação de uma tabela

```http
GET {OMS_BASE_URL}/verumoms/api/v1/logistic/freight-tables/{tableId}
```

Devolve a versão ativa, a agendada (se houver), as datas de vigência, as contagens e o `contentHash` de cada uma. O AMD usa para
a conciliação diária (6.4). `404 TABLE_NOT_FOUND` se o OMS não conhece o `tableId`.

### 5.7 Encerrar a vigência

```http
POST {OMS_BASE_URL}/verumoms/api/v1/logistic/freight-tables/{tableId}/end-validity
Content-Type: application/json

{ "requestId": "...", "performedBy": { "id": "usr-0017", "name": "..." }, "validTo": "2026-12-31", "reason": "Descredenciamento da origem" }
```

Usado quando a transportadora deixa de atender a origem/canal no AMD. A tabela deixa de valer a partir do dia seguinte a
`validTo`; o histórico fica guardado.

### 5.8 Respostas comuns

| HTTP | `code` | O que o AMD faz |
|---|---|---|
| `400` | `INVALID_REQUEST`, `INVALID_ITEM`, `TOO_MANY_ITEMS` | corrige e reenvia com outro `requestId` |
| `401` | | token novo e repete uma vez |
| `403` | `MODULE_DISABLED`, `CLIENT_NOT_ALLOWED`, `CARRIER_OUT_OF_SCOPE` | não repete; avisa a Verum |
| `404` | `PUBLICATION_NOT_FOUND`, `TABLE_NOT_FOUND` | confere o identificador |
| `409` | `REQUEST_ID_REUSED` | gera outro `requestId` |
| `409` | `PUBLICATION_CLOSED` | parte enviada depois do `commit` ou de expirar; abre publicação nova |
| `409` | `TABLE_BUSY` | já há publicação aberta para o mesmo `tableId`; espera ela terminar |
| `422` | `VALIDATION_FAILED` | mostra `details.issues` ao cadastro; corrige no AMD e publica de novo |
| `503`, `500` | `UNAVAILABLE`, `UNEXPECTED_ERROR` | repete o mesmo corpo com o mesmo `requestId`, esperando 1, 2, 4, 8 e 16 minutos |

## 6. Fluxo no AMD

### 6.1 Quando o AMD publica

| Evento no AMD | O que é enviado |
|---|---|
| Negociação aprovada pelo gestor e **publicada na base oficial** | uma publicação por tabela tocada (cada origem × canal × grupo), com a `data de início de vigência` escolhida na publicação |
| Alteração direta no cadastro oficial (generalidades, rotas, faixas, taxas por destino) | nova versão da tabela alterada, vigência a partir do dia seguinte, salvo outra data informada |
| Reajuste com vigência futura | nova versão com `validFrom` futuro; a atual segue até a véspera |
| Origem inativada / transportadora descredenciada | encerrar vigência (5.7) |

### 6.2 Sequência de uma publicação

```text
para cada tabela tocada:
    requestId = novo_uuid(); gravar(tableId, version, requestId, situacao = "enviando")
    POST /publications            -> publicationId
    PUT  /parts/routes-1..N       (5.000 por página)
    PUT  /parts/rates-1..N
    PUT  /parts/destinationFees-1..N
    POST /commit { contentHash }
        202 -> situacao = "agendada" ou "ativa"
        422 -> situacao = "recusada"; mostrar issues no cadastro do AMD
    GET  /publications/{id} até status final
```

### 6.3 Conferência de cálculo antes da vigência

Depois de cada `commit` com sucesso, o AMD sorteia casos reais (CT-es dos últimos 90 dias daquela origem e canal, com peso,
cubagem, NF e destino) e casos de borda (limite de cada faixa, faixa aberta, destino com taxa, destino com coringa), chama
a cotação (5.5) e compara com o próprio motor. Diferença acima de **R$ 0,01** em qualquer caso marca a publicação como
"divergente" no AMD, com o detalhamento lado a lado, e gera alerta para os dois times.

### 6.4 Conciliação diária

Uma vez por dia o AMD consulta 5.6 para cada tabela integrada e compara versão e `contentHash`. Tabela diferente da do AMD
(ex.: alterada na tela do OMS) gera alerta.

## 7. Regras de cálculo que o OMS precisa aplicar

Esta é a parte que garante a assertividade. É o motor do AMD, usado hoje na simulação, na negociação e na auditoria de CT-es.

### 7.1 Peso considerado

```text
pesoCubado     = cubagem_m3 × cubageFactor          (cubagem é a do CT-e inteiro; não multiplicar por volumes)
pesoConsiderado = maior(pesoReal, pesoCubado)
```

O `pesoConsiderado` escolhe a faixa e entra em todas as contas por peso (kg garantia, excedente, pedágio, coringas por peso).

### 7.2 Escolha da rota, da faixa e do tipo de cálculo

1. Rota: a da tabela cujo `destinationIbge` é o do destino (com CEP, ver 7.9).
2. Faixa: a faixa da rota com `weightMin ≤ pesoConsiderado ≤ weightMax` (`weightMax: null` = sem teto).
3. Tipo: `FAIXA_DE_PESO` quando a faixa diz `FAIXA_DE_PESO`, ou quando a tabela é `FAIXA_DE_PESO` e a faixa tem
   `bandValue > 0` ou `weightMax` informado; `PERCENTUAL` nos demais casos.

### 7.3 Frete-base por faixa de peso

```text
excedente   = máximo(0, pesoConsiderado − limiar) × excessPerKg
percentual  = valorNF × freightPercent / 100
minimo      = maior(minimumFreight da rota, minimumFreight da faixa, minimumFreight das generalidades)

se bandValue > 0:   base = bandValue + percentual + excedente + minimo      ("Sem regra": SOMA tudo, inclusive o mínimo)
se bandValue = 0:   base = maior(percentual, excedente, minimo)              ("Maior valor")
```

Limiar do excedente:

- `excessThresholdKg` informado → ele;
- faixa aberta (sem teto) e sem limiar → o `weightMin` da faixa arredondado para baixo (faixa `100.001` até sem teto → excedente
  acima de 100 kg);
- faixa aberta com `weightMin = 0` → desde o primeiro kg;
- faixa fechada sem limiar → o `weightMax` da faixa.

> Atenção ao "Sem regra": o frete mínimo é **somado**, não é piso. É a regra hoje validada com a auditoria de CT-es.

### 7.4 Frete-base percentual

```text
kgGarantia  = pesoConsiderado × guaranteedRatePerKg
percentual  = valorNF × freightPercent / 100
minimo      = como em 7.3

freightComposition = MAIOR_VALOR:          base = maior(kgGarantia, percentual, minimo)
freightComposition = PESO_MAIS_PERCENTUAL: base = maior(kgGarantia + percentual, minimo)
```

### 7.5 Frete mínimo

Existe em três lugares (rota, faixa e generalidades). Vale sempre o **maior** dos três. Como ele entra depende da regra: somado
no "Sem regra" (7.3), comparado nos demais.

### 7.6 Taxas fixas

Somadas ao frete-base, uma vez por CT-e:

| Taxa | De onde vem |
|---|---|
| TAS | generalidades |
| CTRC (despacho) | generalidades |
| TDA, TDR, TRT, SUFRAMA, Outras | `destinationFees` do IBGE de destino |
| TDE | `tdeByRecipientCnpj`: só quando o CNPJ do destinatário do CT-e está na lista; vale o `value` daquele CNPJ |

### 7.7 GRIS, Ad Valorem e pedágio

```text
adValorem = maior(valorNF × percent / 100, minimum)
gris      = maior(valorNF × percent / 100, minimum)
pedagio   = arredondarParaCima(pesoConsiderado / 100) × tollPer100Kg      (fração iniciada de 100 kg: 1 kg = 1 fração; 101 kg = 2)
```

Para GRIS e Ad Valorem, o percentual e o mínimo do **destino** (`destinationFees`) valem quando maiores que zero; zero ou `null`
no destino significa "usa a generalidade", nunca "isento". Percentual e mínimo são resolvidos separadamente.

### 7.8 Taxas coringa (`extraFees`)

Cada coringa tem nome próprio e até quatro componentes, **somados** entre si e ao frete:

| Componente | Conta |
|---|---|
| `percentNf` com `minimum` | `maior(valorNF × percentNf / 100, minimum)` |
| `perKg` (`value`, `franchiseKg`) | sem franquia: `maior(mínimo, pesoConsiderado × value)`. Com franquia: até `franchiseKg` cobra só o mínimo; acima, `maior(mínimo, pesoConsiderado × value)`. O mínimo aqui é o `minimum` da coringa **só quando ela não tem `percentNf`** (senão o mínimo pertence ao percentual) |
| `fixed` | valor fixo em R$ |
| `perWeight` (`value`, `baseKg`) | `arredondarParaCima(pesoConsiderado / baseKg) × value` (ex.: R$ 10 a cada 50 kg iniciados) |

### 7.9 Faixa de CEP

Quando a mesma cidade tem preços diferentes por região (faixas de CEP em `routes` ou `rates`), a faixa que contém o CEP do
destinatário vence. Sem CEP no cálculo, ou CEP fora de todas as faixas, vale a linha sem faixa de CEP da mesma rota.

### 7.10 Tabela alternativa

Uma transportadora pode ter, na mesma origem e canal, a tabela principal e tabelas alternativas (`alternativeGroup`), cada uma
com generalidades, rotas, faixas, taxas e vigência próprias. As faixas de uma tabela nunca se misturam com as de outra. Qual
tabela se aplica a um CT-e é decidido pela vigência (a alternativa costuma ser um reajuste com data de início) ou pelo tipo de
carga acordado com a transportadora; **a Verum precisa dizer como o OMS escolhe hoje** (seção 9.4).

### 7.11 Canal

`AMBOS` atende pedidos de `ATACADO` e de `B2C`. Os demais canais só atendem o próprio canal.

### 7.12 Taxa emergencial e ICMS

```text
subtotalSemEmergencial = base + adValorem + gris + pedagio + tas + ctrc + tda + tdr + trt + suframa + outras + tde + coringas
emergencial            = subtotalSemEmergencial × emergencySurchargePercent / 100
subtotal               = subtotalSemEmergencial + emergencial
icms                   = icms.applies ? subtotal / (1 − aliquota/100) − subtotal : 0     (ICMS "por dentro")
total                  = subtotal + icms        (arredondado para 2 casas só aqui)
```

Alíquota:

- `icms.mode = MANUAL`: vale `ratePercent` para qualquer destino;
- `icms.mode = BY_DESTINATION_UF`: vale `ratesByDestinationUf[UF do destino]`. O AMD já resolve a sua matriz de ICMS (UF de
  origem, transportadora, canal) e manda a alíquota final de cada UF de destino, para o OMS não precisar ter a mesma matriz.

### 7.13 Exemplos para conferir

**A. Faixa de peso, "Sem regra" (soma).** Tabela: cubagem 300; GRIS 0,3% mín. R$ 5; Ad Valorem 0,2% mín. R$ 3; pedágio
R$ 4,50/100 kg; TAS R$ 3; ICMS 12%. Faixa 0 a 30 kg: `bandValue` 45, `freightPercent` 0,5. Destino com TDA R$ 25.
CT-e: 22 kg, 0,1 m³, NF R$ 2.000.

```text
pesoConsiderado = maior(22; 0,1 × 300 = 30) = 30 kg  → faixa 0–30
base       = 45 + (2.000 × 0,5%) + 0 + 0 = 55,00
adValorem  = maior(4,00; 3) = 4,00       gris = maior(6,00; 5) = 6,00
pedagio    = teto(30/100) × 4,50 = 4,50  tas = 3,00   tda = 25,00
subtotal   = 97,50
icms       = 97,50 / 0,88 − 97,50 = 13,30
total      = 110,80
```

**B. Percentual, "Maior valor", com coringa e emergencial.** `guaranteedRatePerKg` 0,90; `freightPercent` 1,8; mínimo R$ 60;
mesmas GRIS/Ad Valorem/pedágio; emergencial 2%; ICMS 7%. Coringa "Taxa de entrega": R$ 0,10/kg, franquia 100 kg, mínimo R$ 12.
CT-e: 150 kg, NF R$ 5.000.

```text
base       = maior(150 × 0,90 = 135,00; 5.000 × 1,8% = 90,00; 60,00) = 135,00
adValorem  = 10,00    gris = 15,00    pedagio = teto(150/100) × 4,50 = 9,00
coringa    = acima da franquia → maior(12; 150 × 0,10 = 15,00) = 15,00
subtotalSemEmergencial = 184,00
emergencial = 184,00 × 2% = 3,68      subtotal = 187,68
icms       = 187,68 / 0,93 − 187,68 = 14,13
total      = 201,81
```

**C. Faixa aberta com excedente.** Faixa 100,001 kg sem teto, `bandValue` 120, `excessPerKg` 1,10, sem limiar. CT-e 180 kg.

```text
limiar     = 100 (weightMin arredondado para baixo)
excedente  = (180 − 100) × 1,10 = 88,00
base       = 120 + 0 + 88 + 0 = 208,00   ("Sem regra")
```

## 8. Homologação

1. Tabela por faixa de peso com 3 rotas → `active`; cotação (5.5) dos exemplos 7.13 A e C bate.
2. Tabela percentual com coringa e emergencial → cotação do exemplo 7.13 B bate.
3. Destino com GRIS próprio e outro com GRIS `0` → o primeiro usa o do destino, o segundo a generalidade.
4. TDE: o mesmo CT-e com e sem CNPJ cadastrado → diferença exata do `value`.
5. Faixa de CEP: a mesma cidade com dois CEPs → cada um na sua faixa; sem CEP → linha sem faixa.
6. Tabela principal e alternativa na mesma origem → cada cotação usa só as faixas da sua tabela.
7. Canal `AMBOS` → cota para pedido de atacado e de B2C.
8. Publicação com `validFrom` futuro → `scheduled`; no dia, `active`, e a versão anterior `superseded`.
9. Faixa com buraco de peso → `422 WEIGHT_GAP`; a versão anterior continua valendo.
10. `routeName` em `rates` sem rota → `422 RATE_WITHOUT_ROUTE`.
11. Reenvio do mesmo `requestId` e corpo → a mesma publicação, nada duplicado.
12. `version` antiga → `422 VERSION_OUTDATED`.
13. Origem com 60.000 rotas e 600.000 faixas em partes de 5.000 → `active` em até 15 minutos.
14. Encerrar vigência (5.7) → cotação depois de `validTo` devolve `NO_ROUTE`.
15. Tela do OMS: tabela integrada aparece somente leitura, com "publicada pelo AMD, versão N, por <nome>".

## 9. Pontos em que o OMS provavelmente precisa se adaptar

Levantados a partir de como o AMD gera hoje a planilha de Fretes/Rotas do OMS. **Pedimos à Verum que responda cada item: já
suporta, vai suportar, ou não vai suportar (e qual a alternativa).**

1. **Taxas por destino como dado, não no nome da rota.** Hoje, para caber na planilha, o AMD escreve TDA, TDR, TRT, SUFRAMA,
   GRIS, Ad Valorem e coringas dentro do nome da rota (`SC-INT1 - TDA 25 - ADV 0,5%`) e ainda gera cópias da rota "sem a taxa"
   para escolha manual. Com a API, a taxa vem estruturada em `destinationFees` e a rota leva só o nome.
2. **"Sem regra" soma o frete mínimo** (7.3). Confirmar que o OMS soma e não usa como piso.
3. **Pedágio por fração iniciada de 100 kg** (7.7), não proporcional ao peso.
4. **GRIS e Ad Valorem por destino**, cada um com percentual e mínimo, valendo só quando maior que zero (7.7).
5. **Taxas coringa** com percentual + mínimo, R$/kg com franquia, fixo e por fração de peso (7.8). Se o OMS não tiver
   estrutura para coringas, dizer o mais próximo que tem.
6. **TDE por CNPJ do destinatário** (7.6).
7. **Taxa emergencial** em % sobre o subtotal, antes do ICMS (7.12).
8. **ICMS por dentro com alíquota por UF de destino enviada pelo AMD** (7.12).
9. **Composição "peso + percentual"** nas tabelas percentuais (7.4).
10. **Faixa de CEP dentro da mesma cidade** (7.9).
11. **Tabela alternativa** na mesma origem e canal, com vigência própria (7.10): como o OMS escolhe entre principal e
    alternativa hoje?
12. **Canal `AMBOS`** (7.11).
13. **Vigência agendada e troca atômica** da tabela inteira (5.3).
14. **Precisão**: valores com 4 casas e sem arredondamento intermediário; peso com 3 casas (`50.001` = 50,001 kg).
15. **Bloqueio de edição** na tela do OMS para tabelas integradas.

## 10. O que fica só no AMD (não vai para o OMS)

- Custo de transferência das tabelas HUB (é custo de comparação na simulação, não é cobrado no CT-e).
- Regras de auditoria: aceite de CT-e pelo canal invertido, equivalência de origens (ex.: Serra ≡ Vitória), tolerâncias.
- Tabelas de lotação (dedicado/DIST).
- Histórico de rodadas, simulações e saving da negociação.

## 11. Checklist do assistente de código (lado Verum)

- [ ] Rotas 5.1 a 5.7 no papel do cliente `amd-log`; qualquer outra continua `403`.
- [ ] Publicação em partes; nada muda no OMS antes do `commit`.
- [ ] `commit` valida o conjunto inteiro (5.3.1) e ativa de forma atômica, na data de `validFrom`.
- [ ] Idempotência por `requestId`; mesma página reenviada substitui a anterior.
- [ ] Motor de cálculo implementado regra a regra da seção 7; cotação (5.5) devolve todos os componentes.
- [ ] Os três exemplos de 7.13 batem centavo a centavo.
- [ ] Tabela integrada somente leitura na tela, com versão e responsável.
- [ ] Decisão de erro sempre por `code`; `details` com linha e campo.
- [ ] Resposta à seção 9, item por item.
