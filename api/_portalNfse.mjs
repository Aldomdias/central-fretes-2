/**
 * NFS-e no Painel de antecipação: a transportadora envia o PDF da nota dentro da fatura e ela cai na fila do robô
 * "Lançamento NFS-e" (robos_fila), já com os dados lidos e as regras do robô (código de imposto, CFOP, empresa,
 * centro e centro de custo; escritório de vendas sugerido pelo último lançamento do mesmo prestador/tomador).
 * O PDF é lido aqui (pdf.js, só texto) e descartado: nada do arquivo fica guardado, só os dados e o hash.
 * Usado por api/portal-antecipacao/[token].js (arquivo com "_" não vira rota na Vercel).
 */
import { createHash } from 'node:crypto';
import { itensParaLinhas, lerPaginas, nfComSufixoF } from '../src/utils/robos/nfsePdf.js';
import { criarIndices } from '../src/utils/robos/lancamentoComum.js';
import {
  ACAO_HISTORICO_NFSE_PORTAL, LIMITE_BYTES_PDF, linhasNfseDoResumo, mesclarFila, montarEntradaPortal, montarItemFilaPortal,
  situacaoNfseLinha, sugerirEscritorio, validarNotaPortal,
} from '../src/utils/nfsePortal.js';
import { base64Valido, bytesBase64, criadoPorPortal } from '../src/utils/portalAntecipacao.js';
import { extrairZip } from '../src/utils/zipNavegador.js';

const MAX_PAGINAS = 30;
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dinheiro = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const semZeros = (v) => String(v || '').replace(/\D/g, '').replace(/^0+/, '');

// pdf.js no Node, sem worker separado (o "fake worker" usa o módulo carregado em globalThis.pdfjsWorker).
let pdfjsPromessa = null;
async function pdfjs() {
  if (!pdfjsPromessa) {
    pdfjsPromessa = (async () => {
      if (!globalThis.pdfjsWorker) globalThis.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
      return import('pdfjs-dist/legacy/build/pdf.mjs');
    })();
  }
  return pdfjsPromessa;
}

/** Linhas de texto de cada página (mesmo agrupamento da leitura no navegador). Página sem texto = []. */
export async function paginasDoPdfBytes(bytes) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  try {
    const paginas = [];
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGINAS); n += 1) {
      // eslint-disable-next-line no-await-in-loop
      const pagina = await doc.getPage(n);
      // eslint-disable-next-line no-await-in-loop
      const conteudo = await pagina.getTextContent();
      paginas.push(itensParaLinhas(conteudo.items));
    }
    return { paginas, totalPaginas: doc.numPages };
  } finally {
    doc.destroy().catch(() => {});
  }
}

async function carregarParametros(db) {
  const { data } = await db.from('robos_parametros').select('dados').eq('chave', 'lancamento').maybeSingle();
  const d = data?.dados || {};
  return { filiais: Array.isArray(d.filiais) ? d.filiais : [], escritorios: Array.isArray(d.escritorios) ? d.escritorios : [] };
}

// Fila e histórico de lançamentos das NFS-e (documento = número com -F).
async function carregarFilaELancamentos(db, { documentos = [], prestadores = [] }) {
  const seguro = async (fn) => { try { const r = await fn(); return r.data || []; } catch { return []; } };
  const [filaDocs, lancDocs, filaPrest, lancPrest] = await Promise.all([
    documentos.length ? seguro(() => db.from('robos_fila').select('*').eq('tipo', 'NFSE').in('documento', documentos)) : [],
    documentos.length ? seguro(() => db.from('robos_lancamentos').select('documento,cnpj_transp,empresa,centro,centro_custo,miro,fatura,lancado_em').eq('tipo', 'NFSE').in('documento', documentos)) : [],
    prestadores.length ? seguro(() => db.from('robos_fila').select('*').eq('tipo', 'NFSE').in('cnpj_transp', prestadores).not('miro', 'is', null).order('atualizado_em', { ascending: false }).limit(300)) : [],
    prestadores.length ? seguro(() => db.from('robos_lancamentos').select('documento,cnpj_transp,empresa,centro,centro_custo,miro,fatura,lancado_em').eq('tipo', 'NFSE').in('cnpj_transp', prestadores).order('lancado_em', { ascending: false }).limit(300)) : [],
  ]);
  return { fila: filaDocs, lancamentos: lancDocs, filaPrestador: filaPrest, lancamentosPrestador: lancPrest };
}

const documentosDasLinhas = (linhas) => [...new Set(linhas.map((l) => nfComSufixoF(semZeros(l.numero_cte))).filter((d) => d !== '-F' && d))];

/** Situação de cada NFS-e da fatura (para a tela). */
export async function situacoesNfse(db, resumo, raizes) {
  const linhas = linhasNfseDoResumo(resumo);
  if (!linhas.length) return { linhas, situacoes: [] };
  const { fila, lancamentos } = await carregarFilaELancamentos(db, { documentos: documentosDasLinhas(linhas) });
  return { linhas, situacoes: linhas.map((l) => situacaoNfseLinha(l, { fila, lancamentos, raizes })) };
}

const CLASSE = { LANCADA: 'ok', FILA: 'info', PEDIDO: 'info', FILA_PENDENTE: 'aviso', RECUSADA_SAP: 'falta', FALTA_PDF: 'falta' };

export function htmlNfse({ linhas, situacoes }) {
  if (!linhas.length) return '<tr><td colspan="3" class="vazio">Fatura sem notas fiscais de serviço.</td></tr>';
  return linhas.map((l, i) => {
    const s = situacoes[i] || { status: 'FALTA_PDF', rotulo: 'Falta enviar o PDF' };
    return `<tr><td><strong>${esc(semZeros(l.numero_cte) || '-')}</strong>${l.serie_cte ? `<span class="ch"> série ${esc(l.serie_cte)}</span>` : ''}</td>
      <td class="num">${esc(dinheiro(l.valor_frete))}</td><td><span class="tag ${CLASSE[s.status] || ''}">${esc(s.rotulo)}</span></td></tr>`;
  }).join('');
}

export const resumoNfseTexto = ({ situacoes }) => `${situacoes.filter((s) => s.status !== 'FALTA_PDF').length} de ${situacoes.length}`;

/**
 * Lê o PDF e manda cada nota para a fila do robô. Nunca lança: devolve o resultado por nota.
 * Decisões: JA_LANCADA (já tem MIRO), FILA (pronta para o robô), FILA_PENDENTE (falta algo que a nota não traz,
 * ex. escritório de vendas sem lançamento anterior), RECUSADA (não lida, não é da transportadora/fatura, valor diferente).
 */
export async function processarNfsePdf(db, params) {
  try {
    return await processarNfsePdfInterno(db, params);
  } catch (e) {
    // Falha inesperada: registra no histórico da fatura (o auditor vê) e devolve o motivo para a transportadora.
    console.error('[portal-antecipacao nfse]', e?.stack || e?.message || e);
    const nome = String(params?.arquivo?.nome || 'nota.pdf').slice(0, 200);
    try {
      await db.from('auditoria_fatura_historico').insert({
        fatura_id: params.fatura.id, created_at: new Date().toISOString(), acao: ACAO_HISTORICO_NFSE_PORTAL, usuario_nome: params.enviadoPor,
        descricao: `Falha ao processar o PDF ${nome} enviado pelo painel de antecipação (${params.enviadoPor}): ${String(e?.message || e).slice(0, 300)}`,
        metadata: { origem: 'portal_antecipacao', arquivo: nome, erro: String(e?.message || e).slice(0, 500) },
      });
    } catch { /* sem histórico */ }
    return { ok: true, resultados: [{ nome, decisao: 'RECUSADA', motivo: `Não consegui processar o PDF agora (${String(e?.message || e).slice(0, 120)}). Nossa equipe foi avisada; tente de novo mais tarde.` }] };
  }
}

async function processarNfsePdfInterno(db, { fatura, transportadora, raizes, resumo, arquivo, enviadoPor }) {
  const nome = String(arquivo?.nome || 'nota.pdf').replace(/[\u0000-\u001f]/g, ' ').slice(0, 200);
  const b64 = String(arquivo?.pdf || '').trim();
  const recusa = (motivo) => ({ ok: true, resultados: [{ nome, decisao: 'RECUSADA', motivo }] });
  if (!b64 || !base64Valido(b64)) return recusa('Arquivo vazio ou corrompido.');
  if (bytesBase64(b64) > LIMITE_BYTES_PDF) return recusa('PDF acima de 3 MB.');
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') return recusa('O arquivo não é um PDF.');
  const hash = createHash('sha256').update(bytes).digest('hex');

  let lidas;
  try { lidas = await paginasDoPdfBytes(bytes); } catch (e) { return recusa(`Não consegui abrir o PDF (${String(e?.message || e).slice(0, 80)}).`); }
  const ignoradas = [];
  const notas = lerPaginas(lidas.paginas, { ignoradas });

  const linhasNfse = linhasNfseDoResumo(resumo);
  const parametros = await carregarParametros(db);
  const { filiais } = criarIndices(parametros);
  const prestadores = [...new Set(notas.map((n) => n.dados?.cnpjTransp).filter((c) => String(c || '').length === 14))];
  const base = await carregarFilaELancamentos(db, { documentos: documentosDasLinhas(linhasNfse), prestadores });

  const agora = new Date().toISOString();
  const por = `${criadoPorPortal(transportadora.nome)} (${enviadoPor})`;
  const vistas = new Set();
  const resultados = [];
  for (const n of notas) {
    const rot = lidas.totalPaginas > 1 ? `${nome} (pág. ${n.pagina})` : nome;
    const d = n.dados || {};
    if (n.semTexto) { resultados.push({ nome: rot, decisao: 'RECUSADA', motivo: 'PDF sem texto (imagem escaneada): envie o PDF original baixado da prefeitura.' }); continue; }
    if (n.faltando?.length) { resultados.push({ nome: rot, nf: d.nf, decisao: 'RECUSADA', motivo: `Não consegui ler a nota (faltou: ${n.faltando.join(', ')}). Envie o PDF original baixado da prefeitura.` }); continue; }
    const k = `${d.nf}/${d.cnpjTransp}`;
    if (vistas.has(k)) { resultados.push({ nome: rot, nf: d.nf, decisao: 'RECUSADA', motivo: 'Nota repetida neste arquivo.' }); continue; }
    vistas.add(k);
    const v = validarNotaPortal(d, { raizes, filiais, linhasNfse });
    if (!v.ok) { resultados.push({ nome: rot, nf: d.nf, decisao: 'RECUSADA', motivo: v.motivo }); continue; }
    const ja = situacaoNfseLinha(v.linha, { fila: base.fila, lancamentos: base.lancamentos, raizes });
    if (ja.status === 'LANCADA') { resultados.push({ nome: rot, nf: d.nf, decisao: 'JA_LANCADA', motivo: `${ja.rotulo} — OK` }); continue; }

    const sugestao = sugerirEscritorio({ cnpjTransp: d.cnpjTransp, cnpjTomador: d.cnpjTomador, fila: base.filaPrestador, lancamentos: base.lancamentosPrestador, parametros });
    const entrada = montarEntradaPortal(d, { fatura, sugestao });
    const { linha, item } = montarItemFilaPortal(entrada, parametros);
    try {
      const { data: existente } = await db.from('robos_fila').select('*').eq('tipo', 'NFSE').eq('chave', item.chave).maybeSingle();
      if (existente?.miro) { resultados.push({ nome: rot, nf: d.nf, decisao: 'JA_LANCADA', motivo: `Lançada (MIRO ${existente.miro}) — OK` }); continue; }
      const { error } = await db.from('robos_fila').upsert([mesclarFila(existente, item, por, agora)], { onConflict: 'tipo,chave' });
      if (error) throw error;
    } catch (e) {
      resultados.push({ nome: rot, nf: d.nf, decisao: 'RECUSADA', motivo: `Não consegui registrar a nota agora (${String(e?.message || e).slice(0, 80)}). Tente de novo.` });
      continue;
    }
    resultados.push({
      nome: rot, nf: d.nf, decisao: linha.erros.length ? 'FILA_PENDENTE' : 'FILA',
      motivo: linha.erros.length ? 'Recebida. Nossa equipe completa o que a nota não traz e lança.' : 'Recebida e na fila de lançamento.',
      codImp: linha.codImp, cfop: linha.cfop, escrV: linha.escrV, pendencias: linha.erros, sugestao: sugestao?.origem || '',
    });
  }
  ignoradas.filter((g) => g.motivo === 'continuacao').forEach((g) => resultados.push({ nome: `${nome} (pág. ${g.pagina})`, decisao: 'IGNORADA', motivo: 'Página de continuação da nota anterior.' }));
  if (!resultados.length) resultados.push({ nome, decisao: 'RECUSADA', motivo: 'Nenhuma NFS-e encontrada no PDF (o arquivo só tem RPS?).' });

  const cont = { fila: 0, pendentes: 0, jaLancadas: 0, recusadas: 0 };
  resultados.forEach((r) => { if (r.decisao === 'FILA') cont.fila += 1; else if (r.decisao === 'FILA_PENDENTE') cont.pendentes += 1; else if (r.decisao === 'JA_LANCADA') cont.jaLancadas += 1; else if (r.decisao === 'RECUSADA') cont.recusadas += 1; });
  const recusadas = resultados.filter((r) => r.decisao === 'RECUSADA');
  const descricao = `Transportadora enviou o PDF ${nome} pelo painel de antecipação (${enviadoPor}): ${cont.fila} NFS-e na fila do robô de lançamento, `
    + `${cont.pendentes} na fila com pendência (${[...new Set(resultados.flatMap((r) => r.pendencias || []))].join('; ') || '-'}), ${cont.jaLancadas} já lançada(s), ${cont.recusadas} recusada(s)`
    + `${recusadas.length ? ` [${recusadas.slice(0, 10).map((r) => `${r.nf || r.nome}: ${r.motivo}`).join('; ')}]` : ''}. PDF lido e descartado (sha256 ${hash.slice(0, 16)}...).`;
  const avisos = [];
  const { error: eHist } = await db.from('auditoria_fatura_historico').insert({
    fatura_id: fatura.id, created_at: agora, acao: ACAO_HISTORICO_NFSE_PORTAL, descricao: descricao.slice(0, 4000), usuario_nome: enviadoPor,
    metadata: { origem: 'portal_antecipacao', transportadora: transportadora.nome, arquivo: nome, sha256: hash, ...cont, notas: resultados.map((r) => ({ nf: r.nf || null, decisao: r.decisao, escrV: r.escrV || null, sugestao: r.sugestao || null })) },
  });
  if (eHist) avisos.push(`Histórico: ${eHist.message}`);

  const sit = await situacoesNfse(db, resumo, raizes);
  return {
    ok: true,
    resultados: resultados.map(({ nome: n, nf, decisao, motivo }) => ({ nome: n, nf, decisao, motivo })),
    avisos,
    htmlNfse: htmlNfse(sit),
    nfseTexto: resumoNfseTexto(sit),
  };
}

export const SCRIPT_NFSE = `
(function(){
  var LIM=${LIMITE_BYTES_PDF};
  var extrairZip = ${extrairZip.toString()};
  var ROT={FILA:['ok','Na fila de lançamento'],FILA_PENDENTE:['aviso','Recebida (com pendência)'],JA_LANCADA:['ok','Já lançada — OK'],RECUSADA:['falta','Recusada'],IGNORADA:['','Ignorada']};
  function b64(buf){var bytes=new Uint8Array(buf),bin='';for(var i=0;i<bytes.length;i+=0x8000)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000));return btoa(bin)}
  function ler(a){return new Promise(function(ok,err){var r=new FileReader();r.onload=function(){ok(b64(r.result))};r.onerror=function(){err(r.error)};r.readAsArrayBuffer(a)})}
  function e(t){return String(t==null?'':t).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  var form=document.getElementById('frmNfse'); if(!form) return;
  form.addEventListener('submit', async function(ev){
    ev.preventDefault();
    var quem=document.getElementById('enviadoPorNfse'), inp=document.getElementById('pdfsNfse'), msg=document.getElementById('msgNfse'), btn=document.getElementById('btnNfse'), out=document.getElementById('resNfse');
    if(!quem.value.trim()||quem.value.trim().length<3){alert('Informe quem está enviando (nome e e-mail).');quem.focus();return}
    var arqs=Array.prototype.slice.call(inp.files||[]); if(!arqs.length){alert('Escolha os PDFs das notas.');return}
    btn.disabled=true; var linhas=[], ultimo=null;
    // .zip com os PDFs: cada PDF de dentro vai como um arquivo.
    var lista=[];
    for(var z=0;z<arqs.length;z++){var az=arqs[z];
      if(!/\\.zip$/i.test(az.name)){lista.push(az);continue}
      try{var dentro=await extrairZip(await az.arrayBuffer(),function(n){return /\\.pdf$/i.test(n)});
        if(!dentro.length)linhas.push({nome:az.name,decisao:'RECUSADA',motivo:'Nenhum PDF dentro do zip'});
        dentro.forEach(function(d){lista.push(new File([d.bytes],az.name+' › '+d.nome,{type:'application/pdf'}))});
      }catch(err){linhas.push({nome:az.name,decisao:'RECUSADA',motivo:err.message})}
    }
    arqs=lista;
    for(var i=0;i<arqs.length;i++){var a=arqs[i];
      msg.className='box info'; msg.textContent='Lendo '+(i+1)+' de '+arqs.length+': '+a.name+'... não feche a página.';
      if(!/\\.pdf$/i.test(a.name)){linhas.push({nome:a.name,decisao:'RECUSADA',motivo:'Não é arquivo .pdf'});continue}
      if(a.size>LIM){linhas.push({nome:a.name,decisao:'RECUSADA',motivo:'PDF acima de 3 MB'});continue}
      try{var r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'nfse',faturaId:form.getAttribute('data-fatura'),enviadoPor:quem.value.trim(),arquivo:{nome:a.name,pdf:await ler(a)}})});
        var j=await r.json().catch(function(){return{ok:false,erro:'Resposta inválida do servidor ('+r.status+').'}});
        if(!j.ok){linhas.push({nome:a.name,decisao:'RECUSADA',motivo:j.erro||'Falha no envio'});continue}
        linhas=linhas.concat(j.resultados||[]); ultimo=j;
      }catch(err){linhas.push({nome:a.name,decisao:'RECUSADA',motivo:'Falha de rede: '+err.message})}
    }
    btn.disabled=false; inp.value='';
    if(ultimo){ if(ultimo.htmlNfse) document.getElementById('corpoNfse').innerHTML=ultimo.htmlNfse; if(ultimo.nfseTexto) document.getElementById('nfseTxt').textContent=ultimo.nfseTexto; }
    var rec=linhas.filter(function(l){return l.decisao==='RECUSADA'}).length;
    msg.className='box '+(rec?'aviso':'ok'); msg.textContent=linhas.length+' nota(s)/arquivo(s) processado(s)'+(rec?'; '+rec+' recusado(s), veja o motivo abaixo.':'. As notas aceitas já estão na fila de lançamento.');
    out.innerHTML='<div class="tw"><table><thead><tr><th>Arquivo</th><th>NFS-e</th><th>Resultado</th><th>Detalhe</th></tr></thead><tbody>'+linhas.map(function(l){var t=ROT[l.decisao]||['',l.decisao];
      return '<tr><td>'+e(l.nome)+'</td><td>'+e(l.nf||'')+'</td><td><span class="tag '+t[0]+'">'+e(t[1])+'</span></td><td>'+e(l.motivo||'')+'</td></tr>'}).join('')+'</tbody></table></div>';
  });
})();`;
