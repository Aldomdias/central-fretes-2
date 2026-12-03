import test from 'node:test';
import assert from 'node:assert/strict';

import { classificarNfsTracking, resumirTracking } from '../src/utils/provisaoTracking.js';

test('Mercado Livre sem CT-e fica informativo e fora da provisao', () => {
  const [nf] = classificarNfsTracking([{
    transportadora: 'MERCADO LIVRE BRASIL LTDA',
    valor_nf: 1000,
    frete_tracking: 120,
    chaves_cte: new Set(),
    retira: false,
    nfse: false,
    status: '',
    chave_nfe: '',
  }]);

  assert.equal(nf.situacao, 'MERCADO_LIVRE');
  assert.equal(nf.frete_estimado, 0);

  const resumo = resumirTracking([nf]);
  assert.equal(resumo.total.MERCADO_LIVRE.qtd, 1);
  assert.equal(resumo.total.pendente.qtd, 0);
  assert.equal(resumo.porTransportadora[0].pendente.qtd, 0);
});
