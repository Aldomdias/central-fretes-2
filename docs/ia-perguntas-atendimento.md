# Atendimento das "Perguntas para a IA"

A tela **Automação → Perguntas para a IA** recebe dúvidas e pedidos da equipe, com anexos. Quem pergunta escolhe
**quem atende** em cada pergunta (campo `atendente`), e pode trocar ao reabrir:

| Atendente | Quem processa | O que faz |
|---|---|---|
| **Claude** (padrão) | IA do Aldo, nesta máquina, de hora em hora, com o script `scripts/ia-perguntas-atender.mjs` | Tudo: dúvidas, formatação de tabela (inclusive PDF/imagem), análises, relatórios |
| **OpenAI** / **Kimi** | Agente da nuvem `api/ia-perguntas.js`: acionado na hora do envio e pelo cron (minuto 5 de cada hora) | Dúvidas consultando a base. Formatação de tabela em planilha no modelo Verum, com o mesmo prompt da Importação IA de tabelas; devolve os xlsx de rotas e fretes e um de conferência |
| **ADA** (local) | Worker `scripts/ada-worker.mjs` na máquina local, sem nuvem. Ver `docs/ada.md` | Dúvidas de fatura e CT-e, com evidências e trilha do cálculo |

Análise/estudo fica sempre com o Claude. O script só lista as perguntas do Claude (`--todas` mostra tudo).
As chaves usadas são as mesmas da Importação IA de tabelas: `OPENAI_API_KEY` e `KIMI_API_KEY` no Vercel. Sem a chave,
a pergunta vai para Erro com o aviso.

## Rotina de cada passagem

```powershell
node scripts/ia-perguntas-atender.mjs listar
node scripts/ia-perguntas-atender.mjs pegar 12
# ... trabalha em _saida/ia-perguntas/12/ (entrada/ tem os anexos e conversa.json) ...
node scripts/ia-perguntas-atender.mjs responder 12 --texto-arquivo _saida/ia-perguntas/12/resposta.md --anexo _saida/ia-perguntas/12/saida/tabela-rotas-verum.xlsx --anexo _saida/ia-perguntas/12/saida/tabela-fretes-verum.xlsx
```

- `pegar` marca a pergunta como **Em andamento** e já avisa o solicitante na conversa que o trabalho começou. O texto é um
  padrão por tipo de pedido, ou o seu com `--aviso "..."`. Depois baixa os anexos e a conversa. Pergunta em andamento continua
  no `listar` como "EM ANDAMENTO (ja comecei)": retome por ela antes de pegar novas.
- `andamento <n> --texto "..." [--anexo parcial.xlsx]` posta uma atualização parcial, com arquivos se quiser (ex.: "rotas prontas, faltam os fretes"), sem encerrar.
- **Toda entrega em arquivo vai anexada**: tabela formatada, relatório, planilha de análise, PDF. Use `--anexo` uma vez por arquivo, no `responder` ou no `andamento`. O usuário baixa direto na conversa.
- `responder` sobe os arquivos de resposta e grava a mensagem como "IA (Claude)". Opções:
  - `--status AGUARDANDO_HUMANO` quando depende de alguém da equipe, como uma decisão, um dado que falta ou uma correção no sistema;
  - `--tipo DUVIDA|PROBLEMA_DADOS|BUG_SISTEMA|MELHORIA|TAREFA|OUTRO`, `--prioridade BAIXA|MEDIA|ALTA`;
  - `--acao "..."`: o que a equipe deve fazer. `--resumo "..."`: uma linha de resumo.
  - `--consultas-arquivo consultas.json`: as consultas que resolveram, em `[{"ferramenta":"consultar_tabela","args":{...},"linhas":12}]` (`args` com tabela, colunas, filtros). **Enviar sempre que consultar o banco**: depois de aprovada, a resposta ensina a ADA.
- Se não der para concluir na passagem, use `devolver <n>` para a pergunta voltar para a fila.
- Quando o usuário replica, a pergunta volta para **PENDENTE** com a conversa inteira. Leia tudo antes de responder.

Regras:
- Responder sempre em português, de forma objetiva.
- Não alterar dados de produção para "resolver" uma pergunta (faturas, tabelas publicadas, status). O que exigir alteração
  vai com `--status AGUARDANDO_HUMANO` e a ação descrita, a menos que o Aldo autorize na conversa.
- Nunca inventar dados. Se faltar algo, diga o que procurou e peça o que falta. O usuário pode responder na própria tela.

## Tipos de pedido

### Dúvidas (fatura, auditoria, CT-e, AMD)
Consultar o banco. Para "por que não auditou a fatura X", aplique as regras do Robô Auditor:
- status elegível;
- transportadora ativa em `auditor_robo_transportadoras`;
- `data_inicio`;
- execução em `auditor_robo_execucoes`;
- tentativas "nao_concluiu" em `auditor_robo_rodadas`;
- se a fatura é só de NFS-e.

`api/ia-perguntas.js` (`diagnosticarFatura`) tem o passo a passo em código.

### Formatar tabela (modelo Verum / AMD)
O usuário anexa a tabela no layout da transportadora. A entrega são os arquivos prontos para subir no sistema.

**Pedidos vindos do Portal de tabelas fracionado** (campo `origem.tipo = FRACIONADO_PORTAL`): a equipe clica em
"Formatar com IA" numa tabela própria enviada pelo transportador. O pedido chega com os arquivos do canal, nomeados
`[TABELA]` (preços), `[DESTINOS]` (cidades, rota/região, prazo e taxas por destino) e `[GENERALIDADES]` (opcional). O texto
traz o canal, as origens, a vigência, o ICMS e as generalidades digitadas. Use os destinos para as rotas e a tabela para os
fretes. A resposta com os anexos aparece sozinha no portal, no card do convite, então não é preciso fazer mais nada.

1. **Referência do que já existe:** procure a tabela vigente da transportadora. Ela está nas tabelas `transportadoras` →
   `origens` → `rotas` / `cotacoes` / `generalidades`. Procure também nas negociações: `tabelas_negociacao`,
   `tabelas_negociacao_itens` e `tabelas_negociacao_taxas_destino`. Elas mostram como a transportadora já foi cadastrada:
   nomes de cotação/praça, faixas, taxas, canal e código da unidade.
2. **Layout Verum** (o mesmo que o sistema exporta e importa):
   - *Rotas*: Nome da transportadora, Código da unidade (`0001 - B2C` / `0001 - B2B`), Cotação, Código IBGE Origem, Código IBGE
     Destino, CEP inicial, CEP final, Método de envio, Prazo de entrega, Início da vigência, Término da vigência.
   - *Fretes*: Nome da transportadora, Código da unidade, Regra de cálculo, Rota do frete, Peso mínimo, Peso limite, Excesso de
     peso, Taxa aplicada, Frete percentual, Frete mínimo, Composição do frete, Início da vigência, Fim da vigência.
   - O código está em `src/utils/importacao.js` (`sheetRowsForTipoVerum`). O pacote xlsx oficial aceito pela Verum é gerado por
     `src/utils/verumXlsx.js`.
3. **Regras que já deram problema:**
   - números de planilha passam por `parseNumeroPlanilha` (milhar em formato US);
   - IBGE de municípios homônimos é checado pela UF;
   - o prefixo da rota tem de bater com a cotação;
   - ad valorem não pode ser cobrado em dobro;
   - prazo ausente vira 999 e é registrado como gap;
   - vigência só a informada, sem supor.
   - Taxas gerais (GRIS, pedágio, TAS, TDA…) vão para generalidades, nunca na rota.
4. **Exemplos de entregas anteriores:** pastas `tabelas-black-corrigidas-2026-11-26/` e `verum-latam-itajai-2026-11-26/`, além dos
   scripts `scripts/converter-generalidades-vera-*.cjs`.
5. **Resposta:** anexe os xlsx (rotas e fretes, e generalidades se houver) e um resumo com cobertura, gaps e premissas
   adotadas. Se algo depender da transportadora (prazo, praça sem IBGE), liste o que falta.

### Análises
Trabalhe com o anexo e/ou com a base: realizado em `realizado_local_ctes` (filtrar por uf, canal e período, sem ilike em
cidade), faturas e tabelas. A entrega é um xlsx com as abas de dados mais o texto com as conclusões. Deixe as premissas
explícitas.

### Tarefa fixa: conferência diária "faturas do e-mail x AMD"
Toda segunda a sexta, a partir das 8h, o agendador (`api/ia-perguntas.js`, tabela `ia_tarefas_fixas`) cria na fila uma
pergunta "Tarefa fixa" para o Claude. Ela já vem com a **janela de datas** (o dia anterior; segunda-feira cobre sexta e o fim de
semana) e as **caixas** (faturas e EDI, editáveis no painel).

1. `pegar <n>`. Depois, nas caixas indicadas, levante **todas** as faturas de frete recebidas na janela: corpo do e-mail,
   anexos PDF/XML e arquivos DOCCOB/EDI. Uma linha por fatura, com: `recebido_em`, `caixa` (FATURAS/EDI), `tipo`
   (FATURA/DOCCOB/BOLETO), `remetente`, `assunto`, `transportadora`, `cnpj`, `numero_fatura`, `valor`, `vencimento`.
   Pode repetir a mesma fatura (fatura + DOCCOB): o script junta.
2. Grave em CSV ou JSON e rode o comando abaixo, usando o `--inicio`/`--fim` que vem na pergunta:
   `node scripts/conferencia-faturas-email.mjs gravar arquivo.csv --pergunta <n> --inicio AAAA-MM-DD --fim AAAA-MM-DD`.
   O script compara com a AMD (número + raiz do CNPJ; sem CNPJ, número + nome), atribui o auditor (o da fatura ou o da
   carteira), reconfere as pendências antigas e gera `resposta.md` e o xlsx. No fim, ele imprime o comando `responder`.
3. Responda com o comando impresso. O painel **Automação → Robôs → Faturas do e-mail x AMD** mostra as pendências por
   auditor, e cada auditor marca o que já tratou.

Sem acesso ao script: anexe a lista **completa** (CSV, XLSX ou JSON) na pergunta e use "Responder como equipe e encerrar". A
tela compara com a AMD e grava. Sem lista, o pedido fica em "Precisa da equipe" e os dias entram no próximo (até 10 dias).
O painel também aceita a lista em "Importar lista dos e-mails".

Não marque nada como tratado pelo auditor nem altere faturas: a IA só levanta e confere.
