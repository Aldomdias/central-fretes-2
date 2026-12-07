import { useEffect, useMemo, useRef, useState } from 'react';
import {
  bancoConfigurado,
  carregarConferenciaBaseDb,
  carregarResumoBaseDb,
  carregarSnapshotFretesDb,
  carregarTransportadoraCompletaDb,
  carregarOrigemCompletaDb,
  carregarResumoDetalheTransportadoraDb,
  atualizarValidacaoOrigemDb,
  excluirLinhaSecaoDb,
  excluirOrigemDb,
  transferirOrigemDb,
  excluirTransportadoraDb,
  limparSecaoOrigemDb,
  salvarGeneralidadesOrigemDb,
  salvarHubOrigemDb,
  salvarAceitaCanalInvertidoDb,
  salvarOperaLotacaoDb,
  salvarFazAntecipacaoDb,
  salvarVigenciaTabelaAlternativaDb,
  converterOrigemEmReajusteDb,
  excluirGeneralidadesAlternativaDb,
  salvarBaseCompletaDb,
  salvarSecaoDb,
} from '../services/freteDatabaseService';
import { registrarAlteracaoTransportadora } from '../services/auditoriaTransportadorasService';
import { normalizarCnpj, obterRaizCnpj } from '../utils/cnpj';
import { normalizarRegrasTde } from '../utils/tde.js';
import { usuarioPodeEditarTransportadoras } from '../utils/authLocal';

const STORAGE_KEY = 'simulador-fretes-local-v6';

const DEFAULT_GENERALIDADES = {
  incideIcms: false,
  aliquotaIcms: 0,
  adValorem: 0,
  adValoremMinimo: 0,
  pedagio: 0,
  gris: 0,
  grisMinimo: 0,
  tas: 0,
  ctrc: 0,
  cubagem: 300,
  tipoCalculo: 'PERCENTUAL',
  observacoes: '',
  freteMinimo: 0,
  regraCalculo: '',
};

function mergeGeneralidades(value) {
  return { ...DEFAULT_GENERALIDADES, ...(value || {}) };
}

// Qualquer alteração no conteúdo de uma origem já validada exige nova validação.
function invalidarValidacaoSeNecessario(origem) {
  if (!origem?.validado) return origem;
  return { ...origem, validado: false, validado_em: null, validado_por: null };
}

function safeRandomId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeOrigem(origem = {}) {
  const canalNormalizado = String(origem.canal || 'ATACADO').toUpperCase() === 'AMBOS'
    ? 'ATACADO+B2C'
    : (origem.canal || 'ATACADO');
  return {
    ...origem,
    id: origem.id ?? safeRandomId(),
    canal: canalNormalizado,
    status: origem.status || 'Ativa',
    generalidades: mergeGeneralidades(origem.generalidades),
    // Generalidades por tabela alternativa (grupoTabelaAlternativa), usadas
    // hoje só pelo motor de Auditoria de CT-e/fatura. Ausência de entrada
    // pra um grupo = cai de volta na generalidade principal acima.
    generalidadesAlternativas: Array.isArray(origem.generalidadesAlternativas)
      ? origem.generalidadesAlternativas.filter((item) => item?.grupoTabelaAlternativa)
      : [],
    // { [grupo]: { inicio, fim } } — vigência por tabela alternativa (reajuste).
    vigenciasAlternativas: origem.vigenciasAlternativas && typeof origem.vigenciasAlternativas === 'object'
      ? origem.vigenciasAlternativas
      : {},
    rotas: Array.isArray(origem.rotas)
      ? origem.rotas.map((item) => ({ ...item, id: item.id ?? safeRandomId() }))
      : [],
    cotacoes: Array.isArray(origem.cotacoes)
      ? origem.cotacoes.map((item) => ({ ...item, id: item.id ?? safeRandomId() }))
      : [],
    taxasEspeciais: Array.isArray(origem.taxasEspeciais)
      ? origem.taxasEspeciais.map((item) => ({ ...item, id: item.id ?? safeRandomId() }))
      : [],
  };
}

function normalizeTransportadora(transportadora = {}) {
  return {
    ...transportadora,
    id: transportadora.id ?? safeRandomId(),
    status: transportadora.status || 'Ativa',
    cnpj: normalizarCnpj(transportadora.cnpj),
    cnpjRaiz: String(transportadora.cnpjRaiz || transportadora.cnpj_raiz || obterRaizCnpj(transportadora.cnpj)).replace(/\D/g, '').slice(0, 8),
    tde: Number(transportadora.tde) || 0,
    tdeCnpjs: normalizarRegrasTde(transportadora.tdeCnpjs, transportadora.tde),
    origens: Array.isArray(transportadora.origens)
      ? transportadora.origens.map(normalizeOrigem)
      : [],
  };
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function persistLocalState(transportadoras) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(transportadoras));
    return true;
  } catch {
    return false;
  }
}

function readLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : parsed?.payload?.transportadoras || [];
  } catch {
    return [];
  }
}

function normCidade(cidade) {
  return String(cidade || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

function sameOrigem(current, imported) {
  return (
    normCidade(current.cidade) === normCidade(imported.cidade) &&
    String(current.canal || 'ATACADO').toUpperCase() ===
      String(imported.canal || 'ATACADO').toUpperCase()
  );
}

function mergeImport(prev, payload, tipo, grupoTabelaAlternativa = null, alvo = null) {
  const next = clone(prev).map(normalizeTransportadora);

  payload.transportadoras.forEach((item) => {
    // Quando o import parte da tela de uma origem específica (CrudTab), `alvo`
    // traz o id exato da transportadora/origem em edição. Isso evita casar por
    // nome/cidade — que quebra com nomes duplicados (ex.: "PSS LOGISTICA" e
    // "PSS LOGISTICA " com espaço sobrando) ou variações de acentuação — e faz
    // o import cair silenciosamente numa transportadora/origem diferente da
    // que o usuário está vendo na tela.
    let transportadora = alvo?.transportadoraId
      ? next.find((current) => String(current.id) === String(alvo.transportadoraId))
      : next.find(
          (current) =>
            String(current.nome || '').toLowerCase() === String(item.nome || '').toLowerCase()
        );

    if (alvo?.transportadoraId && !transportadora) {
      // Import feito a partir da tela de uma origem específica, mas o id da
      // transportadora não existe mais no estado atual (ex.: aba ficou aberta
      // depois de a transportadora ser excluída em outra aba). Não criar uma
      // transportadora nova do zero — isso esconderia o problema.
      throw new Error('Não foi possível localizar a transportadora desta tela para salvar o import. Recarregue a página e tente de novo.');
    }

    if (!transportadora) {
      transportadora = normalizeTransportadora({
        nome: item.nome,
        status: item.status || 'Ativa',
        origens: [],
      });
      next.push(transportadora);
    }

    if (alvo?.origemId && !(transportadora.origens || []).some((current) => String(current.id) === String(alvo.origemId))) {
      throw new Error('Não foi possível localizar esta origem para salvar o import. Recarregue a página e tente de novo.');
    }

    let origem = alvo?.origemId
      ? (transportadora.origens || []).find((current) => String(current.id) === String(alvo.origemId))
      : (transportadora.origens || []).find((current) => sameOrigem(current, item.origem));

    if (!origem) {
      origem = normalizeOrigem({
        cidade: item.origem.cidade,
        canal: item.origem.canal || 'ATACADO',
        status: item.origem.status || 'Ativa',
        generalidades: item.origem.generalidades,
        rotas: [],
        cotacoes: [],
        taxasEspeciais: [],
      });
      transportadora.origens = [...(transportadora.origens || []), origem];
    }

    if (tipo === 'generalidades' && item.origem.generalidades) {
      origem.generalidades = mergeGeneralidades(item.origem.generalidades);
    }

    if (tipo === 'rotas') {
      const enriched = (item.origem.rotas || []).map((row) => ({
        ...row,
        id: row.id ?? safeRandomId(),
        grupoTabelaAlternativa: grupoTabelaAlternativa || null,
      }));
      origem.rotas = [...(origem.rotas || []), ...enriched];
    }

    if (tipo === 'cotacoes') {
      const enriched = (item.origem.cotacoes || []).map((row) => ({
        ...row,
        id: row.id ?? safeRandomId(),
        grupoTabelaAlternativa: grupoTabelaAlternativa || null,
      }));
      origem.cotacoes = [...(origem.cotacoes || []), ...enriched];
    }

    if (tipo === 'taxas') {
      const enriched = (item.origem.taxasEspeciais || []).map((row) => ({
        ...row,
        id: row.id ?? safeRandomId(),
        grupoTabelaAlternativa: grupoTabelaAlternativa || null,
      }));
      origem.taxasEspeciais = [...(origem.taxasEspeciais || []), ...enriched];
    }

    if (origem.validado && ['generalidades', 'rotas', 'cotacoes', 'taxas'].includes(tipo)) {
      origem.validado = false;
      origem.validado_em = null;
      origem.validado_por = null;
    }
  });

  return next.map(normalizeTransportadora);
}

function mergeImportBatch(prev, payloads = [], tipo) {
  return (payloads || []).reduce((acc, payload) => mergeImport(acc, payload, tipo), prev);
}


function contarItensTransportadora(transportadora = {}) {
  const origens = Array.isArray(transportadora.origens) ? transportadora.origens : [];
  return origens.reduce(
    (acc, origem) => {
      acc.origens += 1;
      acc.rotas += Array.isArray(origem.rotas) ? origem.rotas.length : 0;
      acc.cotacoes += Array.isArray(origem.cotacoes) ? origem.cotacoes.length : 0;
      acc.taxasEspeciais += Array.isArray(origem.taxasEspeciais) ? origem.taxasEspeciais.length : 0;
      if (origem.generalidades) acc.generalidades += 1;
      return acc;
    },
    { origens: 0, rotas: 0, cotacoes: 0, taxasEspeciais: 0, generalidades: 0 }
  );
}

function montarMensagemContagem(contagem = {}) {
  return `${contagem.origens || 0} origem(ns), ${contagem.rotas || 0} rota(s), ${contagem.cotacoes || 0} frete(s), ${contagem.taxasEspeciais || 0} taxa(s) e ${contagem.generalidades || 0} generalidade(s)`;
}

export function useFreteStore(sessao = null) {
  const [transportadoras, setTransportadoras] = useState([]);
  const [syncStatus, setSyncStatus] = useState({
    modo: bancoConfigurado() ? 'supabase' : 'local',
    carregando: false,
    sincronizando: false,
    erro: '',
    ultimaSincronizacao: '',
    fonte: bancoConfigurado() ? 'supabase-seguro' : 'local',
    resumoBase: null,
    conferenciaBase: null,
    carregandoDetalheId: null,
    carregandoDetalheIds: [],
  });
  const loadedRef = useRef(false);

  useEffect(() => {
    if (loadedRef.current) {
      persistLocalState(transportadoras);
    }
  }, [transportadoras]);

  useEffect(() => {
    let cancelled = false;

    async function carregar() {
      setSyncStatus((prev) => ({ ...prev, carregando: true, erro: '' }));

      if (!bancoConfigurado()) {
        const cacheLocal = readLocalState();
        if (cancelled) return;
        setTransportadoras((cacheLocal || []).map(normalizeTransportadora));
        loadedRef.current = true;
        setSyncStatus((prev) => ({ ...prev, carregando: false, fonte: 'local' }));
        return;
      }

      const MAX_TENTATIVAS = 3;
      let ultimoErro = null;
      for (let tentativa = 1; tentativa <= MAX_TENTATIVAS; tentativa++) {
        if (cancelled) return;
        try {
          const resumo = await carregarResumoBaseDb();
          if (cancelled) return;
          setTransportadoras((resumo.transportadoras || []).map(normalizeTransportadora));
          loadedRef.current = true;
          setSyncStatus((prev) => ({
            ...prev,
            carregando: false,
            fonte: 'supabase-resumo',
            resumoBase: resumo.resumo,
            erro: '',
          }));
          return;
        } catch (error) {
          ultimoErro = error;
          if (tentativa < MAX_TENTATIVAS) {
            setSyncStatus((prev) => ({
              ...prev,
              erro: `Tentativa ${tentativa}/${MAX_TENTATIVAS} falhou. Reconectando em 2s...`,
            }));
            await new Promise((res) => setTimeout(res, 2000));
          }
        }
      }

      if (cancelled) return;
      const cacheLocal = readLocalState();
      setTransportadoras((cacheLocal || []).map(normalizeTransportadora));
      loadedRef.current = true;
      setSyncStatus((prev) => ({
        ...prev,
        carregando: false,
        fonte: cacheLocal.length ? 'local-fallback' : 'local',
        erro: ultimoErro?.message || 'Falha ao conectar ao Supabase. Usando cache local.',
      }));
    }

    carregar();
    return () => {
      cancelled = true;
    };
  }, []);

  // Só Gestão e Gestor de Auditoria de Fretes podem alterar cadastros de
  // transportadoras. Guard central: qualquer método que grave dado passa por
  // aqui primeiro, independente de qual botão da tela chamou.
  const podeEditarTransportadoras = () => usuarioPodeEditarTransportadoras(sessao);
  const ERRO_SEM_PERMISSAO = 'Apenas Gestão ou Gestor de Auditoria de Fretes podem alterar transportadoras.';

  function salvarAutomaticamente(next, acao = 'alteração', secao = 'cadastros') {
    // As alterações na tela de Transportadoras ficam como rascunho local.
    // O envio ao Supabase agora acontece somente pelo botão "Salvar alterações"
    // para evitar sobrescrever campos enquanto a transportadora ainda está carregando.
    persistLocalState(next);
    setSyncStatus((prev) => ({
      ...prev,
      sincronizando: false,
      erro: '',
      rascunhoLocal: true,
      ultimaAlteracaoLocal: new Date().toISOString(),
      mensagemLocal: `${acao} mantida localmente. Clique em Salvar alterações para enviar ao Supabase.`,
      secaoRascunho: secao,
    }));
  }

  const aplicarAlteracao = (updater, acao = 'alteração', secao = 'cadastros') => {
    const baseAtual = Array.isArray(transportadoras) ? transportadoras : [];
    const next = typeof updater === 'function' ? updater(baseAtual) : updater;
    const normalized = (next || []).map(normalizeTransportadora);

    setTransportadoras(normalized);
    salvarAutomaticamente(normalized, acao, secao);
  };

  const finalizarExclusao = async () => {
    const resumoAtualizado = await carregarResumoBaseDb().catch(() => null);
    setSyncStatus((prev) => ({
      ...prev,
      sincronizando: false,
      fonte: 'supabase-resumo',
      ultimaSincronizacao: new Date().toISOString(),
      resumoBase: resumoAtualizado?.resumo || prev.resumoBase,
    }));
  };

  const erroExclusao = (error, mensagem) => {
    setSyncStatus((prev) => ({
      ...prev,
      sincronizando: false,
      erro: error.message || mensagem,
    }));
  };

  const api = useMemo(
    () => ({
      transportadoras,
      syncStatus,
      podeEditarTransportadoras: podeEditarTransportadoras(),
      async atualizarResumo() {
        if (!bancoConfigurado()) {
          setSyncStatus((prev) => ({
            ...prev,
            erro: 'Supabase não configurado. Não foi possível atualizar a base.',
          }));
          return false;
        }

        setSyncStatus((prev) => ({ ...prev, carregando: true, erro: '' }));

        try {
          const resumo = await carregarResumoBaseDb();

          setTransportadoras((resumo.transportadoras || []).map(normalizeTransportadora));

          setSyncStatus((prev) => ({
            ...prev,
            carregando: false,
            fonte: 'supabase-resumo',
            resumoBase: resumo.resumo,
            ultimaSincronizacao: new Date().toISOString(),
          }));

          return true;
        } catch (error) {
          setSyncStatus((prev) => ({
            ...prev,
            carregando: false,
            erro: error.message || 'Erro ao atualizar base pelo Supabase.',
          }));
          return false;
        }
      },
      async conferirBase() {
        if (!bancoConfigurado()) {
          setSyncStatus((prev) => ({
            ...prev,
            erro: 'Supabase não configurado. Não foi possível conferir a base.',
          }));
          return null;
        }

        setSyncStatus((prev) => ({ ...prev, carregando: true, erro: '' }));

        try {
          const conferencia = await carregarConferenciaBaseDb();

          setSyncStatus((prev) => ({
            ...prev,
            carregando: false,
            fonte: 'supabase-resumo',
            conferenciaBase: conferencia,
            ultimaSincronizacao: new Date().toISOString(),
          }));

          return conferencia;
        } catch (error) {
          setSyncStatus((prev) => ({
            ...prev,
            carregando: false,
            erro: error.message || 'Erro ao conferir base pelo Supabase.',
          }));
          return null;
        }
      },
      async sincronizarAgora() {
        if (!bancoConfigurado()) return false;
        setSyncStatus((prev) => ({ ...prev, sincronizando: true, erro: '' }));
        try {
          const result = await salvarBaseCompletaDb(transportadoras);
          setSyncStatus((prev) => ({
            ...prev,
            sincronizando: false,
            ultimaSincronizacao: result?.updated_at || new Date().toISOString(),
            fonte: 'supabase-seguro',
          }));
          return true;
        } catch (error) {
          setSyncStatus((prev) => ({
            ...prev,
            sincronizando: false,
            erro: error.message || 'Erro ao sincronizar agora.',
          }));
          return false;
        }
      },
      async carregarDoBanco() {
        if (!bancoConfigurado()) return false;
        setSyncStatus((prev) => ({ ...prev, carregando: true, erro: '' }));
        try {
          const snapshot = await carregarSnapshotFretesDb();
          const base = snapshot?.payload?.transportadoras || [];
          setTransportadoras((base || []).map(normalizeTransportadora));
          setSyncStatus((prev) => ({
            ...prev,
            carregando: false,
            ultimaSincronizacao: snapshot?.updated_at || snapshot?.payload?.updatedAt || '',
            fonte: 'supabase-snapshot',
          }));
          return true;
        } catch (error) {
          setSyncStatus((prev) => ({
            ...prev,
            carregando: false,
            erro: error.message || 'Erro ao carregar base do banco.',
          }));
          return false;
        }
      },
      async importarESalvar(payload, tipo) {
        if (!podeEditarTransportadoras()) return { ok: false, erro: new Error(ERRO_SEM_PERMISSAO) };
        const next = mergeImport(transportadoras, payload, tipo);
        const normalized = (next || []).map(normalizeTransportadora);
        setTransportadoras(normalized);
        if (!bancoConfigurado()) return { ok: true, modo: 'local' };

        setSyncStatus((prev) => ({ ...prev, sincronizando: true, erro: '' }));
        try {
          const result = await salvarSecaoDb(normalized, tipo, undefined, { atualizarSnapshot: false });
          const resumoAtualizado = await carregarResumoBaseDb().catch(() => null);
          setSyncStatus((prev) => ({
            ...prev,
            sincronizando: false,
            ultimaSincronizacao: result?.updated_at || new Date().toISOString(),
            fonte: 'supabase-resumo',
            resumoBase: resumoAtualizado?.resumo || prev.resumoBase,
          }));
          registrarAlteracaoTransportadora(sessao, { tipo: 'importacao', secao: tipo, detalhe: `Importação de ${tipo}` });
          return { ok: true };
        } catch (error) {
          setSyncStatus((prev) => ({
            ...prev,
            sincronizando: false,
            erro: error.message || 'Erro ao salvar seção.',
          }));
          return { ok: false, erro: error };
        }
      },
      async importarLoteESalvar(payloads, tipo) {
        if (!podeEditarTransportadoras()) return { ok: false, erro: new Error(ERRO_SEM_PERMISSAO) };
        const listaPayloads = Array.isArray(payloads) ? payloads.filter(Boolean) : [];
        if (!listaPayloads.length) return { ok: true, modo: bancoConfigurado() ? 'supabase' : 'local' };

        const next = mergeImportBatch(transportadoras, listaPayloads, tipo);
        const normalized = (next || []).map(normalizeTransportadora);

        setTransportadoras(normalized);

        if (!bancoConfigurado()) return { ok: true, modo: 'local' };

        setSyncStatus((prev) => ({ ...prev, sincronizando: true, erro: '' }));

        try {
          const result = await salvarSecaoDb(normalized, tipo, undefined, { atualizarSnapshot: false });
          const resumoAtualizado = await carregarResumoBaseDb().catch(() => null);
          setSyncStatus((prev) => ({
            ...prev,
            sincronizando: false,
            ultimaSincronizacao: result?.updated_at || new Date().toISOString(),
            fonte: 'supabase-resumo',
            resumoBase: resumoAtualizado?.resumo || prev.resumoBase,
          }));
          registrarAlteracaoTransportadora(sessao, { tipo: 'importacao_lote', secao: tipo, detalhe: `Importação em lote de ${tipo} (${listaPayloads.length} arquivo(s))` });
          return { ok: true };
        } catch (error) {
          setSyncStatus((prev) => ({
            ...prev,
            sincronizando: false,
            erro: error.message || 'Erro ao salvar lote.',
          }));
          return { ok: false, erro: error };
        }
      },
      // Carga rápida: generalidades + contagem de rotas/fretes/taxas por origem.
      // Não traz as linhas (a tela lê por página direto do banco) e nunca
      // sobrescreve uma transportadora já carregada por completo.
      async carregarResumoTransportadora(transportadoraId) {
        if (!transportadoraId || !bancoConfigurado()) return false;
        const atual = (transportadoras || []).find((item) => String(item.id) === String(transportadoraId));
        if (!atual || atual.detalheCarregado || atual.resumoDetalhado) return true;
        if (syncStatus?.rascunhoLocal) return false;
        try {
          const origensResumo = await carregarResumoDetalheTransportadoraDb(transportadoraId);
          if (!origensResumo) return false;
          const porId = new Map(origensResumo.map((item) => [String(item.id), item]));
          setTransportadoras((prev) =>
            (prev || []).map((item) => {
              if (String(item.id) !== String(transportadoraId) || item.detalheCarregado) return item;
              return normalizeTransportadora({
                ...item,
                resumoDetalhado: true,
                origens: (item.origens || []).map((origem) => {
                  const resumo = porId.get(String(origem.id));
                  return resumo
                    ? {
                        ...origem,
                        generalidades: resumo.generalidades,
                        generalidadesAlternativas: resumo.generalidadesAlternativas,
                        vigenciasAlternativas: resumo.vigenciasAlternativas,
                        temTabelaAlternativa: resumo.temTabelaAlternativa,
                        totalRotas: resumo.totalRotas,
                        totalCotacoes: resumo.totalCotacoes,
                        totalTaxas: resumo.totalTaxas,
                        gruposAlternativos: resumo.gruposAlternativos,
                        resumoCarregado: true,
                      }
                    : origem;
                }),
              });
            })
          );
          return true;
        } catch (error) {
          setSyncStatus((prev) => ({ ...prev, erro: error.message || 'Erro ao carregar resumo da transportadora.' }));
          return false;
        }
      },
      async carregarTransportadoraCompleta(transportadoraId) {
        if (!transportadoraId || !bancoConfigurado()) return false;

        setSyncStatus((prev) => {
          const ids = new Set(prev.carregandoDetalheIds || []);
          ids.add(String(transportadoraId));
          return {
            ...prev,
            carregandoDetalheId: transportadoraId,
            carregandoDetalheIds: Array.from(ids),
            erro: '',
          };
        });

        const finalizarCarregamento = (prev) => {
          const ids = (prev.carregandoDetalheIds || []).filter((id) => String(id) !== String(transportadoraId));
          return {
            ...prev,
            carregandoDetalheId: ids.at(-1) || null,
            carregandoDetalheIds: ids,
          };
        };

        try {
          const atual = (transportadoras || []).find((item) => String(item.id) === String(transportadoraId));
          const completa = await carregarTransportadoraCompletaDb(transportadoraId, atual?.nome || '');
          if (!completa) {
            setSyncStatus(finalizarCarregamento);
            return false;
          }

          setTransportadoras((prev) =>
            (prev || []).map((item) =>
              String(item.id) === String(transportadoraId) ||
              String(item.nome || '').trim().toLowerCase() === String(completa.nome || '').trim().toLowerCase()
                ? normalizeTransportadora(completa)
                : item
            )
          );

          setSyncStatus((prev) => ({
            ...finalizarCarregamento(prev),
            fonte: 'supabase-detalhe',
          }));

          return true;
        } catch (error) {
          setSyncStatus((prev) => ({
            ...finalizarCarregamento(prev),
            erro: error.message || 'Erro ao carregar detalhes da transportadora.',
          }));
          return false;
        }
      },
      async carregarOrigemCompleta(transportadoraId, origemId) {
        if (!transportadoraId || !origemId || !bancoConfigurado()) return false;
        setSyncStatus((prev) => ({ ...prev, carregandoDetalheId: transportadoraId, erro: '' }));
        try {
          const origemCompleta = await carregarOrigemCompletaDb(origemId);
          if (origemCompleta) {
            setTransportadoras((prev) => {
              try {
                return (prev || []).map((item) =>
                  String(item.id) !== String(transportadoraId)
                    ? item
                    : normalizeTransportadora({
                        ...item,
                        origens: (item.origens || []).map((origem) =>
                          String(origem.id) === String(origemId) ? { ...origem, ...origemCompleta } : origem
                        ),
                      })
                );
              } catch (err) {
                console.error('[carregarOrigemCompleta] falha ao normalizar dados:', err);
                return prev;
              }
            });
          }
          setSyncStatus((prev) => ({ ...prev, carregandoDetalheId: null }));
          return Boolean(origemCompleta);
        } catch (error) {
          setSyncStatus((prev) => ({
            ...prev,
            carregandoDetalheId: null,
            erro: error.message || 'Erro ao carregar a origem.',
          }));
          return false;
        }
      },
      async salvarTransportadoraCompleta(transportadoraId, origemId = null) {
        if (!podeEditarTransportadoras()) return { ok: false, erro: new Error(ERRO_SEM_PERMISSAO) };
        if (!bancoConfigurado()) {
          return { ok: false, erro: new Error('Supabase não configurado. A base foi mantida apenas localmente.') };
        }

        const atual = (transportadoras || []).find((item) => String(item.id) === String(transportadoraId));
        if (!atual) {
          return { ok: false, erro: new Error('Transportadora não encontrada para salvar.') };
        }

        const baseSalvar = origemId
          ? {
              ...atual,
              origens: (atual.origens || []).filter((origem) => String(origem.id) === String(origemId)),
            }
          : atual;

        const normalized = normalizeTransportadora(baseSalvar);
        const contagem = contarItensTransportadora(normalized);

        setSyncStatus((prev) => ({ ...prev, sincronizando: true, erro: '' }));

        try {
          await salvarSecaoDb([normalized], ['generalidades', 'rotas', 'cotacoes', 'taxas'], undefined, { atualizarSnapshot: false });

          const resumoAtualizado = await carregarResumoBaseDb().catch(() => null);
          setSyncStatus((prev) => ({
            ...prev,
            sincronizando: false,
            ultimaSincronizacao: new Date().toISOString(),
            fonte: 'supabase-detalhe-salvo',
            resumoBase: resumoAtualizado?.resumo || prev.resumoBase,
            rascunhoLocal: false,
            mensagemLocal: '',
            secaoRascunho: '',
          }));

          registrarAlteracaoTransportadora(sessao, {
            tipo: origemId ? 'salvar_origem' : 'salvar_transportadora',
            transportadoraId,
            transportadoraNome: atual?.nome,
            origemId,
            detalhe: `Salvou ${montarMensagemContagem(contagem)}`,
          });

          return {
            ok: true,
            contagem,
            mensagem: contagem.origens
              ? `Salvo no Supabase: ${montarMensagemContagem(contagem)}.`
              : 'Cadastro da transportadora salvo no Supabase. A modalidade Lotação não exige origem.',
          };
        } catch (error) {
          setSyncStatus((prev) => ({
            ...prev,
            sincronizando: false,
            erro: error.message || 'Erro ao salvar transportadora no Supabase.',
          }));
          return { ok: false, erro: error, contagem };
        }
      },
      async salvarOrigemCompleta(transportadoraId, origemId) {
        return this.salvarTransportadoraCompleta(transportadoraId, origemId);
      },
      resetarBase() {
        if (!podeEditarTransportadoras()) return;
        setTransportadoras([]);
      },
      // `grupoTabelaAlternativa` (opcional, mesma semântica de salvarLinha):
      // null/omitido = generalidades da tabela principal (comportamento de
      // sempre); um rótulo grava/atualiza a generalidade daquela tabela
      // alternativa, sem afetar a principal nem outras alternativas.
      async salvarGeneralidades(transportadoraId, origemId, generalidades, grupoTabelaAlternativa = null) {
        if (!podeEditarTransportadoras()) return { ok: false, erro: new Error(ERRO_SEM_PERMISSAO) };
        const generalidadesAtualizadas = mergeGeneralidades(generalidades);
        const origemAnterior = (transportadoras || []).find((t) => String(t.id) === String(transportadoraId))
          ?.origens?.find((o) => String(o.id) === String(origemId));
        const aplicarNaOrigem = (o) => {
          if (!grupoTabelaAlternativa) {
            return invalidarValidacaoSeNecessario({ ...o, generalidades: generalidadesAtualizadas });
          }
          const outras = (o.generalidadesAlternativas || []).filter(
            (item) => item.grupoTabelaAlternativa !== grupoTabelaAlternativa
          );
          return invalidarValidacaoSeNecessario({
            ...o,
            generalidadesAlternativas: [
              ...outras,
              { ...generalidadesAtualizadas, grupoTabelaAlternativa },
            ],
          });
        };
        const next = (transportadoras || []).map((t) =>
          String(t.id) !== String(transportadoraId)
            ? t
            : {
                ...t,
                origens: (t.origens || []).map((o) =>
                  String(o.id) !== String(origemId) ? o : aplicarNaOrigem(o)
                ),
              }
        ).map(normalizeTransportadora);
        setTransportadoras(next);
        persistLocalState(next);

        if (!bancoConfigurado()) {
          salvarAutomaticamente(next, 'generalidades', 'generalidades');
          return { ok: true, modo: 'local' };
        }

        setSyncStatus((prev) => ({ ...prev, sincronizando: true, erro: '' }));
        try {
          const atual = next.find((item) => String(item.id) === String(transportadoraId));
          const opcoesPersistencia = {
            invalidarValidacao: Boolean(origemAnterior?.validado),
            transportadoraId,
            transportadoraNome: atual?.nome || '',
            cidade: origemAnterior?.cidade || '',
            canal: origemAnterior?.canal || '',
            grupoTabelaAlternativa,
          };
          let resultadoPersistencia;
          try {
            resultadoPersistencia = await salvarGeneralidadesOrigemDb(origemId, generalidadesAtualizadas, opcoesPersistencia);
          } catch (erroPontual) {
            if (erroPontual?.code !== 'ORIGEM_NAO_PERSISTIDA' || !atual) throw erroPontual;
            // Origem nova (só na tela): grava a origem inteira e depois as generalidades.
            const somenteOrigem = normalizeTransportadora({
              ...atual,
              origens: (atual.origens || []).filter((origem) => String(origem.id) === String(origemId)),
            });
            await salvarSecaoDb([somenteOrigem], ['generalidades', 'rotas', 'cotacoes', 'taxas'], undefined, { atualizarSnapshot: false });
            resultadoPersistencia = await salvarGeneralidadesOrigemDb(origemId, generalidadesAtualizadas, opcoesPersistencia);
          }
          if (String(resultadoPersistencia.origemId) !== String(origemId)) {
            setTransportadoras((prev) => (prev || []).map((transportadora) =>
              String(transportadora.id) !== String(transportadoraId)
                ? transportadora
                : {
                    ...transportadora,
                    origens: (transportadora.origens || []).map((origem) =>
                      String(origem.id) === String(origemId)
                        ? { ...origem, id: resultadoPersistencia.origemId }
                        : origem
                    ),
                  }
            ));
          }
          setSyncStatus((prev) => ({
            ...prev,
            sincronizando: false,
            rascunhoLocal: false,
            ultimaSincronizacao: new Date().toISOString(),
            fonte: 'supabase-generalidade-pontual',
            mensagemLocal: 'Generalidades salvas diretamente no Supabase.',
          }));
          registrarAlteracaoTransportadora(sessao, {
            tipo: 'salvar_generalidades', transportadoraId, transportadoraNome: atual?.nome,
            origemId, detalhe: 'Salvou somente as generalidades da origem editada.',
          });
          return { ok: true, modo: 'supabase', atualizadas: 1 };
        } catch (error) {
          setSyncStatus((prev) => ({ ...prev, sincronizando: false, rascunhoLocal: true, erro: error.message || 'Erro ao salvar generalidades.' }));
          return { ok: false, erro: error };
        }
      },
      // TDE por CNPJ do destinatário: valor + lista de CNPJs valem para a
      // transportadora inteira (todas as origens), não por origem.
      atualizarTde(transportadoraId, { tde, tdeCnpjs } = {}) {
        if (!podeEditarTransportadoras()) return;
        aplicarAlteracao(
          (prev) =>
            prev.map((t) =>
              t.id !== transportadoraId
                ? t
                : {
                    ...t,
                    tde: tde !== undefined ? Number(tde) || 0 : t.tde,
                    tdeCnpjs: tdeCnpjs !== undefined
                      ? normalizarRegrasTde(tdeCnpjs, tde !== undefined ? tde : t.tde)
                      : t.tdeCnpjs,
                  }
            ),
          'tde',
          'generalidades'
        );
      },
      salvarOrigem(transportadoraId, origem) {
        if (!podeEditarTransportadoras()) return;
        aplicarAlteracao(
          (prev) =>
            prev.map((t) => {
              if (t.id !== transportadoraId) return t;
              const normalized = invalidarValidacaoSeNecessario(normalizeOrigem(origem));
              const exists = t.origens.some((o) => o.id === normalized.id);
              const origens = exists
                ? t.origens.map((o) => (o.id === normalized.id ? normalized : o))
                : [...t.origens, normalized];
              return { ...t, origens };
            }),
          'origem',
          'origem'
        );
      },
      // Marca/desmarca a origem como validada (tabela conferida via simulação/auditoria).
      // Salva direto no Supabase (não fica pendente de "Salvar alterações").
      async marcarOrigemValidada(transportadoraId, origemId, validado, usuarioNome) {
        if (!podeEditarTransportadoras()) return { ok: false, erro: new Error(ERRO_SEM_PERMISSAO) };
        const validadoEm = validado ? new Date().toISOString() : null;
        const validadoPor = validado ? (usuarioNome || null) : null;

        setTransportadoras((prev) =>
          (prev || []).map((t) =>
            t.id !== transportadoraId
              ? t
              : {
                  ...t,
                  origens: t.origens.map((o) =>
                    o.id !== origemId
                      ? o
                      : { ...o, validado: Boolean(validado), validado_em: validadoEm, validado_por: validadoPor }
                  ),
                }
          )
        );

        if (!bancoConfigurado()) return { ok: true, modo: 'local' };

        try {
          await atualizarValidacaoOrigemDb(origemId, { validado, validadoEm, validadoPor });
          setSyncStatus((prev) => ({ ...prev, erro: '', ultimaSincronizacao: new Date().toISOString() }));
          registrarAlteracaoTransportadora(sessao, {
            tipo: validado ? 'validacao_origem' : 'invalidacao_origem',
            transportadoraId,
            origemId,
            detalhe: validado ? 'Marcou origem como validada' : 'Removeu validação da origem',
          });
          return { ok: true };
        } catch (error) {
          setSyncStatus((prev) => ({ ...prev, erro: error.message || 'Erro ao salvar validação no Supabase.' }));
          return { ok: false, erro: error };
        }
      },
      // Tabela HUB da origem (cidades de emissão do CT-e, vigência e % de custo
      // de transferência). Salva direto no Supabase, como a validação.
      async salvarHubOrigem(transportadoraId, origemId, config = {}) {
        if (!podeEditarTransportadoras()) return { ok: false, erro: new Error(ERRO_SEM_PERMISSAO) };
        const hubConfig = {
          hub: Boolean(config.hub),
          hubCidadesEmissao: Array.isArray(config.hubCidadesEmissao) ? config.hubCidadesEmissao : [],
          hubVigenciaInicio: config.hubVigenciaInicio || '',
          hubCustoTransferenciaPct: Number(config.hubCustoTransferenciaPct) || 0,
        };
        try {
          if (bancoConfigurado()) await salvarHubOrigemDb(origemId, hubConfig);
        } catch (error) {
          return { ok: false, erro: error };
        }
        setTransportadoras((prev) =>
          (prev || []).map((t) =>
            t.id !== transportadoraId
              ? t
              : { ...t, origens: t.origens.map((o) => (o.id !== origemId ? o : { ...o, ...hubConfig })) }
          )
        );
        registrarAlteracaoTransportadora(sessao, {
          tipo: 'tabela_hub_origem',
          transportadoraId,
          origemId,
          detalhe: hubConfig.hub
            ? `Tabela HUB: emissão em ${hubConfig.hubCidadesEmissao.join(', ') || '-'}; vigência ${hubConfig.hubVigenciaInicio || 'sempre'}; transferência ${hubConfig.hubCustoTransferenciaPct}%`
            : 'Desmarcou Tabela HUB',
        });
        return { ok: true };
      },
      // Flag da transportadora: na Auditoria, CT-e divergente é recalculado pelo
      // outro canal (B2C <-> ATACADO) e aceito se fechar. Salva direto no Supabase.
      async salvarAceitaCanalInvertido(transportadoraId, aceita) {
        if (!podeEditarTransportadoras()) return { ok: false, erro: new Error(ERRO_SEM_PERMISSAO) };
        try {
          if (bancoConfigurado()) await salvarAceitaCanalInvertidoDb(transportadoraId, aceita);
        } catch (error) {
          return { ok: false, erro: error };
        }
        setTransportadoras((prev) =>
          (prev || []).map((t) => (t.id !== transportadoraId ? t : { ...t, aceitaCanalInvertido: Boolean(aceita) }))
        );
        registrarAlteracaoTransportadora(sessao, {
          tipo: 'aceita_canal_invertido',
          transportadoraId,
          detalhe: aceita ? 'Ligou: aceitar canal invertido (B2C x ATACADO) na auditoria' : 'Desligou: aceitar canal invertido na auditoria',
        });
        return { ok: true };
      },
      // Flag da transportadora: opera lotação (mesmo sem tabela vigente). Na Auditoria o CT-e dela
      // é conferido pela tabela de lotação, DIST da TransGP ou viagem do fluxo.
      async salvarOperaLotacao(transportadoraId, opera) {
        if (!podeEditarTransportadoras()) return { ok: false, erro: new Error(ERRO_SEM_PERMISSAO) };
        try {
          if (bancoConfigurado()) await salvarOperaLotacaoDb(transportadoraId, opera);
        } catch (error) {
          return { ok: false, erro: error };
        }
        setTransportadoras((prev) =>
          (prev || []).map((t) => (t.id !== transportadoraId ? t : { ...t, operaLotacao: Boolean(opera) }))
        );
        registrarAlteracaoTransportadora(sessao, {
          tipo: 'opera_lotacao',
          transportadoraId,
          detalhe: opera ? 'Ligou: transportadora opera lotação (auditoria busca DIST/tabela de lotação)' : 'Desligou: transportadora opera lotação',
        });
        return { ok: true };
      },
      // Flag da transportadora: Diagnóstico mostra o card de faturas aptas à antecipação.
      async salvarFazAntecipacao(transportadoraId, faz) {
        if (!podeEditarTransportadoras()) return { ok: false, erro: new Error(ERRO_SEM_PERMISSAO) };
        try {
          if (bancoConfigurado()) await salvarFazAntecipacaoDb(transportadoraId, faz);
        } catch (error) {
          return { ok: false, erro: error };
        }
        setTransportadoras((prev) =>
          (prev || []).map((t) => (t.id !== transportadoraId ? t : { ...t, fazAntecipacao: Boolean(faz) }))
        );
        registrarAlteracaoTransportadora(sessao, {
          tipo: 'faz_antecipacao',
          transportadoraId,
          detalhe: faz ? 'Ligou: transportadora faz antecipação de faturas' : 'Desligou: antecipação de faturas',
        });
        return { ok: true };
      },
      // Atualiza só o canal da origem (merge), preservando rotas/cotações/taxas.
      // Usado para trocar o canal direto no card, sem abrir o formulário.
      atualizarCanalOrigem(transportadoraId, origemId, canal) {
        if (!podeEditarTransportadoras()) return;
        const canalNormalizado = String(canal || 'ATACADO').toUpperCase() === 'AMBOS' ? 'ATACADO+B2C' : canal;
        aplicarAlteracao(
          (prev) =>
            prev.map((t) => (
              t.id !== transportadoraId
                ? t
                : { ...t, origens: t.origens.map((o) => (o.id !== origemId ? o : invalidarValidacaoSeNecessario({ ...o, canal: canalNormalizado }))) }
            )),
          'origem',
          'origem'
        );
      },
      // Move a origem (com rotas, cotacoes, taxas e generalidades) para outra
      // transportadora. Usado quando a publicacao de uma negociacao criou uma
      // transportadora separada em vez de entrar na que ja existia.
      async transferirOrigem(transportadoraId, origemId, destinoId) {
        if (!podeEditarTransportadoras()) return { ok: false, erro: new Error(ERRO_SEM_PERMISSAO) };
        if (!destinoId || String(destinoId) === String(transportadoraId)) {
          return { ok: false, erro: 'Escolha uma transportadora de destino diferente.' };
        }

        if (bancoConfigurado()) {
          setSyncStatus((prev) => ({ ...prev, sincronizando: true, erro: '' }));
          try {
            await transferirOrigemDb(origemId, destinoId);
          } catch (error) {
            setSyncStatus((prev) => ({ ...prev, sincronizando: false, erro: error.message || 'Erro ao transferir a origem no Supabase.' }));
            return { ok: false, erro: error.message || 'Erro ao transferir a origem no Supabase.' };
          }
          setSyncStatus((prev) => ({ ...prev, sincronizando: false, erro: '', ultimaSincronizacao: new Date().toISOString() }));
        }

        let movida = null;
        setTransportadoras((prev) => {
          const lista = prev || [];
          movida = (lista.find((t) => t.id === transportadoraId)?.origens || []).find((o) => o.id === origemId) || null;
          if (!movida) return lista;
          return lista.map((t) => {
            if (t.id === transportadoraId) return { ...t, origens: (t.origens || []).filter((o) => o.id !== origemId) };
            if (t.id === destinoId) return { ...t, origens: [...(t.origens || []), movida] };
            return t;
          });
        });

        registrarAlteracaoTransportadora(sessao, {
          tipo: 'transferencia_origem',
          transportadoraId,
          origemId,
          detalhe: `Transferiu a origem para a transportadora ${destinoId}`,
        });

        return { ok: true };
      },
      removerOrigem(transportadoraId, origemId) {
        if (!podeEditarTransportadoras()) return;
        setTransportadoras((prev) =>
          (prev || []).map((t) =>
            t.id !== transportadoraId
              ? t
              : {
                  ...t,
                  origens: t.origens.filter((o) => o.id !== origemId),
                }
          )
        );

        if (!bancoConfigurado()) return;

        setSyncStatus((prev) => ({ ...prev, sincronizando: true, erro: '' }));
        excluirOrigemDb(origemId)
          .then(finalizarExclusao)
          .then(() => registrarAlteracaoTransportadora(sessao, { tipo: 'exclusao_origem', transportadoraId, origemId, detalhe: 'Excluiu origem' }))
          .catch((error) => erroExclusao(error, 'Erro ao excluir origem no Supabase.'));
      },
      salvarTransportadora(transportadora) {
        if (!podeEditarTransportadoras()) return;
        aplicarAlteracao(
          (prev) => {
            const normalized = normalizeTransportadora(transportadora);
            const exists = prev.some((item) => item.id === normalized.id);
            return exists
              ? prev.map((item) => (item.id === normalized.id ? normalized : item))
              : [...prev, normalized];
          },
          'transportadora',
          'transportadora'
        );
      },
      async removerTransportadora(id) {
        if (!podeEditarTransportadoras()) return { ok: false, erro: new Error(ERRO_SEM_PERMISSAO) };
        const transportadoraNome = (transportadoras || []).find((item) => item.id === id)?.nome;
        const removerDoEstado = () => {
          setTransportadoras((prev) => (prev || []).filter((item) => String(item.id) !== String(id)));
        };

        if (!bancoConfigurado()) {
          removerDoEstado();
          return { ok: true, modo: 'local' };
        }

        setSyncStatus((prev) => ({ ...prev, sincronizando: true, erro: '' }));
        try {
          await excluirTransportadoraDb(id);
          removerDoEstado();
          await finalizarExclusao();
          await registrarAlteracaoTransportadora(sessao, { tipo: 'exclusao_transportadora', transportadoraId: id, transportadoraNome, detalhe: 'Excluiu transportadora' });
          return { ok: true };
        } catch (error) {
          erroExclusao(error, 'Erro ao excluir transportadora no Supabase.');
          return { ok: false, erro: error };
        }
      },
      salvarLinha(transportadoraId, origemId, secao, linha) {
        if (!podeEditarTransportadoras()) return false;
        aplicarAlteracao(
          (prev) =>
            prev.map((t) =>
              t.id !== transportadoraId
                ? t
                : {
                    ...t,
                    origens: t.origens.map((o) => {
                      if (o.id !== origemId) return o;
                      const lista = o[secao] ?? [];
                      const normalized = { ...linha, id: linha.id ?? safeRandomId() };
                      const exists = lista.some((item) => item.id === normalized.id);
                      return invalidarValidacaoSeNecessario({
                        ...o,
                        [secao]: exists
                          ? lista.map((item) => (item.id === normalized.id ? normalized : item))
                          : [...lista, normalized],
                      });
                    }),
                  }
            ),
          secao,
          secao
        );
        return true;
      },
      // `grupoTabelaAlternativa` (opcional): quando informado (incluindo null
      // explícito para "tabela principal"), só as linhas daquele grupo são
      // afetadas — usado pela aba de tabela alternativa em Transportadoras
      // pra não vazar uma alteração pra outros grupos da mesma origem.
      // `undefined` (omitido) mantém o comportamento antigo, afetando tudo.
      atualizarCampoSecaoOrigem(transportadoraId, origemId, secao, campo, valor, grupoTabelaAlternativa) {
        if (!podeEditarTransportadoras()) return;
        const pertenceAoGrupo = (item) =>
          grupoTabelaAlternativa === undefined || (item.grupoTabelaAlternativa || null) === (grupoTabelaAlternativa || null);
        aplicarAlteracao(
          (prev) => prev.map((t) => t.id !== transportadoraId ? t : ({
            ...t,
            origens: t.origens.map((o) => o.id !== origemId ? o : invalidarValidacaoSeNecessario({
              ...o,
              [secao]: (o[secao] || []).map((item) => (pertenceAoGrupo(item) ? { ...item, [campo]: valor } : item)),
            })),
          })),
          secao,
          secao
        );
      },
      // Reajusta várias linhas de uma só vez (um único aplicarAlteracao) — evita
      // o problema de chamar salvarLinha em loop, onde cada chamada lê o estado
      // anterior a qualquer uma das outras e só a última sobrevive.
      // `grupoTabelaAlternativa`: mesma semântica do método acima.
      reajustarSecaoOrigem(transportadoraId, origemId, secao, ajustesPercentuais = {}, grupoTabelaAlternativa) {
        if (!podeEditarTransportadoras()) return;
        const ajustes = Object.entries(ajustesPercentuais).filter(([, pct]) => Number(pct));
        if (!ajustes.length) return;
        const pertenceAoGrupo = (item) =>
          grupoTabelaAlternativa === undefined || (item.grupoTabelaAlternativa || null) === (grupoTabelaAlternativa || null);
        aplicarAlteracao(
          (prev) =>
            prev.map((t) =>
              t.id !== transportadoraId
                ? t
                : {
                    ...t,
                    origens: t.origens.map((o) => {
                      if (o.id !== origemId) return o;
                      const lista = o[secao] ?? [];
                      return invalidarValidacaoSeNecessario({
                        ...o,
                        [secao]: lista.map((item) => {
                          if (!pertenceAoGrupo(item)) return item;
                          const novo = { ...item };
                          ajustes.forEach(([campo, pct]) => {
                            const atual = Number(novo[campo]);
                            if (Number.isFinite(atual)) {
                              novo[campo] = Math.round(atual * (1 + Number(pct) / 100) * 100) / 100;
                            }
                          });
                          return novo;
                        }),
                      });
                    }),
                  }
            ),
          `reajuste em massa (${secao})`,
          secao
        );
      },
      removerLinha(transportadoraId, origemId, secao, linhaId) {
        if (!podeEditarTransportadoras()) return;
        setTransportadoras((prev) =>
          (prev || []).map((t) =>
            t.id !== transportadoraId
              ? t
              : {
                  ...t,
                  origens: t.origens.map((o) =>
                    o.id !== origemId
                      ? o
                      : invalidarValidacaoSeNecessario({
                          ...o,
                          [secao]: (o[secao] ?? []).filter((item) => item.id !== linhaId),
                        })
                  ),
                }
          )
        );

        if (!bancoConfigurado()) return;

        setSyncStatus((prev) => ({ ...prev, sincronizando: true, erro: '' }));
        excluirLinhaSecaoDb(secao, linhaId)
          .then(finalizarExclusao)
          .then(() => registrarAlteracaoTransportadora(sessao, { tipo: 'exclusao_linha', transportadoraId, origemId, secao, detalhe: `Excluiu item de ${secao}` }))
          .catch((error) => erroExclusao(error, `Erro ao excluir ${secao} no Supabase.`));
      },
      importarPayload(payload, tipo, grupoTabelaAlternativa = null, alvo = null) {
        if (!podeEditarTransportadoras()) return false;
        aplicarAlteracao((prev) => mergeImport(prev, payload, tipo, grupoTabelaAlternativa, alvo), tipo, tipo);
        return true;
      },
      // Unifica uma origem duplicada (criada por publicação de reajuste que não
      // casou com a origem existente) como tabela alternativa com vigência da
      // origem de destino, e recarrega a transportadora do banco.
      async converterOrigemEmReajuste(transportadoraId, origemPartidaId, origemDestinoId, inicioIso) {
        if (!podeEditarTransportadoras()) return { ok: false, erro: ERRO_SEM_PERMISSAO };
        if (!bancoConfigurado()) return { ok: false, erro: 'Disponível só com o Supabase configurado.' };
        setSyncStatus((prev) => ({ ...prev, sincronizando: true, erro: '' }));
        try {
          const resultado = await converterOrigemEmReajusteDb(origemPartidaId, origemDestinoId, inicioIso);
          await this.carregarTransportadoraCompleta(transportadoraId);
          setSyncStatus((prev) => ({ ...prev, sincronizando: false, erro: '', ultimaSincronizacao: new Date().toISOString() }));
          registrarAlteracaoTransportadora(sessao, {
            tipo: 'unificacao_origem_reajuste',
            transportadoraId,
            origemId: origemDestinoId,
            detalhe: `Unificou a origem ${origemPartidaId} em ${resultado.grupo} (vigência desde ${inicioIso})`,
          });
          return resultado;
        } catch (error) {
          const mensagem = error?.message || 'Erro ao unificar a origem.';
          setSyncStatus((prev) => ({ ...prev, sincronizando: false, erro: mensagem }));
          return { ok: false, erro: mensagem };
        }
      },
      // Define a janela de vigência de uma tabela alternativa (reajuste que entra
      // em uma data). Auditoria usa a data de emissão do CT-e pra escolher a tabela.
      async salvarVigenciaTabelaAlternativa(transportadoraId, origemId, grupoTabelaAlternativa, vigencia = {}) {
        if (!podeEditarTransportadoras()) return { ok: false, erro: new Error(ERRO_SEM_PERMISSAO) };
        if (!grupoTabelaAlternativa) return { ok: false, erro: new Error('Informe a tabela alternativa.') };
        const inicio = vigencia.inicio || '';
        const fim = vigencia.fim || '';
        const origemAnterior = (transportadoras || []).find((t) => String(t.id) === String(transportadoraId))
          ?.origens?.find((o) => String(o.id) === String(origemId));
        const next = (transportadoras || []).map((t) =>
          String(t.id) !== String(transportadoraId)
            ? t
            : {
                ...t,
                origens: (t.origens || []).map((o) => {
                  if (String(o.id) !== String(origemId)) return o;
                  const vigencias = { ...(o.vigenciasAlternativas || {}) };
                  if (inicio || fim) vigencias[grupoTabelaAlternativa] = { inicio, fim };
                  else delete vigencias[grupoTabelaAlternativa];
                  return { ...o, vigenciasAlternativas: vigencias };
                }),
              }
        ).map(normalizeTransportadora);
        setTransportadoras(next);
        persistLocalState(next);

        if (!bancoConfigurado()) return { ok: true, modo: 'local' };

        try {
          const atual = next.find((item) => String(item.id) === String(transportadoraId));
          await salvarVigenciaTabelaAlternativaDb(origemId, grupoTabelaAlternativa, { inicio, fim }, {
            transportadoraId,
            transportadoraNome: atual?.nome || '',
            cidade: origemAnterior?.cidade || '',
            canal: origemAnterior?.canal || '',
          });
          return { ok: true };
        } catch (error) {
          setSyncStatus((prev) => ({ ...prev, sincronizando: false, erro: error?.message || 'Erro ao salvar a vigência da tabela alternativa.' }));
          return { ok: false, erro: error };
        }
      },
      // Remove de uma vez as rotas, cotações, generalidades e taxas especiais
      // de uma tabela alternativa (grupoTabelaAlternativa) desta origem, sem
      // afetar a tabela principal nem outras alternativas. Usado pelo botão
      // "Excluir esta tabela alternativa" — evita ter que limpar cada seção
      // separadamente.
      excluirGrupoTabelaAlternativa(transportadoraId, origemId, grupoTabelaAlternativa) {
        if (!podeEditarTransportadoras() || !grupoTabelaAlternativa) return;
        const transportadora = (transportadoras || []).find((t) => t.id === transportadoraId);
        const origem = transportadora?.origens.find((o) => o.id === origemId);
        const pertence = (item) => String(item.grupoTabelaAlternativa || '') === String(grupoTabelaAlternativa);
        const idsRemovidos = [
          ...(origem?.rotas || []),
          ...(origem?.cotacoes || []),
          ...(origem?.taxasEspeciais || []),
        ]
          .filter(pertence)
          .map((item) => item.id);
        const tinhaGeneralidadeAlternativa = (origem?.generalidadesAlternativas || []).some(
          (item) => item.grupoTabelaAlternativa === grupoTabelaAlternativa
        ) || Boolean(origem?.vigenciasAlternativas?.[grupoTabelaAlternativa]);

        setTransportadoras((prev) =>
          (prev || []).map((t) =>
            t.id !== transportadoraId
              ? t
              : {
                  ...t,
                  origens: t.origens.map((o) => {
                    if (o.id !== origemId) return o;
                    return invalidarValidacaoSeNecessario({
                      ...o,
                      rotas: (o.rotas || []).filter((item) => !pertence(item)),
                      cotacoes: (o.cotacoes || []).filter((item) => !pertence(item)),
                      taxasEspeciais: (o.taxasEspeciais || []).filter((item) => !pertence(item)),
                      generalidadesAlternativas: (o.generalidadesAlternativas || []).filter(
                        (item) => item.grupoTabelaAlternativa !== grupoTabelaAlternativa
                      ),
                      vigenciasAlternativas: Object.fromEntries(
                        Object.entries(o.vigenciasAlternativas || {}).filter(([grupo]) => grupo !== grupoTabelaAlternativa)
                      ),
                    });
                  }),
                }
          )
        );

        if (!bancoConfigurado() || (!idsRemovidos.length && !tinhaGeneralidadeAlternativa)) return;

        setSyncStatus((prev) => ({ ...prev, sincronizando: true, erro: '' }));
        Promise.all([
          ...(origem?.rotas || []).filter(pertence).map((item) => excluirLinhaSecaoDb('rotas', item.id)),
          ...(origem?.cotacoes || []).filter(pertence).map((item) => excluirLinhaSecaoDb('cotacoes', item.id)),
          ...(origem?.taxasEspeciais || []).filter(pertence).map((item) => excluirLinhaSecaoDb('taxasEspeciais', item.id)),
          ...(tinhaGeneralidadeAlternativa ? [excluirGeneralidadesAlternativaDb(origemId, grupoTabelaAlternativa)] : []),
        ])
          .then(finalizarExclusao)
          .then(() =>
            registrarAlteracaoTransportadora(sessao, {
              tipo: 'exclusao_grupo_tabela_alternativa',
              transportadoraId,
              origemId,
              secao: 'rotas+cotacoes+generalidades+taxasEspeciais',
              detalhe: `Excluiu a tabela alternativa "${grupoTabelaAlternativa}"`,
            })
          )
          .catch((error) => erroExclusao(error, 'Erro ao excluir tabela alternativa no Supabase.'));
      },
      limparSecaoOrigem(transportadoraId, origemId, secao) {
        if (!podeEditarTransportadoras()) return;
        setTransportadoras((prev) =>
          (prev || []).map((t) =>
            t.id !== transportadoraId
              ? t
              : {
                  ...t,
                  origens: t.origens.map((o) =>
                    o.id !== origemId ? o : invalidarValidacaoSeNecessario({ ...o, [secao]: [] })
                  ),
                }
          )
        );

        if (!bancoConfigurado()) return;

        setSyncStatus((prev) => ({ ...prev, sincronizando: true, erro: '' }));
        limparSecaoOrigemDb(origemId, secao)
          .then(finalizarExclusao)
          .then(() => registrarAlteracaoTransportadora(sessao, { tipo: 'limpeza_secao', transportadoraId, origemId, secao, detalhe: `Limpou toda a seção de ${secao}` }))
          .catch((error) => erroExclusao(error, `Erro ao limpar ${secao} no Supabase.`));
      },
    }),
    [transportadoras, syncStatus, sessao]
  );

  return api;
}
