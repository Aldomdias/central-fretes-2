import { simularRealizadoLocalRapido } from '../utils/realizadoLocalEngine';
import { aplicarPayloadReforma } from '../utils/reformaTributaria.js';

function postProgress(payload) {
  self.postMessage({ type: 'progress', ...payload });
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  if (msg.type !== 'simular-realizado-local') return;
  aplicarPayloadReforma(msg);

  try {
    const result = await simularRealizadoLocalRapido({
      realizados: msg.realizados || [],
      transportadoras: msg.transportadoras || [],
      municipios: msg.municipios || [],
      nomeTransportadora: msg.nomeTransportadora || '',
      modoSimulacao: msg.modoSimulacao || 'rapido',
      gradeFrete: msg.gradeFrete || {},
      criterioB2c: msg.criterioB2c || {},
      onProgress: (payload) => postProgress(payload || {}),
    });
    self.postMessage({ type: 'done', result });
  } catch (error) {
    self.postMessage({ type: 'error', message: error?.message || 'Erro ao simular realizado local.' });
  }
};
