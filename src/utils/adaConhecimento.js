// O que a ADA usa como referencia: mesma regra no worker e no quadro "O que a ADA aprendeu".
// Todas as respostas de outras IAs (Claude, OpenAI, Kimi) e da equipe entram, mesmo as que ficaram AGUARDANDO_HUMANO.
// So ficam de fora: "Nao" explícito (util === false), sem resposta, e resposta da propria ADA sem "Sim"
// (para a ADA nao aprender com os proprios erros; so aprende quando a equipe avalia "Sim").
const STATUS_SEM_RESPOSTA = new Set(['PENDENTE', 'ERRO', 'EM_ANALISE']);
export function perguntaServeDeBase(p) {
  if (!p || p.util === false || !String(p.resposta || '').trim()) return false;
  if (STATUS_SEM_RESPOSTA.has(p.status)) return false; // ainda processando ou deu erro técnico
  if (/\bADA\b/.test(String(p.atendido_por || '')) && p.util !== true) return false;
  // Outras IAs e equipe: entram sempre (mesmo AGUARDANDO_HUMANO = precisou de humano mas tinha informação)
  return true;
}

export function quemRespondeu(p) {
  const msg = [...(p.mensagens || [])].reverse().find((m) => m.autor !== 'usuario' && m.tipo !== 'andamento');
  if (msg?.autor === 'humano') return `equipe (${msg.nome || '-'})`;
  return msg?.nome || p.atendido_por || 'IA';
}

export const motivoReferencia = (p) => (p.util === true ? 'Sim' : p.status === 'ENCERRADA' ? 'encerrada' : 'respondida');
// "Sim" faz valer mesmo o que ficou para a equipe: pode nao ter resolvido o pedido.
export const referenciaDuvidosa = (p) => p.util === true && Boolean(p.avaliacao?.precisa_humano || p.status === 'AGUARDANDO_HUMANO');

export function referenciasAda(perguntas = []) {
  return perguntas.filter(perguntaServeDeBase).map((p) => ({
    id: p.id, numero: p.numero, pergunta: p.pergunta, autor: quemRespondeu(p), motivo: motivoReferencia(p), duvidosa: referenciaDuvidosa(p),
    em: String(p.respondido_em || p.atualizado_em || '').slice(0, 10),
  })).sort((a, b) => Number(b.duvidosa) - Number(a.duvidosa) || b.em.localeCompare(a.em) || b.numero - a.numero);
}
