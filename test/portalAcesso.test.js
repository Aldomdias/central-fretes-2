import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bloqueado, conferirSenha, cookieSair, cookieSessao, entrar, gerarSenha, hashSenha, hashToken, lerCookie, MAX_TENTATIVAS, sessaoAtual,
} from '../api/_portalAcesso.mjs';

// Banco em memoria com o minimo usado pelo login (eq/maybeSingle/insert/update).
function dbFalso(tabelas) {
  return {
    tabelas,
    from(nome) {
      const filtros = [];
      let mudanca = null;
      const linhas = () => (tabelas[nome] || []).filter((r) => filtros.every(([c, v]) => String(r[c]) === String(v)));
      const b = {
        select: () => b,
        eq: (c, v) => { filtros.push([c, v]); return b; },
        is: () => b,
        maybeSingle: () => Promise.resolve({ data: linhas()[0] || null, error: null }),
        insert: (linha) => { (tabelas[nome] ||= []).push({ ...linha }); return Promise.resolve({ error: null }); },
        update: (campos) => { mudanca = campos; return b; },
        then: (ok) => { if (mudanca) linhas().forEach((r) => Object.assign(r, mudanca)); return Promise.resolve({ error: null }).then(ok); },
      };
      return b;
    },
  };
}

test('senha: gerada sem caracteres ambiguos, guardada so como hash com sal', () => {
  const s = gerarSenha();
  assert.equal(s.length, 12);
  assert.doesNotMatch(s, /[0O1lI]/);
  const { sal, hash } = hashSenha(s);
  assert.equal(conferirSenha(s, hash, sal), true);
  assert.equal(conferirSenha(`${s}x`, hash, sal), false);
  assert.notEqual(hashSenha(s).hash, hash); // sal diferente a cada vez
});

test('cookie de sessao: HttpOnly, Secure, SameSite e so no caminho do painel', () => {
  const c = cookieSessao('abc');
  assert.match(c, /^pa_sessao=abc; Path=\/api\/portal-antecipacao; HttpOnly; Secure; SameSite=Lax; Max-Age=43200$/);
  assert.match(cookieSair(), /Max-Age=0/);
  assert.equal(lerCookie('x=1; pa_sessao=zz; y=2', 'pa_sessao'), 'zz');
  assert.equal(lerCookie('', 'pa_sessao'), '');
});

test('login: senha certa abre sessao; errada nao diz se o usuario existe; 5 erradas bloqueiam', async () => {
  const { sal, hash } = hashSenha('Senha123abc');
  const db = dbFalso({ transportadora_portal_usuarios: [{ id: 'u1', transportadora_id: 'T1', login: '12345678000190', senha_hash: hash, senha_sal: sal, ativo: true, tentativas_falhas: 0 }] });
  const ok = await entrar(db, { login: '12.345.678/0001-90', senha: 'Senha123abc' });
  assert.equal(ok.ok, true);
  assert.match(ok.sessao, /^[0-9a-f]{64}$/);
  const s = db.tabelas.transportadora_portal_sessoes[0];
  assert.equal(s.token_hash, hashToken(ok.sessao)); // o valor do cookie nao fica no banco
  assert.notEqual(s.token_hash, ok.sessao);
  const atual = await sessaoAtual(db, `pa_sessao=${ok.sessao}`);
  assert.equal(atual.usuario.transportadora_id, 'T1');
  assert.equal(await sessaoAtual(db, 'pa_sessao=' + 'f'.repeat(64)), null);

  const naoExiste = await entrar(db, { login: '99999999000199', senha: 'x' });
  const errada = await entrar(db, { login: '12345678000190', senha: 'errada' });
  assert.equal(naoExiste.motivo, errada.motivo);
  for (let i = 1; i < MAX_TENTATIVAS; i += 1) await entrar(db, { login: '12345678000190', senha: 'errada' });
  const u = db.tabelas.transportadora_portal_usuarios[0];
  assert.equal(bloqueado(u), true);
  const durante = await entrar(db, { login: '12345678000190', senha: 'Senha123abc' });
  assert.equal(durante.ok, false);
  assert.match(durante.motivo, /bloqueado/);
});

test('login: usuario desativado nao entra e sessao dele deixa de valer', async () => {
  const { sal, hash } = hashSenha('abc');
  const db = dbFalso({ transportadora_portal_usuarios: [{ id: 'u1', transportadora_id: 'T1', login: '12345678000190', senha_hash: hash, senha_sal: sal, ativo: true }] });
  const ok = await entrar(db, { login: '12345678000190', senha: 'abc' });
  db.tabelas.transportadora_portal_usuarios[0].ativo = false;
  assert.equal(await sessaoAtual(db, `pa_sessao=${ok.sessao}`), null);
  assert.equal((await entrar(db, { login: '12345678000190', senha: 'abc' })).ok, false);
});
