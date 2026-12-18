# Laudo técnico — Validação automática de devolutivas

Data: 18/12/2026 · Branch: codex · Piloto: WM LOGISTICA

## O que foi entregue

Para cada divergência de `fatura_cte_divergencias` com `resposta = 'NAO_CONCORDO'` e status `PENDENTE` (ou nulo), o sistema recalcula o CT-e com as regras corrigidas:

- **Bateu com o cobrado (tolerância R$ 0,05):** `status_validacao = 'ACEITO'`, `validado_por = 'Validação automática'`, `validado_em = now()` e o motivo em `observacao_validacao`.
- **Não bateu:** continua `PENDENTE`. A `observacao_validacao` recebe o valor recalculado e a diferença restante.
- **CT-e complementar:** continua `PENDENTE` com a observação `CT-e complementar – depende de aprovação`.
- **Fatura com status `PAGA*`:** não é alterada. Só aparece numa lista à parte, na prévia.
- **Fatura com todas as divergências aceitas:** a confirmação passa a `APROVADO` (`fecharConfirmacaoSeResolvida`), e a fatura fica apta a liberar. O histórico da fatura recebe o evento `VALIDACAO_AUTOMATICA_DEVOLUTIVAS`.

## Regras e onde foram aplicadas

Todas as regras puras estão em `src/utils/regrasCorrigidasAuditoria.js`. O motor da auditoria normal e a validação usam as mesmas funções, então o erro não volta.

| # | Regra | Função | Onde é aplicada |
|---|-------|--------|-----------------|
| 1 | `canal_original` de marketplace ou e-commerce (Mercado Livre, Shopee, Magazine Luiza, Carrefour, Amazon, Via Varejo, Cantu Pneus, B2C) vira canal **B2C**, antes do canal padrão da transportadora | `aplicarCanalMarketplace` | `processarCte` em `auditoriaCteProcessamentoService.js`. É a porta de entrada de todo recálculo e da auditoria normal. O resultado grava `detalhes_calculo.regras_corrigidas.canal_marketplace`. |
| 2 | Destino em CD Cantu (Itupeva, Itajaí, Barueri) com origem em outra cidade: a rota é buscada pela cidade de coleta | `ehColetaReversaCantu` | `processarCteComMotorSimulador`. Nesse caso a tentativa invertida (CD → cidade de coleta, pelo IBGE de origem do CT-e) vai **primeiro**, e a direta vira reserva. |
| 3 | `TDA nn` no nome da rota (ex.: "UNICO - TDA 30") aplica a TDA mesmo sem registro em `taxas_especiais` | `taxaDestinoComTdaDaRota` | `calcularItem` em `calculoFrete.js` (motor do simulador, o principal) e no motor de contingência da auditoria. Se `taxas_especiais` trouxer TDA, ela continua mandando. |
| 4 | Origem e destino no mesmo município: sem ICMS de 18%; usa a alíquota da generalidade da tabela, ou 12% se a tabela não informar | `icmsMesmoMunicipio` | Os mesmos dois motores. Alíquota manual da tabela e exceção cadastrada por transportadora, cidade ou canal continuam valendo. |
| 5 | CT-e complementar (peso 0 e valor de NF 0) não é recalculado por tabela | `cteComplementarSemPeso` | `decidirLinha` em `validacaoAutomaticaDevolutivasService.js` (só na validação). |

## Arquivos alterados

- `src/utils/regrasCorrigidasAuditoria.js` (novo): as regras puras.
- `src/services/validacaoAutomaticaDevolutivasService.js` (novo): `analisarDevolutivasAutomaticamente` não grava nada. `gravarValidacaoAutomatica` só roda depois da confirmação.
- `src/components/ValidacaoAutomaticaDevolutivas.jsx` (novo): botão, prévia e confirmação.
- `src/services/auditoriaCteProcessamentoService.js`: regras 1 a 4 no motor.
- `src/utils/calculoFrete.js`: regras 3 e 4 no motor do simulador.
- `src/services/divergenciaPortalService.js`: `fecharConfirmacaoSeResolvida` passou a ser exportada.
- `src/pages/CentralAuditoriaFretesPage.jsx`: o botão aparece no painel de devolutivas da fatura e na lista de Faturas, quando há transportadora filtrada.

## Interface

1. **Por fatura:** o botão "Validar devolutivas automaticamente" aparece no painel "Devolutiva do fornecedor por CT-e" quando há "Não concordo" pendente.
2. **Por transportadora:** na lista de Faturas, ao escolher a transportadora no filtro.
3. A prévia mostra:
   - quantos CT-es serão aceitos, com o valor cobrado;
   - quantos continuam pendentes, com o valor e a diferença restante;
   - a tabela CT-e a CT-e, com o motivo;
   - as faturas PAGAS, à parte.
4. Só grava em "Confirmar e gravar".

## Verificação

- Checagem de parse com esbuild: OK nos 7 arquivos.
- As funções puras foram exercitadas em Node: marketplace → B2C, INTERCOMPANY preservado, coleta reversa, TDA da rota, ICMS no mesmo município e complementar.
- **Não testado com dados reais nem logado.** Falta rodar a prévia numa fatura da WM e conferir os CT-es.

## Premissas e pontos de atenção

- **Valor da TDA:** "TDA 30" foi lido como R$ 30,00, porque `taxaDestino.tda` é valor fixo no motor. Se na tabela da WM for percentual, é preciso ajustar `tdaDoNomeRota`.
- **Alíquota do mesmo município:** a regra lê `aliquotaIcms`, `aliquota_icms`, `icmsPercentual`, `icms_percentual` e `icms` da generalidade da tabela. Se nenhuma estiver preenchida, usa 12%.
- **Regra 1 e outros canais:** não sobrescreve INTERCOMPANY, REVERSA nem LOTAÇÃO, que têm fluxo próprio. Remova `LOTACAO` do filtro em `aplicarCanalMarketplace` se quiser o contrário.
- **Regra 2 e CD como destino comum:** a identificação do CD é só pelo nome da cidade de destino. Um cliente comum em Itupeva, Itajaí ou Barueri, com origem em outra cidade, também tenta a rota invertida primeiro. Se ela não calcular, cai na rota direta como antes. Se aparecerem falsos positivos, restringir por CNPJ do destinatário.
- **Motor de contingência (CT-e sem peso):** recebeu as regras 1, 3 e 4. A regra 2 (ordem das tentativas) só vale no motor principal.
- **Cálculo não regravado:** a validação não regrava `auditoria_cte_resultados`. A fatura só mostra o novo cálculo depois de um recálculo normal dela. O valor recalculado fica registrado em `observacao_validacao`.
- **Nova coluna no cálculo:** `detalhes_calculo.regras_corrigidas` é adicionado só nos CT-es afetados pela regra 1. Nenhuma migration é necessária.
- **Reprocessamento da auditoria:** a mudança nos motores afeta qualquer recálculo futuro. CT-es auditados antes seguem com o resultado antigo até serem recalculados.
