# ADA (Assistente Digital AMD)

A ADA é mais um atendente da tela **Automação → Perguntas para a IA**. Ela roda na máquina local, sem custo por
pergunta e sem provedor remoto. Não há migration: o campo `ia_perguntas.atendente` já aceita `ADA`.

## Situação em 02/12/2026

| Item | Situação |
|---|---|
| Atendente na tela, avatar e balões | Feito; visto no navegador em desktop e celular, com dados simulados |
| Consulta, trilha do CT-e, evidências, base de conhecimento | Feito; conferido com dados reais em leitura, sem o modelo |
| Worker e runtime | Código pronto; testado só com banco e runtime simulados |
| **Modelo local em execução** | **Não executado.** A permissão da sessão recusou rodar o modelo. Sem medição de tempo, memória ou qualidade |
| `iniciar`, `parar`, `status` e atendimento da fila real | Não executados |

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

Arquivos em `%LOCALAPPDATA%\amd-ada`, fora do repositório, com SHA-256 igual ao publicado na origem.

| Arquivo | Origem | Licença | Tamanho | SHA-256 |
|---|---|---|---|---|
| `llama-b12927-bin-win-vulkan-x64.zip` | GitHub `ggml-org/llama.cpp`, release b12927 | MIT | 38 MB | `c46118e5519f1b5f3718f6326cf3fb68bfc1b7e0dfd103ee70ace4a95f086ad8` |
| `Qwen3-1.7B-Q8_0.gguf` (padrão provisório) | Hugging Face `Qwen/Qwen3-1.7B-GGUF`, rev. `90862c4b` | Apache 2.0 | 1,8 GB | `061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a` |
| `Qwen3-4B-Q4_K_M.gguf` | Hugging Face `Qwen/Qwen3-4B-GGUF`, rev. `bc640142` | Apache 2.0 | 2,5 GB | `7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5` |

MIT e Apache 2.0 permitem uso comercial. O 1,7B é o padrão só por caber melhor na RAM; a escolha final depende da medição.
O llama.cpp foi escolhido por rodar sem instalador, aceitar `chat/completions` com ferramentas e permitir `--offline`.

Para instalar em outra máquina: extrair o zip em `%LOCALAPPDATA%\amd-ada\llama` e pôr o `.gguf` em
`%LOCALAPPDATA%\amd-ada\modelos`.

### Medição pendente

Gera um benchmark do modelo na CPU (trocar `-ngl 0` por `-ngl 99` para a GPU integrada):

```powershell
& "$env:LOCALAPPDATA\amd-ada\llama\llama-bench.exe" -m "$env:LOCALAPPDATA\amd-ada\modelos\Qwen3-1.7B-Q8_0.gguf" -t 8 -ngl 0 -p 512 -n 32 -r 1
```

Depois, com o runtime ligado, respostas reais sem gravar nada na fila:

```powershell
node scripts/ada-worker.mjs iniciar --so-runtime
```

```powershell
node scripts/ada-worker.mjs testar "O cálculo do CT-e 7118 da Ferreira está correto?" --categoria CTE --perfil GESTAO
```

## Uso

- Ligar e desligar: `scripts\ada-iniciar.cmd` e `scripts\ada-parar.cmd`. O worker precisa do `.env` na raiz do projeto.
- `node scripts/ada-worker.mjs status | uma-vez | testar "pergunta"`. Logs em `%LOCALAPPDATA%\amd-ada`.
- O runtime escuta só em `127.0.0.1:8791`, com chave aleatória a cada início. O worker recusa qualquer endereço que não seja local.
- Runtime fora do ar: a pergunta vai para **Erro** com a orientação de ligar e usar "Reenviar para a IA". Nada vai para a nuvem.
- Worker desligado: a pergunta fica na fila. Passados 10 minutos, o balão avisa.
- A pergunta presa em análise por mais de 20 minutos (worker caiu) é retomada.

| Variável | Para que serve |
|---|---|
| `ADA_MODELO` | Arquivo `.gguf` (padrão `Qwen3-1.7B-Q8_0.gguf`) |
| `ADA_DIR`, `ADA_PORTA`, `ADA_THREADS`, `ADA_CONTEXTO`, `ADA_GPU_CAMADAS`, `ADA_INTERVALO_S` | Ajustes de execução |
| `ADA_CONHECIMENTO=todos` | Libera a base de conhecimento inteira para qualquer solicitante (ver Permissões) |
| `ADA_FORMATAR_TABELA=1` | Aceita formatar tabela no modelo Verum (experimental). Desligado: a tela não oferece e o worker recusa com orientação |

## Como responde

1. Lê a última mensagem e extrai chave, CT-e ou fatura. Sem nada nela, usa a referência e as mensagens anteriores. Limite de 6 por resposta.
2. Consulta com as ferramentas **somente leitura** que a nuvem já usa, agora em `api/_iaAgente.mjs` (OpenAI, Kimi e ADA usam o mesmo código).
3. Monta o diagnóstico, os números e as evidências `[E1]` **em código**. Se houver mais de um documento com o número, pede confirmação.
4. O modelo local só escreve uma explicação curta. Se ela citar número, evidência ou caso que não existe, é descartada e a resposta segue sem ela.
5. Sem referência na pergunta, o modelo escolhe as consultas. Resposta com número que não veio delas não é publicada.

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

Entram perguntas com `util=true` ou **Encerradas** sem avaliação negativa, respondidas por Claude, OpenAI, Kimi ou equipe. Resposta
da própria ADA só entra se alguém marcar como útil. A busca é por similaridade de texto (BM25), sem treino. A resposta mostra o número da pergunta, quem respondeu e se foi usada.

Um caso antigo pode estar vencido. Exemplo real: a pergunta #5 diz que a Ferreira calculava sem ICMS, e em 02/12 o CT-e 7118 já sai com
ICMS. Por isso os dados atuais definem o diagnóstico, e o caso antigo é só referência.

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

`src/components/AdaAvatar.jsx` (SVG e CSS) com os estados ocioso, processando, resposta e erro, e a logo `src/assets/amd-log.png`.
Os balões saem só do que está gravado em `ia_perguntas` (`src/utils/adaEventos.js`) e podem ser dispensados.
As animações só ligam com `prefers-reduced-motion: no-preference`; essa preferência não foi simulada no navegador.

**Pendente:** o arquivo de referência do ChatGPT. O desenho atual segue a descrição do pedido.

## Validação

- `node --test test/ada.test.js`: 20 testes com as 8 fixtures (CT-e correto, falha de cadastro, entrada insuficiente, divergência,
  tabela vencida, documento ambíguo, instrução maliciosa e runtime indisponível), worker, conhecimento e avatar.
- `npm test`: as mesmas 23 falhas antigas do main, nenhuma nova. `vite build` concluído. O `dist/` versionado não foi alterado.
- Dados reais, só leitura e sem modelo: CT-e 7118 (confere), CT-e 475052 da TAM (divergência, com IBGE trocado em relação à UF) e fatura
  10555396. Consultas em 1,2 s a 4 s.
- A separação de `api/ia-perguntas.js` em módulo compartilhado foi conferida por carga do módulo e build, sem chamada real a OpenAI/Kimi.
