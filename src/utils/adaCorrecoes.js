// Correcoes da conversa com a IA (qualquer uma), que ensinam a ADA. Ficam na propria mensagem do usuario (ia_perguntas.mensagens[].correcao), sem migration:
// { estado: PENDENTE | APROVADA | RECUSADA, transportadora, diagnostico, alcance: TRANSPORTADORA | GERAL, decidido_por, decidido_em }
const semAcento = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const SINAL = /\b(esta|ta|ficou|foi|e|esse|essa|isso|resposta|calculo)\b.{0,25}\b(errad[oa]|incorret[oa]|equivocad[oa])\b|\bo (certo|correto) (e|seria|era)\b|\bna verdade\b|\bvoce (errou|se enganou|confundiu)\b|\bnao e (isso|assim|verdade|esse|essa)\b|\bcorrigindo\b|\bcorrecao\s*:/;

export const pareceCorrecao = (texto) => SINAL.test(semAcento(texto)) && !/\?\s*$/.test(String(texto || ''));
export const respondidaPorIa = (p) => (p?.mensagens || []).some((m) => m.autor === 'ia' && m.tipo !== 'andamento');
export const EM_CURSO = ['PENDENTE', 'EM_ANALISE', 'EM_ANDAMENTO'];

// De que se tratava a ultima analise (so quando ha um unico alvo, para nao atribuir a transportadora errada).
function alvoDe(p) {
  const trilhas = (p?.consultas || []).map((c) => c.trilha).filter(Boolean);
  const unico = (f) => { const l = [...new Set(trilhas.map(f).filter(Boolean))]; return l.length === 1 ? l[0] : ''; };
  return { transportadora: unico((t) => t.entrada?.transportadora), diagnostico: unico((t) => t.diagnostico) };
}

export const novaCorrecao = (p) => ({ estado: 'PENDENTE', alcance: '', ...alvoDe(p), decidido_por: '', decidido_em: '' });

export function decidirCorrecao(mensagens, indice, { estado, alcance = '', por = '', em = new Date().toISOString() }) {
  const alvo = mensagens?.[indice];
  if (!alvo?.correcao) throw new Error('Correção não encontrada na conversa.');
  if (!['APROVADA', 'RECUSADA'].includes(estado)) throw new Error('Decisão inválida.');
  if (estado === 'APROVADA' && !['GERAL', 'TRANSPORTADORA'].includes(alcance)) throw new Error('Informe o alcance da correção.');
  if (alcance === 'TRANSPORTADORA' && !alvo.correcao.transportadora) throw new Error('Esta correção não tem transportadora identificada.');
  return mensagens.map((m, i) => (i === indice ? { ...m, correcao: { ...m.correcao, estado, alcance, decidido_por: por, decidido_em: em } } : m));
}

// Correcoes que esperam a gestao.
export const correcoesPendentes = (perguntas = []) => perguntas.filter((p) => (Array.isArray(p.mensagens) ? p.mensagens : []).some((m) => m?.correcao?.estado === 'PENDENTE'));

// Correcoes ativas (PENDENTE ou APROVADA) de uma lista de perguntas — RECUSADA e ignorada.
export function licoesAprovadas(perguntas = []) {
  return perguntas.flatMap((p) => (Array.isArray(p.mensagens) ? p.mensagens : []).flatMap((m, indice) => {
    if (m?.autor !== 'usuario' || !['PENDENTE', 'APROVADA'].includes(m.correcao?.estado) || !String(m.texto || '').trim()) return [];
    const c = m.correcao;
    return [{
      pergunta: p, indice, numero: p.numero, texto: String(m.texto).split('A ADA não resolveu.')[0].trim(), autor: m.nome || '', em: String(c.decidido_em || m.em || '').slice(0, 10),
      aprovador: c.estado === 'APROVADA' ? (c.decidido_por || '') : '', alcance: c.alcance, transportadora: c.alcance === 'TRANSPORTADORA' ? c.transportadora : '', diagnostico: c.diagnostico || '',
      contexto: [p.referencia, ...p.mensagens.slice(0, indice + 1).filter((x) => x.autor === 'usuario').map((x) => x.texto)].filter(Boolean).join(' '),
    }];
  }));
}
