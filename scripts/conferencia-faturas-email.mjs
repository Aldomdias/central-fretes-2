// Conferencia diaria "faturas do e-mail x AMD" (tarefa fixa da IA). Guia: docs/ia-perguntas-atendimento.md
//
//   node scripts/conferencia-faturas-email.mjs janela
//        -> mostra a janela de datas a conferir hoje e as caixas de e-mail
//   node scripts/conferencia-faturas-email.mjs extrair [--inicio AAAA-MM-DD --fim AAAA-MM-DD] [--gravar] [--pergunta N]
//        -> usa Graph API (AZURE_TENANT_ID/CLIENT_ID/CLIENT_SECRET no .env) para buscar faturas nas caixas de e-mail,
//           salva emails-extraidos-XXXXXXXX.json e, com --gravar, encadeia direto no gravar
//   node scripts/conferencia-faturas-email.mjs gravar <arquivo.csv|xlsx|json> [--pergunta N] [--inicio AAAA-MM-DD --fim AAAA-MM-DD]
//        -> confere cada fatura do arquivo com a AMD, grava no painel, reconfere as pendentes antigas e gera
//           _saida/conferencia-faturas/<data>/ (relatorio.xlsx + resposta.md prontos para responder a pergunta)
//   node scripts/conferencia-faturas-email.mjs reconferir
//        -> so reconfere as pendentes (faturas que podem ter sido importadas depois)
//
// Colunas do arquivo (nomes flexiveis): recebido_em, caixa (FATURAS/EDI), tipo (FATURA/DOCCOB/BOLETO), remetente, assunto,
// transportadora, cnpj, numero_fatura, valor, vencimento, observacao.
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { gravarConferencia, hojeBrasilia, janelaPendente, lerListaFaturas, reconferirPendentes, STATUS_CONFERENCIA } from '../src/utils/conferenciaFaturasEmail.js';

function lerEnv(nome) {
  if (process.env[nome]) return process.env[nome];
  for (const arq of ['.env', '.env.local']) {
    if (!fs.existsSync(arq)) continue;
    const linha = fs.readFileSync(arq, 'utf8').split(/\r?\n/).find((l) => l.trim().startsWith(`${nome}=`));
    if (linha) return linha.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '');
  }
  return '';
}
const db = createClient(lerEnv('VITE_SUPABASE_URL') || lerEnv('SUPABASE_URL'), lerEnv('SUPABASE_SERVICE_ROLE_KEY') || lerEnv('VITE_SUPABASE_ANON_KEY'), { auth: { persistSession: false } });

const [, , comando, ...resto] = process.argv;
const op = { _: [] };
for (let i = 0; i < resto.length; i += 1) {
  if (resto[i].startsWith('--')) { op[resto[i].slice(2)] = resto[i + 1]; i += 1; } else op._.push(resto[i]);
}
const dataBr = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '-');
const TAREFA = 'CONFERENCIA_FATURAS_EMAIL';

async function tarefa() {
  const { data } = await db.from('ia_tarefas_fixas').select('*').eq('id', TAREFA).maybeSingle();
  return data || { config: { caixas: ['fatura@cantustore.com.br', 'edi@verumoms.com.br'], defasagem_dias: 2 } };
}

async function janelaHoje() {
  const t = await tarefa();
  return { ...(await janelaPendente(db, hojeBrasilia(), t.config?.defasagem_dias || 2)), caixas: t.config?.caixas || [] };
}

async function gravar() {
  const arquivo = op._[0];
  if (!arquivo || !fs.existsSync(arquivo)) throw new Error(`Arquivo nao encontrado: ${arquivo}`);
  const linhas = lerListaFaturas(XLSX, fs.readFileSync(arquivo), arquivo);
  const hoje = await janelaHoje();
  const { registros, pendentes, porAuditor, texto } = await gravarConferencia(db, linhas, {
    inicio: op.inicio || hoje.inicio, fim: op.fim || hoje.fim, pergunta: op.pergunta || null, caixas: hoje.caixas,
  });

  const pasta = path.join('_saida', 'conferencia-faturas', hojeBrasilia());
  fs.mkdirSync(pasta, { recursive: true });
  const wb = XLSX.utils.book_new();
  const resumo = [...porAuditor.entries()].map(([aud, lista]) => ({ Auditor: aud, Pendentes: lista.length, 'Valor (R$)': lista.reduce((t, p) => t + Number(p.valor || 0), 0) }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resumo.length ? resumo : [{ Auditor: '(nenhuma pendência)' }]), 'Resumo por auditor');
  const planilha = (lista) => lista.map((p) => ({
    Status: STATUS_CONFERENCIA[p.status]?.label || p.status, Auditor: p.auditor_nome || '', Transportadora: p.transportadora_amd || p.transportadora_email || '', CNPJ: p.cnpj || '',
    Fatura: p.numero_fatura, Valor: p.valor, Vencimento: dataBr(p.vencimento), 'Recebida em': dataBr(p.recebido_em), Caixa: p.caixa || '', Tipo: p.tipo || '',
    Remetente: p.remetente || '', Assunto: p.assunto || '', 'Valor na AMD': p.valor_amd ?? '', Observacao: p.observacao || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(planilha(pendentes)), 'Pendentes');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(planilha(registros)), 'Desta rodada');
  const arqXlsx = path.join(pasta, `conferencia-faturas-email-${hojeBrasilia()}.xlsx`);
  XLSX.writeFile(wb, arqXlsx);
  const arqMd = path.join(pasta, 'resposta.md');
  fs.writeFileSync(arqMd, texto);

  console.log(texto);
  console.log(`\nRelatorio: ${path.resolve(arqXlsx)}\nResposta:  ${path.resolve(arqMd)}`);
  if (op.pergunta) console.log(`\nPara responder: node scripts/ia-perguntas-atender.mjs responder ${op.pergunta} --texto-arquivo "${arqMd}" --anexo "${arqXlsx}" --tipo TAREFA`);
}

// ── Graph API helpers ──────────────────────────────────────────────────────────

async function getGraphToken() {
  const tenantId = lerEnv('AZURE_TENANT_ID');
  const clientId = lerEnv('AZURE_CLIENT_ID');
  const clientSecret = lerEnv('AZURE_CLIENT_SECRET');
  if (!tenantId || !clientId || !clientSecret)
    throw new Error('Credenciais Graph API não configuradas. Preencha AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET no .env');
  const params = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' });
  const res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: params.toString() });
  if (!res.ok) throw new Error(`Token Graph API: ${res.status} ${await res.text()}`);
  const { access_token } = await res.json();
  return access_token;
}

function ehEmailFatura(email) {
  const sub = (email.subject || '').toLowerCase();
  if (/rastreamento|comprovante.*entrega|ocorr[eê]n|baixa.*realizada|entrega.*realiz/i.test(sub)) return false;
  if (/arquivo\s+edi.*ocorren|edi.*ocorren/i.test(sub)) return false;
  if (/conhecimento|cte\/|fatura|fechamento|doccob|boleto|nf-?e|nfs-?e/i.test(sub)) return true;
  return false;
}

function extrairCamposEmail(email, mailbox) {
  const sub = email.subject || '';
  const corpo = email.bodyPreview || '';
  let tipo = 'FATURA';
  if (/conhecimento|cte\//i.test(sub)) tipo = 'CTE';
  else if (/doccob/i.test(sub)) tipo = 'DOCCOB';
  else if (/boleto/i.test(sub)) tipo = 'BOLETO';

  let numero_fatura = '';
  const mCTE = sub.match(/CTE\/0*(\d+)/i) || sub.match(/Conhecimento[^-]*-\s*0*(\d{5,})/i);
  if (mCTE) numero_fatura = mCTE[1];
  if (!numero_fatura) {
    const mNum = corpo.match(/n[uú]mero\s+0*(\d{5,})/i) || sub.match(/fatura\s*[nNº°]?\s*0*(\d{3,})/i) || corpo.match(/fatura\s*[nNº°]?\s*0*(\d{3,})/i);
    if (mNum) numero_fatura = mNum[1];
  }

  let valor = '';
  const mValor = corpo.match(/no valor de R\$\s*([\d.,]+)/i) || corpo.match(/VALOR\s*FRETE:\s*([\d.,]+)/i);
  if (mValor) valor = mValor[1].replace(/\./g, '').replace(',', '.');

  let cnpj = '';
  const mChave = corpo.match(/Chave:\s*(\d{44})/i);
  if (mChave) {
    const c = mChave[1];
    cnpj = `${c.slice(3, 5)}.${c.slice(5, 8)}.${c.slice(8, 11)}/${c.slice(11, 15)}-${c.slice(15, 17)}`;
  }

  return {
    recebido_em: (email.receivedDateTime || '').slice(0, 10),
    caixa: /^fatura@/i.test(mailbox) ? 'FATURAS' : 'EDI',
    tipo,
    remetente: email.from?.emailAddress?.address || '',
    assunto: sub,
    transportadora: email.from?.emailAddress?.name || email.from?.emailAddress?.address?.split('@')[1]?.split('.')[0] || '',
    cnpj,
    numero_fatura,
    valor,
    vencimento: '',
    observacao: '',
  };
}

async function buscarEmailsMailbox(token, mailbox, inicio, fim) {
  const linhas = [];
  const isoI = `${inicio}T00:00:00Z`, isoF = `${fim}T23:59:59Z`;
  let url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mailbox)}/messages?$select=id,subject,from,receivedDateTime,bodyPreview,hasAttachments&$filter=receivedDateTime ge ${isoI} and receivedDateTime le ${isoF}&$top=100&$orderby=receivedDateTime desc`;
  for (let paginas = 0; url && paginas < 50; paginas++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Erro ${mailbox}: ${res.status} ${await res.text()}`);
    const { value = [], '@odata.nextLink': next } = await res.json();
    for (const email of value) if (ehEmailFatura(email)) linhas.push(extrairCamposEmail(email, mailbox));
    url = next || null;
  }
  return linhas;
}

async function extrair() {
  const token = await getGraphToken();
  const j = await janelaHoje();
  const inicio = op.inicio || j.inicio;
  const fim = op.fim || j.fim;
  const caixas = j.caixas;
  console.log(`Extraindo faturas de ${dataBr(inicio)} a ${dataBr(fim)} de ${caixas.length} caixas...`);

  const todas = [];
  for (const mailbox of caixas) {
    const linhas = await buscarEmailsMailbox(token, mailbox, inicio, fim);
    console.log(`  ${mailbox}: ${linhas.length} fatura(s) encontrada(s)`);
    todas.push(...linhas);
  }
  // Remove duplicatas (mesmo e-mail em ambas as caixas)
  const vistas = new Set();
  const unicas = todas.filter((l) => { const k = `${l.remetente}|${l.assunto}|${l.recebido_em}`; if (vistas.has(k)) return false; vistas.add(k); return true; });

  const pasta = path.join('_saida', 'conferencia-faturas', hojeBrasilia());
  fs.mkdirSync(pasta, { recursive: true });
  const arqJson = path.join(pasta, `emails-extraidos-${inicio.replace(/-/g, '')}-${fim.replace(/-/g, '')}.json`);
  fs.writeFileSync(arqJson, JSON.stringify(unicas, null, 2));
  console.log(`\nTotal: ${unicas.length} (${unicas.filter((l) => l.numero_fatura).length} com número, ${unicas.filter((l) => !l.numero_fatura).length} sem número)`);
  console.log(`Arquivo: ${path.resolve(arqJson)}`);

  if (op.gravar !== undefined) {
    op._[0] = arqJson;
    await gravar();
  } else {
    console.log(`\nPara conferir: node scripts/conferencia-faturas-email.mjs gravar "${arqJson}"${op.pergunta ? ` --pergunta ${op.pergunta}` : ''}`);
  }
}

// ── Comandos ──────────────────────────────────────────────────────────────────

try {
  if (comando === 'janela') {
    const j = await janelaHoje();
    console.log(`Janela de hoje: e-mails recebidos de ${dataBr(j.inicio)} a ${dataBr(j.fim)} (00:00 a 23:59, horário de Brasília).`);
    console.log(`Caixas: ${(j.caixas || []).join(', ') || '(configurar no painel)'}`);
  } else if (comando === 'extrair') await extrair();
  else if (comando === 'gravar') await gravar();
  else if (comando === 'reconferir') console.log(await reconferirPendentes(db));
  else console.log('Uso: janela | extrair [--inicio D --fim D] [--gravar] [--pergunta N] | gravar <arquivo> [--pergunta N] | reconferir');
} catch (e) {
  console.error(`Erro: ${e.message}`);
  process.exit(1);
}
