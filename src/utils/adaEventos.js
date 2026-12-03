// Estado e baloes do avatar da ADA, tirados SO do que esta gravado em ia_perguntas (nada de frase inventada).
const RECENTE_MS = 24 * 3600000;
const NA_FILA_MUITO_MS = 10 * 60000;

// Cada evento tem id estavel (pergunta + status + horario): dispensado uma vez, nao volta.
export function eventosAda(perguntas = [], agora = Date.now()) {
  return perguntas.filter((p) => p.atendente === 'ADA').map((p) => {
    const atualizado = Date.parse(p.atualizado_em || p.criado_em) || 0;
    const base = { perguntaId: p.id, numero: p.numero, em: atualizado };
    if (['EM_ANALISE', 'EM_ANDAMENTO'].includes(p.status)) return { ...base, tipo: 'processando', id: `${p.id}:P:${p.em_analise_desde || ''}`, texto: `Estou analisando a pergunta #${p.numero}.` };
    if (p.status === 'PENDENTE') {
      if (agora - atualizado < NA_FILA_MUITO_MS) return null;
      return { ...base, tipo: 'ocioso', id: `${p.id}:F:${atualizado}`, texto: `A pergunta #${p.numero} está na fila há ${Math.round((agora - atualizado) / 60000)} min. O meu worker pode estar desligado.` };
    }
    if (agora - atualizado > RECENTE_MS) return null;
    if (p.status === 'ERRO') return { ...base, tipo: 'erro', id: `${p.id}:E:${atualizado}`, texto: `Não consegui responder a pergunta #${p.numero}.` };
    if (!/\bADA\b/.test(String(p.atendido_por || ''))) return null;
    if (p.respondido_em && agora - Date.parse(p.respondido_em) > RECENTE_MS) return null; // avaliar uma resposta antiga nao reacende o aviso
    if (p.status === 'RESPONDIDA') return { ...base, tipo: 'resposta', id: `${p.id}:R:${p.respondido_em || ''}`, texto: `Respondi a pergunta #${p.numero}.` };
    if (p.status === 'AGUARDANDO_HUMANO') return { ...base, tipo: 'resposta', id: `${p.id}:H:${p.respondido_em || ''}`, texto: `Respondi a pergunta #${p.numero}, e ela precisa da equipe.` };
    return null;
  }).filter(Boolean).sort((a, b) => b.em - a.em);
}

// Trabalho em curso vem primeiro; depois o evento mais novo ainda nao dispensado.
export function estadoAda(eventos, dispensados = new Set()) {
  const emCurso = eventos.find((e) => e.tipo === 'processando');
  if (emCurso) return { estado: 'processando', balao: dispensados.has(emCurso.id) ? null : emCurso };
  const balao = eventos.find((e) => !dispensados.has(e.id)) || null;
  return { estado: balao?.tipo || 'ocioso', balao };
}
