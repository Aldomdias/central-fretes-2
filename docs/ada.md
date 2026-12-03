# ADA (Assistente Digital AMD)

O perfil de decisão do Aldo, a experiência consolidada do projeto e a precedência das fontes estão em
[`docs/ada-dossie-aldo.md`](ada-dossie-aldo.md). O núcleo recebe a versão operacional desse conhecimento por
`api/_adaPerfilAldo.mjs` e `api/_adaConhecimentoFretes.mjs`; o dossiê completo permanece legível e auditável.

A ADA é mais um atendente da tela **Automação → Perguntas para a IA**. Ela roda na máquina local, sem custo por
pergunta e sem provedor remoto. Não há migration: o campo `ia_perguntas.atendente` já aceita `ADA`.

## Situação em 02/12/2026

| Item | Situação |
|---|---|
| Atendente na tela, avatar e balões | Feito; visto no navegador em desktop e celular, com dados simulados |
| Consulta, trilha do CT-e, evidências, base de conhecimento | Feito; conferido com dados reais em leitura, sem o modelo |
| Worker e runtime | Código pronto; testado só com banco e runtime simulados |
| Modelo local | Executado e medido na máquina real (abaixo) |
| Ligar, desligar, status e passe do worker na fila | Executados. Perguntas reais #20 a #22 já passaram pela fila |

## Máquina

| | |
|---|---|
| Sistema | Windows 11 Home 10.0.26200 |
| CPU | AMD Ryzen 7 5825U, 8 núcleos / 16 threads |
| RAM | 15,4 GB, com 0,9 a 1,3 GB livres na hora da leitura (uso alto de navegador e aplicativos) |
| GPU | Radeon integrada; 0,5 GB de memória dedicada informada pelo Windows. Sem NVIDIA |
| Disco C: | cerca de 260 GB livres |

A RAM livre é o principal risco: com os aplicativos abertos, o menor modelo já não cabe inteiro no que estava livre.

## Runtime e modelos

Arquivos em `%USERPROFILE%\amd-ada` (ex.: `C:\Users\aldom\amd-ada`), fora do repositório, com SHA-256 igual ao publicado na origem.
> **Nota:** o app Claude (MSIX) redireciona `%LOCALAPPDATA%` para uma pasta de pacote. Para evitar conflito com o atalho do Windows, a pasta padrão passou a ser `%USERPROFILE%\amd-ada`. Ligar pelo atalho `ligar.cmd` garante que `ADA_DIR` aponte para o lugar certo.

| Arquivo | Origem | Licença | Tamanho | SHA-256 |
|---|---|---|---|---|
| `llama-b12927-bin-win-vulkan-x64.zip` | GitHub `ggml-org/llama.cpp`, release b12927 | MIT | 38 MB | `c46118e5519f1b5f3718f6326cf3fb68bfc1b7e0dfd103ee70ace4a95f086ad8` |
| `Qwen3-1.7B-Q8_0.gguf` (padrão) | Hugging Face `Qwen/Qwen3-1.7B-GGUF`, rev. `90862c4b` | Apache 2.0 | 1,8 GB | `061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a` |
| `Qwen3-4B-Q4_K_M.gguf` | Hugging Face `Qwen/Qwen3-4B-GGUF`, rev. `bc640142` | Apache 2.0 | 2,5 GB | `7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5` |

MIT e Apache 2.0 permitem uso comercial. O 1,7B é o padrão: foi mais rápido, ocupa menos RAM e o 4B não acertou mais nos casos testados.
O llama.cpp foi escolhido por rodar sem instalador, aceitar `chat/completions` com ferramentas e permitir `--offline`.

Para instalar em outra máquina: extrair o zip em `%USERPROFILE%\amd-ada\llama` e pôr o `.gguf` em
`%USERPROFILE%\amd-ada\modelos`.

### Medição na máquina real (02/12/2026, aplicativos abertos)

`llama-bench`, entrada de 512 tokens e saída de 32, uma repetição, em tokens por segundo:

| Modelo | GPU (camadas) | Leitura | Escrita |
|---|---|---|---|
| 1,7B Q8 | 0 | 87 | 11,2 |
| 1,7B Q8 | 99 | 146 | 13,4 |
| 4B Q4_K_M | 0 | 42 | 5,3 |
| 4B Q4_K_M | 99 | 57 | 8,6 |

Com 0 camadas, o build Vulkan ainda pode usar a GPU em parte da leitura. O padrão é 99 camadas.

| Pergunta real (sem gravar na fila) | 1,7B | 4B |
|---|---|---|
| CT-e 7118 | 24 s | 42 s |
| CT-e 475052 (TAM) | 21 s | 37 s |
| Fatura 10555396 | 37 s | 49 s |
| Faturas que entraram hoje (sem modelo) | 1 s | 2 s |
| Fatura inexistente (sem modelo) | 1 s | 1 s |
| Faturas da WM hoje (modelo escolhe a consulta) | 30 s | 68 s |

Memória do processo: pico de 3,2 GB no 1,7B e 3,7 GB no 4B. **A RAM livre do Windows caiu para 0,4 a 0,5 GB** durante os testes. Para uso diário,
fechar aplicativos ou ampliar a RAM. A porta ficou só em `127.0.0.1`.

O que a medição mostrou e foi corrigido:
- Com casos antigos no contexto, o 1,7B afirmou que faltava ICMS quando ele já estava no cálculo. Casos antigos agora saem à parte, com data, e não vão para o modelo.
- O modelo contou "hoje" em UTC. A contagem simples do dia passou a ser feita em código.
- O modelo esqueceu o `%` no filtro de nome e afirmou "nenhuma fatura da WM". O `%` é completado, e consulta vazia não vira afirmação.
- A fatura 10555396 tem laudo do robô com desconto de R$ 1.554,96, mas o calculado gravado hoje está acima do cobrado. A ADA agora alerta esse conflito.

A explicação ainda repete informação, e o 1,7B chama de "coincide" o que está dentro da tolerância. O 4B concluiu "não está correto" sem prova na fatura.
Quando o modelo escolhe a consulta, a resposta sempre vai para conferência da equipe. A amostra é pequena e não garante qualidade.

## Uso

- `scriptsda-controle.cmd` abre uma janela com a situação (verde ligada, laranja incompleta, vermelha desligada), a última pergunta e os botões Ligar e Desligar.
- Ligar e desligar por comando: `scripts\ada-iniciar.cmd` e `scripts\ada-parar.cmd`. O worker precisa do `.env` na raiz do projeto.
- `node scripts/ada-worker.mjs status | uma-vez | testar "pergunta"`. Logs em `%USERPROFILE%\amd-ada`. Para ligar, prefira o atalho `C:\Users\aldom\amd-ada\ligar.cmd` (abre fora do app Claude e define `ADA_DIR` corretamente).
- O runtime escuta só em `127.0.0.1:8791`, com chave aleatória a cada início. O worker recusa qualquer endereço que não seja local.
- Runtime fora do ar: a pergunta vai para **Erro** com a orientação de ligar e usar "Reenviar para a IA". Nada vai para a nuvem.
- Worker desligado: a pergunta fica na fila. Passados 10 minutos, o balão avisa.
- A pergunta presa em análise por mais de 20 minutos (worker caiu) é retomada.

| Variável | Para que serve |
|---|---|
| `ADA_MODELO` | Arquivo `.gguf` (padrão `Qwen3-1.7B-Q8_0.gguf`) |
| `ADA_DIR`, `ADA_PORTA`, `ADA_THREADS`, `ADA_CONTEXTO`, `ADA_GPU_CAMADAS`, `ADA_INTERVALO_S` | Ajustes de execução |
| `ADA_CONHECIMENTO=todos` | Libera a base de conhecimento inteira para qualquer solicitante (ver Permissões) |
| `ADA_FORMATAR_TABELA=1` | Formatação pelo modelo local (experimental). Desligado: faz a triagem |

## Triagem de tabela

Em "Formatar tabela", a ADA lê a planilha anexada e responde em segundos, **sem usar o modelo** (`scripts/ada/tabelas.mjs`):

- reconhece o formato: Verum/MD, template Cantu percentual ou por faixa, portal fracionado, taxas, generalidades, lotação, faixas em linha e matriz própria;
- mostra o que leu e o que entendeu, com a fonte (pedido, ficha, planilha);
- confere rota x frete, praça x cidade, IBGE x UF, faixas de peso e preço que cai quando o peso sobe;
- pede de uma vez o que falta. Nunca supõe origem, canal, vigência, excedente ou mínimo. As respostas na conversa são relidas.

Não converte, não gera arquivo e não grava no cadastro. PDF, imagem, arquivo acima de 40 MB e proposta em blocos de texto ela
não lê: pede a planilha ou passa para outra IA. Planilha com mais de 60 mil linhas é lida em parte, e ela avisa.

## Chat em todas as telas (só Gestão)

`AdaGlobal.jsx`, montado uma vez em `App.jsx`. Clique no robô ou **Alt+A** abre e fecha; Esc fecha. Usa a mesma fila `ia_perguntas`, sem rota nem
acesso novo: histórico das próprias conversas, anexos, Sim/Não, correções e passar para OpenAI, Kimi ou Claude, sempre por clique. Os avisos do
robô passam a ser só das conversas da própria pessoa. Os demais perfis seguem com a ADA em Perguntas para a IA.

A ADA não publica sinal de vida: desligada (fila parada há 3 min), demorando (6 min) e posição na fila são deduzidas da fila (`src/utils/adaChat.js`).
Com a fila vazia não dá para saber se ela está ligada, e o chat diz apenas que ela depende do computador. Pergunta na fila pode ser passada adiante;
se a ADA pegar no mesmo instante, a passagem é recusada. O robô não para sobre controles e some enquanto o chat está aberto.

## Como responde

1. Lê a última mensagem e extrai chave, CT-e ou fatura. Sem nada nela, usa a referência e as mensagens anteriores. Limite de 6 por resposta.
2. Consulta com as ferramentas **somente leitura** que a nuvem já usa, agora em `api/_iaAgente.mjs` (OpenAI, Kimi e ADA usam o mesmo código).
3. Monta o diagnóstico, os números e as evidências `[E1]` **em código**. Se houver mais de um documento com o número, pede confirmação.
4. O modelo local só escreve uma explicação curta. Se ela citar número ou evidência que não existe, é descartada e a resposta segue sem ela.
5. Sem referência na pergunta, o modelo escolhe as consultas. Número que não veio delas não é publicado, e a resposta vai sempre para conferência.

Limites: essa conferência pega números e fontes inventados, mas não uma frase errada sem número. Por isso a explicação sai
marcada para conferência. Fatura com mais de 50 CT-es não tem os valores somados.

### Trilha do CT-e

`src/utils/trilhaCalculoCte.js` lê o que o motor já gravou em `auditoria_cte_resultados.detalhes_calculo` e organiza: entrada,
tabela e vigência, regra, parcelas, resultado, motivo e evidência. Não recalcula e não altera `freteCalcEngine.js` nem o núcleo do
robô, então nenhum valor financeiro muda. Usa a tolerância padrão do Robô Auditor (R$ 1 acima, R$ 5 abaixo). A trilha fica em `ia_perguntas.consultas`.

Testa se a diferença fecha com ICMS, taxa emergencial ou peso do tracking e aponta IBGE incoerente com a UF. Quando nada fecha, diz
que a causa não foi comprovada. A vigência vem do cadastro **atual** da rota, da cotação e das generalidades; se o cadastro mudou depois do
cálculo, pode diferir da usada na época.

### Base de conhecimento

Entram sozinhas as perguntas **Respondidas** ou **Encerradas** por Claude, OpenAI, Kimi ou equipe; a avaliação "Não" tira na hora. Não entra o que ficou aguardando a equipe
(`precisa_humano`), em erro ou reaberto. Risco aceito pelo Aldo em 02/12/2026: sem avaliação, uma resposta errada pode virar referência até alguém marcar "Não". Resposta
da própria ADA só entra se alguém marcar como útil. A busca é por similaridade de texto (BM25), sem treino. A resposta mostra o número da pergunta, quem respondeu, a data e o começo da resposta.

Um caso antigo pode estar vencido. Exemplo real: a pergunta #5 diz que a Ferreira calculava sem ICMS, e em 02/12 o CT-e 7118 já sai com
ICMS. Por isso os dados atuais definem o diagnóstico, e o caso antigo é só referência.

O quadro **O que a ADA aprendeu** (gestão) lista essas respostas com autor, data e motivo (Sim, encerrada ou respondida) e permite retirar, o que muda
a avaliação para "Não". Sinaliza as que têm "Sim" mas ficaram para a equipe. A regra é uma só para o quadro e o worker (`src/utils/adaConhecimento.js`).

### Correções da conversa

- Depois de uma resposta de IA, a mensagem com cara de correção vem com **"É uma correção"** marcada; a pessoa pode mudar. Fica em
  `ia_perguntas.mensagens[].correcao` (sem migration), como PENDENTE, e a pergunta vai para a equipe.
- A gestão aprova na conversa (só para a transportadora do CT-e ou para todas) ou recusa. "O que a ADA aprendeu" lista as aprovadas e permite desfazer.
  Com a pergunta na fila ou em análise, não dá para decidir, para uma gravação não apagar a outra.
- A correção aprovada aparece como orientação, com autor e aprovador, nas perguntas parecidas de **qualquer** usuário.
- **Não muda valores nem diagnóstico.** Com CT-e ou fatura, também não vai para o modelo: no teste real o 1,7B inventou "ICMS destacado, conforme
  orientação da equipe". Sem referência, ela vai para o modelo, porque ajuda a escolher a consulta.
- Vale para correção de resposta de qualquer IA, mas só a ADA usa: Claude, OpenAI e Kimi não leem essas correções. A trava de gestão é da tela: com as políticas abertas (abaixo), não é barreira real.

### Contagem por vencimento

`scripts/ada/contagens.mjs` responde sem modelo perguntas como "quantas faturas vencem hoje e amanhã e não estão lançadas", com as regras do
Diagnóstico e tolerância a erro de digitação. Aceita nome de transportadora, agrupa por transportadora e entende continuação ("mostra quais
transportadoras e valores", "reenviar"). Se sobrar palavra que não entende, a pergunta segue para o modelo.
Veio das perguntas reais #21 (o modelo filtrou `created_at` e afirmou 20 vencendo) e #22 (sem resposta). Agora, se a consulta do modelo não filtra
vencimento, lançamento ou pagamento quando a pergunta pede, a resposta não é publicada.

Pedido de planilha gera um Excel (faturas, por transportadora, por auditor) anexado à resposta. O bucket de anexos é público (abaixo).
A mesma contagem é a ferramenta `faturas_por_vencimento`, disponível para ADA, OpenAI e Kimi.

### Passar para outra IA e aprender com todas

- Botões **"Não resolveu: passar para OpenAI / Kimi / Claude"** nas perguntas da ADA. É manual: só aí a conversa inteira vai para a nuvem. O prompt da nuvem manda
  responder o pedido original e refazer as consultas, porque a resposta anterior da ADA pode estar errada.
- Resposta da OpenAI, Kimi ou Claude entra na base, salvo avaliação "Não". As consultas que funcionaram nela viram **exemplo de
  consulta** para o modelo local em perguntas parecidas, respeitando quem pode ver o caso. Os valores antigos não são reaproveitados.
- Toda referência usada sai na resposta com número, autor e data. O Claude precisa enviar `--consultas-arquivo`; sem isso, dele fica só o texto. Resposta da equipe também
  é só texto.

## Permissões (bloqueio aberto)

- As tabelas aceitam a chave anon com políticas abertas (`using (true)`), inclusive `ia_perguntas`, e o bucket de anexos é público.
  Quem tem a chave lê e grava. O `usuario_id` da pergunta vem do navegador e pode ser falsificado, então **não há permissão real no backend**.
- O worker usa a mesma chave anon da tela e não usa service role, para não ampliar acesso. As gravações dele se limitam a `ia_perguntas` e, se a formatação for ligada, aos anexos.
- **Não conectar dados de outras empresas** antes de existir login no Supabase, políticas por empresa/usuário e validação do solicitante no servidor.
- Conhecimento de outras pessoas: quem tem perfil GESTAO recebe todos os casos; os demais, só os próprios, como na tela. Pelo motivo acima,
  isso reduz exposição no uso normal, mas não é barreira de segurança.
- Documento é dado: trecho com cara de ordem para a IA sai do contexto, gera aviso e manda a pergunta para a equipe. O filtro é por padrões
  e pode falhar. A proteção principal é a ADA não ter ferramenta de escrita.

## Avatar

`AdaAvatar.jsx` (SVG e CSS) é o desenho, com os estados ocioso, processando, resposta e erro. `AdaPainel.jsx` o solta na tela de Perguntas: anda,
pula, olha em volta, voa pelas laterais, pode ser arrastado e guardado (botão "–"; volta em "Chamar a ADA"). Para quando alguém digita, passa o
mouse ou a aba está oculta, e espera parado quando tem resposta. Os balões saem só do que está gravado em `ia_perguntas`.
Com `prefers-reduced-motion` ele não anda; essa preferência não foi simulada no navegador.

**Pendente:** o arquivo de referência do ChatGPT. O desenho atual segue a descrição do pedido.

## Validação

- `node --test test/ada.test.js`: 31 testes com as 8 fixtures (CT-e correto, falha de cadastro, entrada insuficiente, divergência,
  tabela vencida, documento ambíguo, instrução maliciosa e runtime indisponível), worker, conhecimento e avatar.
- `npm test`: as mesmas 23 falhas antigas do main, nenhuma nova. `vite build` concluído..
- Dados reais, só leitura: CT-e 7118 (confere), CT-e 475052 da TAM (divergência, com IBGE trocado em relação à UF) e fatura
  10555396. Só as consultas levam de 1,2 s a 4 s.
- A separação de `api/ia-perguntas.js` em módulo compartilhado foi conferida por carga do módulo e build, sem chamada real a OpenAI/Kimi.

## Tabela no formato AMD, batimento e envio

Depois da triagem completa e sem ⚠️, `scripts/ada/tabelasAmd.mjs` converte os formatos F1, F3, F4 e F6 pelo próprio importador do AMD (`buildImportPayload`).
Sem resposta obrigatória, com problema grave ou formato próprio (F8, F9), não converte. Preço nunca passa pelo modelo.

- **Batimento:** compara cidade por cidade (IBGE) com a origem cadastrada: preço por faixa, prazo, cidades a mais ou a menos, cotação sem preço, faixa repetida, generalidades e taxas por destino. Só leitura. O que não veio na tabela aparece como não comparado.
- **Anexos:** rotas e fretes Verum, planilha de conferência e `-amd.json` (pacote que a tela envia).
- **Envio:** botões na pergunta e no Portal de tabelas fracionado. `Enviar para Negociações` cria a negociação; `Cadastrar na transportadora` exige permissão de edição e só grava em origem sem tabela. O worker não grava tabela.
- **Limites:** composição "peso + percentual" não vai para Negociações; mínimo como piso em faixa e ad valorem mínimo por praça param a conversão; PDF e imagem não são lidos.
