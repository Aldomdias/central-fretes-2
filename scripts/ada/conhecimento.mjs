// Base de conhecimento da ADA: perguntas ja respondidas (Claude, OpenAI, Kimi e equipe), por similaridade de texto
// (BM25). Sem treino e sem modelo de embeddings: a base e relida da fila a cada pergunta.
const PARADAS = new Set('a o os as um uma de da do das dos e em no na nos nas por para com que se esta este essa esse isso foi sao ser tem ao aos qual quais como ou mais meu minha me ja nao sim favor consegue preciso quero gostaria informar verificar'.split(' '));

export const normalizar = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function termos(texto) {
  return (normalizar(texto).replace(/ct-e/g, 'cte').match(/[a-z0-9]{2,}/g) || [])
    .filter((t) => !PARADAS.has(t) && !/^\d{1,2}$/.test(t))
    .map((t) => (t.length > 4 && /[a-z]s$/.test(t) ? t.slice(0, -1) : t));
}

// Vira conhecimento sozinha quando respondida ou encerrada; so o "Nao" tira. Nao entra o que ficou para a equipe resolver.
// Excecao: resposta da propria ADA so com "Sim", para ela nao aprender com os proprios erros.
export function perguntaServeDeBase(p) {
  if (!p || p.util === false || !String(p.resposta || '').trim()) return false;
  if (/\bADA\b/.test(String(p.atendido_por || '')) && p.util !== true) return false;
  return p.util === true || p.status === 'ENCERRADA' || (p.status === 'RESPONDIDA' && !p.avaliacao?.precisa_humano);
}

export function quemRespondeu(p) {
  const msg = [...(p.mensagens || [])].reverse().find((m) => m.autor !== 'usuario' && m.tipo !== 'andamento');
  if (msg?.autor === 'humano') return `equipe (${msg.nome || '-'})`;
  return msg?.nome || p.atendido_por || 'IA';
}

// Quem pergunta so recebe conhecimento do que ja pode ver na tela: GESTAO ve todas; os demais, as proprias.
export function podeVer(p, solicitante) {
  if (solicitante?.perfil === 'GESTAO' || solicitante?.escopo === 'todos') return true;
  return Boolean(solicitante?.id) && String(p.usuario_id || '') === String(solicitante.id);
}

export function montarBase(perguntas = [], solicitante = null, ignorarId = null) {
  return perguntas.filter((p) => p.id !== ignorarId && perguntaServeDeBase(p) && podeVer(p, solicitante)).map((p) => {
    const doUsuario = (p.mensagens || []).filter((m) => m.autor === 'usuario').map((m) => m.texto).join(' ') || p.pergunta;
    const lista = termos(`${doUsuario} ${doUsuario} ${p.referencia || ''} ${p.categoria || ''} ${p.avaliacao?.resumo || ''} ${p.resposta}`);
    const freq = new Map();
    lista.forEach((t) => freq.set(t, (freq.get(t) || 0) + 1));
    return {
      id: p.id, numero: p.numero, categoria: p.categoria, pergunta: p.pergunta, resposta: p.resposta, autor: quemRespondeu(p),
      em: String(p.respondido_em || p.atualizado_em || '').slice(0, 10),
      receitas: (/^equipe/.test(quemRespondeu(p)) ? [] : p.consultas || []).filter((c) => ['consultar_tabela', 'faturas_por_vencimento'].includes(c.ferramenta) && !c.erro && Number(c.linhas) > 0 && c.args).slice(-2).map((c) => ({ ferramenta: c.ferramenta, args: c.args })),
      consultas: (p.consultas || []).map((c) => c.ferramenta).filter(Boolean), freq, tamanho: lista.length,
    };
  });
}

// Correcoes aprovadas que se aplicam: a da transportadora exige a mesma transportadora; a geral exige pergunta parecida.
export function recuperarLicoes(licoes, { texto, transportadoras = [], diagnosticos = [], limite = 3 }) {
  const consulta = [...new Set(termos(texto))].filter((t) => !/^\d+$/.test(t));
  const nomes = transportadoras.map(normalizar);
  return licoes.map((l) => {
    const doc = new Set(termos(l.contexto));
    const comuns = consulta.filter((t) => doc.has(t));
    const cobertura = consulta.length ? comuns.length / consulta.length : 0;
    const mesma = Boolean(l.transportadora) && nomes.includes(normalizar(l.transportadora));
    const serve = l.alcance === 'TRANSPORTADORA'
      ? mesma && ((l.diagnostico && diagnosticos.includes(l.diagnostico)) || (comuns.length >= 2 && cobertura >= 0.25))
      : comuns.length >= 2 && cobertura >= 0.45;
    return { ...l, serve, peso: cobertura + (mesma ? 1 : 0) };
  }).filter((l) => l.serve).sort((a, b) => b.peso - a.peso || b.em.localeCompare(a.em)).slice(0, limite);
}

// Pontuacao BM25; cobertura = fracao dos termos da pergunta que aparecem no caso (corta parecencas fracas).
export function recuperar(base, texto, { limite = 2, coberturaMinima = 0.45 } = {}) {
  const consulta = [...new Set(termos(texto))];
  if (!base.length || consulta.length < 2) return [];
  const media = base.reduce((t, d) => t + d.tamanho, 0) / base.length;
  const idf = new Map(consulta.map((t) => {
    const n = base.filter((d) => d.freq.has(t)).length;
    return [t, Math.log(1 + (base.length - n + 0.5) / (n + 0.5))];
  }));
  return base.map((d) => {
    const comuns = consulta.filter((t) => d.freq.has(t));
    const score = comuns.reduce((s, t) => { const f = d.freq.get(t); return s + idf.get(t) * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.tamanho / media)))); }, 0);
    return { ...d, score: Math.round(score * 100) / 100, cobertura: Math.round((comuns.length / consulta.length) * 100) / 100, comuns };
  }).filter((d) => d.cobertura >= coberturaMinima && d.comuns.length >= 2)
    .sort((a, b) => b.score - a.score).slice(0, limite)
    .map(({ freq, tamanho, ...d }) => d);
}
