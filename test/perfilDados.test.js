const test = require('node:test');
const assert = require('node:assert/strict');
const { dados } = require('./harness/falsos');
const { totalMensagens } = require('../src/services/perfilDados');

test('perfil mantém o acumulado por plataforma mesmo sem vínculos recentes', async () => {
  dados.get('TotalMensagens').push(
    { tipo: 'servidor', id: '1', plataforma: 'fluxer', mensagens: 980 },
    { tipo: 'usuario', id: '1', plataforma: 'fluxer', mensagens: 150 },
    { tipo: 'usuario', id: '1', plataforma: 'discord', mensagens: 25 }
  );
  assert.equal(await totalMensagens('1'), 150);
  assert.equal(await totalMensagens('1', 'discord'), 25);
  assert.equal(await totalMensagens('1', 'stoat'), 0);
  assert.equal(await totalMensagens('2'), 0);
});
