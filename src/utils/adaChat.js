// Situacao da ADA deduzida da fila (ela nao publica sinal de vida): so afirma o que a fila mostra.
const MIN = 60000;
const PARADA_MIN = 3; // o worker olha a fila a cada 15 s
const DEMORA_MIN = 6;
const PRESA_MIN = 20; // o worker retoma depois disso
const ms = (v) => Date.parse(v || '') || 0;

export function situacaoAda(fila = [], perguntaId = null, agora = Date.now()) {
  // "Em andamento" marcado por pessoa da equipe nao ocupa a ADA.
  const emAnalise = fila.filter((p) => p.status === 'EM_ANALISE' || (p.status === 'EM_ANDAMENTO' && /^IA\b/.test(String(p.atendido_por || ''))));
  const ativas = emAnalise.filter((p) => agora - ms(p.em_analise_desde) < PRESA_MIN * MIN);
  const pendentes = fila.filter((p) => p.status === 'PENDENTE');
  const minha = pendentes.find((p) => p.id === perguntaId);
  const naFrente = minha ? ativas.length + pendentes.filter((p) => ms(p.criado_em) < ms(minha.criado_em)).length : 0;
  const aviso = naFrente ? ` ${naFrente === 1 ? 'Há 1 pergunta' : `Há ${naFrente} perguntas`} na frente da sua.` : '';
  if (ativas.length) {
    const min = Math.floor((agora - Math.min(...ativas.map((p) => ms(p.em_analise_desde)))) / MIN);
    if (min >= DEMORA_MIN) return { tipo: 'demorando', naFrente, texto: `A ADA está demorando: a pergunta atual está em análise há ${min} min.${aviso}` };
    return { tipo: 'ocupada', naFrente, texto: `A ADA está respondendo uma pergunta.${aviso || ' Ela atende uma por vez.'}` };
  }
  const parada = Math.max(0, ...pendentes.map((p) => agora - ms(p.atualizado_em || p.criado_em)), ...emAnalise.map((p) => agora - ms(p.em_analise_desde)));
  if (parada >= PARADA_MIN * MIN) return { tipo: 'desligada', naFrente, texto: `A ADA parece desligada: a fila está parada há ${Math.floor(parada / MIN)} min. Aguarde ela ser ligada ou passe para outra IA.${aviso}` };
  return { tipo: 'livre', naFrente, texto: `A ADA só responde com o computador dela ligado, uma pergunta por vez.${aviso}` };
}
