// Conferencia diaria "faturas do e-mail x AMD" (tarefa fixa da IA). Guia: docs/ia-perguntas-atendimento.md
//
//   node scripts/conferencia-faturas-email.mjs janela
//        -> mostra a janela de datas a conferir hoje e as caixas de e-mail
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

try {
  if (comando === 'janela') {
    const j = await janelaHoje();
    console.log(`Janela de hoje: e-mails recebidos de ${dataBr(j.inicio)} a ${dataBr(j.fim)} (00:00 a 23:59, horário de Brasília).`);
    console.log(`Caixas: ${(j.caixas || []).join(', ') || '(configurar no painel)'}`);
  } else if (comando === 'gravar') await gravar();
  else if (comando === 'reconferir') console.log(await reconferirPendentes(db));
  else console.log('Uso: janela | gravar <arquivo.csv|xlsx|json> [--pergunta N] [--inicio D --fim D] | reconferir');
} catch (e) {
  console.error(`Erro: ${e.message}`);
  process.exit(1);
}
