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

test('perfil envia a imagem antes da dica da dashboard', async t => {
  const modelo = require('../src/models/MensagemGlobal');
  const original = modelo.aggregate;
  modelo.aggregate = async () => [];
  t.after(() => { modelo.aggregate = original; });
  const perfil = require('../src/commands/geral/perfil');
  const respostas = [];
  await perfil.execute({
    author: { id: '42', username: 'Lia', displayAvatarURL: () => null, createdTimestamp: Date.now() },
    plataforma: 'fluxer',
    reply: async dados => respostas.push(dados),
    channel: { send: async texto => respostas.push(texto) }
  }, []);
  assert.equal(respostas.length, 2);
  assert.equal(respostas[0].files[0].name, 'perfil-42.png');
  assert.equal(respostas[0].content, undefined);
  assert.match(respostas[1], /^-# \*\*Dica:\*\* .*globalbot\.site\/dashboard/);
});
