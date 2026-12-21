# Laudo técnico — Reforma Tributária (PIS/Cofins → CBS/IBS)

Data: 19/12/2026 · Branch `codex` · **Tudo local: sem commit, push ou deploy.** Migration **pendente**.

## 1. Arquitetura do motor

- **Função central:** `calcularFreteReforma` em `src/utils/reformaTributaria.js` (módulo puro, roda em tela, Web Worker e teste).
- **Ponto único de ligação:** `calcularFretePercentual` e `calcularFreteFaixaPeso` (`src/services/freteCalcEngine.js`). Todo cálculo por tabela fracionada passa por elas. Nenhuma tela reimplementa a regra.
- **Valores da tabela nunca são alterados** pelo cálculo. `subtotal` segue sendo o frete da tabela sem ICMS; com a regra ativa, `total` vira o bruto com CBS/IBS.
- **Saída:** o objeto `reforma` acompanha cada item calculado (campos do enunciado, mais `total_sem_reforma` = tarifa antes).
- **Data de referência:** auditoria usa a emissão do CT-e; simulações usam o seletor "Data de referência" (padrão hoje).
- **Segurança:** sem a migration (ou sem contexto carregado) a camada fica desligada e o cálculo é igual ao atual.
- **Precedência:** ajuste da tabela > transportadora > default global do regime.
- **Efetivação:** cria a versão como tabela alternativa da própria origem (prefixo interno `__REFORMA__`), com os valores × fator e vigência. A original fica intacta e vale para CT-es anteriores.
- **Ranking:** ordena pelo custo líquido Cantu quando a regra está ativa.

## 2. Telas e pontos ligados ao motor

| Ponto | Como |
|---|---|
| Auditoria CT-e: recálculo, processamento do mês, por chave/fatura, devolutivas | pelo motor, data = emissão |
| Auditoria: colunas, filtros e Excel | painel "Reforma Tributária" (Auditoria CT-e e detalhe da fatura); colunas também no "Exportar CT-es detalhado" |
| Simulador (simples, rotas, realizado) | motor + seletor de data; selo/custo líquido no card simples e no ranking |
| Simulador Reversa, Realizado, Realizado Local | motor + seletor + selo |
| Perda no Realizado, E-commerce (resimulação) | motor (contexto enviado ao Web Worker); Perda tem seletor |
| Oportunidade de Origem, Oportunidade por Transportadora, Simular Saída, Tabela Padrão B2C | motor + seletor (sem selo por linha) |
| Teste rápido de transportadora, simulador de Negociações, ADA | motor (herdam automaticamente) |
| Provisão | não calcula por tabela (ver item 4) |
| Ferramentas > Reforma Tributária | regra global, alíquotas com vigência, carga em massa, histórico |
| Transportadora > Reforma tributária | regime, %, flag, propagação, tabelas, voltar a herdar, efetivar |
| Generalidades da origem | CBS e IBS somente para consulta |

## 3. Testes de aceite (`test/reformaTributaria.test.js`) — 10/10 passam

| # | Cenário | Resultado |
|---|---|---|
| 1 | Lucro Real | 65,37 / 6,86 / 9,85 / 82,08 / 65,37 ✔ |
| 2 | Presumido 3,65% + 5,81% | igual ao 1 ✔ |
| 3 | Presumido WM | 69,40 / 7,29 / 10,46 / **87,15** / 69,40 — o enunciado cita 87,14; a conta exata é 87,147 |
| 4 | Tabela pós-reforma | sem redução, 6,86 / 82,08 ✔ |
| 5 | Flag desligado | 72,03 / 7,56 / 90,45 ✔ |
| 6 | CT-e de 31/12/2026 | cálculo atual, colunas vazias ✔ |
| 7 | Propagação | 2 herdam, 1 ajustada listada, pós intocada ✔ |
| 8 | Efetivar | versão × 0,9075; CT-e de 2026 na original ✔ (lógica; a gravação no banco não foi executada) |
| 9 | Mesma rota | auditoria, simulação, realizado e função central iguais ✔ (provisão não se aplica) |

Build (`vite build`, parse do JSX por esbuild): ok. App abre sem erro no console; **as telas novas não foram testadas logado**.
O restante da suíte tem 29 falhas: 28 iguais às de antes da mudança e 1 do worker da ADA, que depende do `.env` local.

Para rodar o teste 1–9 é preciso empacotar com esbuild (`import.meta.env` não existe no Node puro).

## 4. Decisões e limites (conferir)

1. **Auditoria decide pela tarifa depois da reforma** (decisão de 19/12). Desligável em Ferramentas; a tarifa anterior fica na memória e numa coluna.
2. **Sem regime cadastrado:** não há redução, mas o CBS/IBS é calculado a partir do início.
3. **Provisão** estima pelo % de frete real dos CT-es da competência, não por tabela; CT-es pós-reforma já trazem o efeito. Só foi ajustado o "sem impostos" (CT-e a partir do início deduz ICMS e CBS/IBS, não PIS/Cofins).
4. **Lotação** (cotação, DIST, tabelas de lotação) **não** foi ligada.
5. **Reimportar preço já líquido em origem antiga** após 2027 deixa a tabela como "Pré-reforma" e reduz duas vezes: mude o tipo para "Pós-reforma". Origens e negociações *novas* já nascem pós (trigger).
6. **Negociações:** herdam a transportadora, mas não têm tela própria para o tipo/ajuste nem "Efetivar".
7. **TDE** (cadastrada na transportadora) e **custo de transferência HUB** não entram na nova versão efetivada.
8. **"Economia × realizado"** nos simuladores compara o bruto simulado com o valor pago no CT-e. Simulando 2027 sobre CT-es de 2026, a comparação mistura os dois regimes.
9. Comparações **entre origens diferentes** (Oportunidade de Origem) seguem ordenando pelo bruto.
10. **Robô auditor (servidor):** rodar `npm run build:robo` na hora da subida. Não foi feito agora porque o pacote está desatualizado e levaria outras mudanças junto.

## 5. Ordem para testar

1. Aplicar `supabase/migrations/20261219_001_reforma_tributaria.sql`.
2. Ferramentas > Reforma Tributária: conferir alíquotas e aplicar os regimes.
3. Simular com data de referência 2027 e comparar com os exemplos.
4. Testar "Efetivar reforma" numa transportadora pequena.
