// Trilha do calculo de um CT-e: organiza em entrada -> tabela/vigencia -> regra -> resultado -> motivo -> evidencia
// o que o motor JA gravou em auditoria_cte_resultados.detalhes_calculo. Nao recalcula frete e nao altera valores:
// so le, confere se as parcelas fecham e aponta o que explica (ou nao) a diferenca entre cobrado e calculado.
// Modulo puro (sem banco): usado pela ADA (scripts/ada) e reaproveitavel em tela.

// Mesma tolerancia padrao do Robo Auditor: cobrado ate R$ 1 acima ou R$ 5 abaixo do AMD.
export const TOLERANCIA_PADRAO = { acima: 1, abaixo: 5 };

export const DIAGNOSTICO_CTE = {
  CORRETO: 'Cobrado confere com o calculado',
  DIVERGENCIA: 'Cobrado difere do calculado',
  FALHA_CADASTRO: 'Sem cálculo por falta de cadastro',
  ENTRADA_INSUFICIENTE: 'Dados insuficientes no CT-e para calcular',
  TABELA_FORA_VIGENCIA: 'Tabela aplicada fora da vigência na emissão',
  SEM_RESULTADO: 'CT-e sem resultado de auditoria gravado',
};

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const cent = (v) => Math.round(num(v) * 100) / 100;
export const reais = (v) => `R$ ${cent(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const UF_IBGE = { 11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO', 21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB', 26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA', 31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP', 41: 'PR', 42: 'SC', 43: 'RS', 50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF' };

// Vigencia das rotas/cotacoes vem como serial do Excel ("45797") ou data.
export function dataVigencia(valor) {
  const t = String(valor ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(t)) return t.split('/').reverse().join('-');
  if (/^\d{5}(\.\d+)?$/.test(t)) return new Date((Math.floor(Number(t)) - 25569) * 864e5).toISOString().slice(0, 10);
  return '';
}

function vigenciasDe({ generalidades, rota, cotacao }) {
  return [
    ['generalidades', generalidades?.vigencia_inicio, generalidades?.vigencia_fim],
    ['cotacoes', cotacao?.extra?.inicioVigencia, cotacao?.extra?.fimVigencia],
    ['rotas', rota?.inicio_vigencia, rota?.fim_vigencia],
  ].map(([fonte, i, f]) => ({ fonte, inicio: dataVigencia(i), fim: dataVigencia(f) })).filter((x) => x.inicio || x.fim);
}

const ROTULO_TAXA = { adValorem: 'Ad valorem', gris: 'GRIS', pedagio: 'Pedágio', tas: 'TAS', ctrc: 'CTRC', tda: 'TDA', tde: 'TDE', tdr: 'TDR', trt: 'TRT', suframa: 'SUFRAMA', outras: 'Outras', taxaExtra: 'Taxas extras' };

function regraAplicada(det, tipo) {
  const cb = det.componentes_base || {};
  if (tipo === 'FAIXA_DE_PESO') {
    return det.componente_base === 'semRegra' || num(cb.valorFixoAplicado) > 0
      ? 'Faixa com taxa: soma taxa + percentual + excedente + mínimo'
      : 'Faixa sem taxa: usa o maior entre percentual, excedente e mínimo';
  }
  if (cb.composicaoFrete === 'PESO_MAIS_PERCENTUAL') return 'Percentual: soma R$/kg + % da NF, com piso no mínimo';
  if (tipo === 'PERCENTUAL') return 'Percentual: usa o maior entre R$/kg, % da NF e mínimo';
  if (det.modalidade === 'LOTACAO') return 'Lotação: valor da viagem (DIST) ou da tabela de lotação';
  return 'Regra não registrada no resultado';
}

/**
 * @param resultado linha de auditoria_cte_resultados (ou null)
 * @param detalheFatura linha de fatura_detalhes (ou null)
 * @param base linha de realizado_local_ctes (ou null), usada quando nao ha resultado
 * @param cadastro { rota, cotacao, generalidades } da tabela aplicada (opcional, para a vigencia)
 */
export function montarTrilhaCalculo({ resultado = null, detalheFatura = null, base = null, cadastro = {}, tolerancia = TOLERANCIA_PADRAO } = {}) {
  const r = resultado || base || {};
  const det = resultado?.detalhes_calculo || {};
  const cb = det.componentes_base || {};
  const motivos = [];
  const motivo = (codigo, texto, evidencia) => motivos.push({ codigo, texto, evidencia });

  const entrada = {
    chave_cte: r.chave_cte || detalheFatura?.chave_cte || '',
    numero_cte: r.numero_cte || detalheFatura?.numero_cte || '',
    transportadora: r.transportadora || detalheFatura?.transportadora || '',
    data_emissao: String(r.data_emissao || '').slice(0, 10),
    canal: r.canal || detalheFatura?.canal || '',
    origem: [r.cidade_origem, r.uf_origem].filter(Boolean).join('/'),
    destino: [r.cidade_destino, r.uf_destino].filter(Boolean).join('/'),
    ibge_origem: r.ibge_origem || '', ibge_destino: r.ibge_destino || '',
    peso: num(r.peso || r.peso_declarado), cubagem: num(r.cubagem), volumes: num(r.qtd_volumes), valor_nf: num(r.valor_nf),
    peso_considerado: det.peso_considerado ?? null,
  };
  const faltantes = [
    !entrada.peso && 'peso', !entrada.valor_nf && 'valor da NF', !entrada.ibge_origem && 'IBGE de origem',
    !entrada.ibge_destino && 'IBGE de destino', !entrada.data_emissao && 'data de emissão', !entrada.canal && 'canal',
  ].filter(Boolean);

  const naFatura = num(detalheFatura?.valor_frete);
  const cobrado = num(r.valor_cte) || naFatura;
  const calculado = num(resultado?.valor_calculado);
  const calculou = calculado > 0;
  const diferenca = cent(cobrado - calculado);
  const vigencias = vigenciasDe(cadastro);
  const tabela = {
    transportadora: resultado?.transportadora_tabela || '', nome: det.tabela_nome_aplicada || '', id: det.tabela_id_aplicada || '',
    origem_id: det.origem_id || '', origem: det.origem_cidade || '', rota: det.rota_nome || cb.rotaNome || '', faixa: cb.faixaPeso || '',
    motor: det.motor || (resultado ? 'auditoria' : ''), validada: det.origem_validada ?? null, vigencias,
  };
  const tipo = resultado?.tipo_calculo || cb.tipoCalculo || '';
  const taxas = det.taxas || {};
  const parcelas = [];
  if (det.valor_base != null) parcelas.push({ nome: 'Frete base', valor: cent(det.valor_base) });
  Object.entries(ROTULO_TAXA).forEach(([k, nome]) => { if (num(taxas[k])) parcelas.push({ nome, valor: cent(taxas[k]) }); });
  const emergencial = num(cb.valorEmergencial);
  if (emergencial) parcelas.push({ nome: `Taxa emergencial (${num(cb.taxaEmergencialPct)}%)`, valor: cent(emergencial) });
  const icms = num(det.icms);
  const aliquota = num(det.aliquota_icms);
  if (icms) parcelas.push({ nome: `ICMS (${aliquota}%)`, valor: cent(icms) });
  const soma = cent(parcelas.reduce((t, p) => t + p.valor, 0));
  const somaFecha = parcelas.length && calculou ? Math.abs(soma - calculado) <= 0.05 : null;

  // Coerencia UF x IBGE (o codigo do municipio comeca com o codigo da UF).
  [['origem', r.ibge_origem, r.uf_origem], ['destino', r.ibge_destino, r.uf_destino]].forEach(([lado, ibge, uf]) => {
    const ufIbge = UF_IBGE[String(ibge || '').slice(0, 2)];
    if (ufIbge && uf && ufIbge !== String(uf).toUpperCase()) motivo('IBGE_UF_INCOERENTE', `IBGE de ${lado} ${ibge} é de ${ufIbge}, mas a UF de ${lado} está como ${uf}.`, `ibge_${lado}=${ibge}, uf_${lado}=${uf}`);
  });

  const emissao = entrada.data_emissao;
  const foraVigencia = emissao ? vigencias.filter((v) => (v.inicio && emissao < v.inicio) || (v.fim && emissao > v.fim)) : [];
  const fora = diferenca > tolerancia.acima || diferenca < -tolerancia.abaixo;
  let diagnostico;
  if (!resultado) {
    diagnostico = 'SEM_RESULTADO';
    motivo('SEM_RESULTADO', 'Não há linha em auditoria_cte_resultados para este CT-e.', `chave_cte=${entrada.chave_cte || '-'}`);
  } else if (!calculou) {
    const texto = resultado.motivo_sem_calculo || `Status ${resultado.status_calculo || 'sem status'}`;
    const semDado = /sem (peso|valor|nf|ibge|data)|peso zerado|dados? insuficiente/i.test(texto)
      || ['peso', 'IBGE de destino', 'IBGE de origem'].some((x) => faltantes.includes(x));
    diagnostico = semDado ? 'ENTRADA_INSUFICIENTE' : 'FALHA_CADASTRO';
    motivo(diagnostico, texto, `status_calculo=${resultado.status_calculo || '-'}`);
    if (faltantes.length) motivo('CAMPOS_FALTANTES', `Faltam no CT-e: ${faltantes.join(', ')}.`, 'auditoria_cte_resultados');
  } else if (foraVigencia.length) {
    diagnostico = 'TABELA_FORA_VIGENCIA';
    foraVigencia.forEach((v) => motivo('TABELA_FORA_VIGENCIA', `Emissão ${emissao} fora da vigência ${v.inicio || 'sem início'} a ${v.fim || 'sem fim'} (${v.fonte}).`, `${v.fonte}: ${v.inicio || '-'}..${v.fim || '-'}`));
  } else diagnostico = fora ? 'DIVERGENCIA' : 'CORRETO';

  if (calculou) {
    const bate = (valor) => Math.abs(cobrado - valor) <= 1;
    if (fora) {
      motivo('DIFERENCA', `Cobrado ${reais(cobrado)} x calculado ${reais(calculado)}: diferença de ${reais(diferenca)}.`, `valor_cte=${cobrado}, valor_calculado=${calculado}`);
      if (!icms && aliquota > 0 && aliquota < 100) {
        const comIcms = cent(calculado / (1 - aliquota / 100));
        if (bate(comIcms)) motivo('ICMS_EXPLICA', `A diferença fecha com ICMS de ${aliquota}% por dentro, que não foi somado no cálculo (daria ${reais(comIcms)}). Conferir a incidência de ICMS no cadastro.`, `icms=0, aliquota_icms=${aliquota}`);
      }
      if (icms && bate(num(det.subtotal))) motivo('COBRADO_SEM_ICMS', `O cobrado é igual ao cálculo sem ICMS (${reais(det.subtotal)}).`, `subtotal=${det.subtotal}`);
      const comTracking = num(det.valor_com_peso_tracking);
      if (comTracking && bate(comTracking) && Math.abs(comTracking - calculado) > 0.05) motivo('PESO_TRACKING_EXPLICA', `O cobrado bate com o cálculo pelo peso do tracking (${reais(comTracking)}).`, `valor_com_peso_tracking=${comTracking}`);
      if (emergencial && bate(calculado - emergencial / (icms && aliquota < 100 ? 1 - aliquota / 100 : 1))) motivo('EMERGENCIAL_EXPLICA', `A diferença é a taxa emergencial (${reais(emergencial)}).`, `valorEmergencial=${emergencial}`);
      if (!motivos.some((m) => /EXPLICA|COBRADO_SEM_ICMS/.test(m.codigo))) motivo('CAUSA_NAO_COMPROVADA', 'Nenhuma causa testada (ICMS, emergencial, peso do tracking) fecha a diferença; precisa de conferência da tabela com a transportadora.', 'testes da trilha');
    }
    if (somaFecha === false) motivo('SOMA_NAO_FECHA', `As parcelas registradas somam ${reais(soma)} e o total calculado é ${reais(calculado)}.`, 'detalhes_calculo');
    if (faltantes.length) motivo('CAMPOS_FALTANTES', `Faltam no CT-e: ${faltantes.join(', ')} (o cálculo pode ter caído no mínimo).`, 'auditoria_cte_resultados');
    if (det.calculo_devolucao_invertida) motivo('DEVOLUCAO', det.observacao_devolucao || 'Calculado como devolução pela rota de ida.', 'detalhes_calculo.calculo_devolucao_invertida');
    if (det.aviso_vigencia) motivo('AVISO_VIGENCIA', det.aviso_vigencia, 'detalhes_calculo.aviso_vigencia');
    if (tabela.validada === false) motivo('TABELA_NAO_VALIDADA', 'A origem da tabela ainda não está marcada como validada.', 'detalhes_calculo.origem_validada=false');
    if (!vigencias.length) motivo('VIGENCIA_NAO_REGISTRADA', 'Não há vigência registrada na tabela aplicada; não dá para confirmar se ela valia na emissão.', 'rotas/cotacoes/generalidades');
  }
  if (naFatura && cobrado && Math.abs(naFatura - cobrado) > 0.05) motivo('FATURA_X_CTE', `Na fatura está ${reais(naFatura)} e no CT-e ${reais(cobrado)}.`, `fatura_detalhes.valor_frete=${naFatura}`);

  return {
    diagnostico, descricao: DIAGNOSTICO_CTE[diagnostico], entrada, faltantes, tabela,
    regra: { tipo, descricao: calculou ? regraAplicada(det, tipo) : 'Não aplicada', parcelas, soma, soma_fecha: somaFecha },
    resultado: { cobrado: cent(cobrado), calculado: cent(calculado), diferenca: calculou ? diferenca : null, na_fatura: naFatura || null, verum: num(resultado?.valor_calculado_verum) || null, atualizado_em: resultado?.updated_at || null },
    motivos,
  };
}

// Linhas de texto da trilha, prontas para ler (pessoa ou IA).
export function trilhaEmTexto(t) {
  const e = t.entrada;
  const linhas = [
    `CT-e ${e.numero_cte || '-'} (chave ${e.chave_cte || '-'}), ${e.transportadora || '-'}, emissão ${e.data_emissao || 'não informada'}, canal ${e.canal || '-'}, ${e.origem || '-'} → ${e.destino || '-'}`,
    `Entrada: peso ${e.peso} kg${e.peso_considerado != null ? ` (considerado ${e.peso_considerado} kg)` : ''}, NF ${reais(e.valor_nf)}, volumes ${e.volumes}`,
  ];
  if (t.resultado.calculado) {
    const vig = t.tabela.vigencias.map((v) => `${v.fonte} ${v.inicio || '-'} a ${v.fim || '-'}`).join('; ');
    linhas.push(`Tabela: ${[t.tabela.transportadora, t.tabela.nome, t.tabela.rota].filter(Boolean).join(' · ') || 'não registrada'}${t.tabela.faixa ? `, faixa ${t.tabela.faixa}` : ''}; vigência ${vig || 'não registrada'}`);
    linhas.push(`Regra: ${t.regra.descricao}`);
    if (t.regra.parcelas.length) linhas.push(`Parcelas: ${t.regra.parcelas.map((p) => `${p.nome} ${reais(p.valor)}`).join(' + ')} = ${reais(t.regra.soma)}`);
    linhas.push(`Resultado: cobrado ${reais(t.resultado.cobrado)}, calculado ${reais(t.resultado.calculado)}, diferença ${reais(t.resultado.diferenca)}`);
  } else linhas.push(`Resultado: cobrado ${reais(t.resultado.cobrado)}, sem valor calculado`);
  t.motivos.forEach((m) => linhas.push(`${m.codigo}: ${m.texto}`));
  return linhas;
}
