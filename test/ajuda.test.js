const { test } = require('node:test');
const assert = require('node:assert/strict');
const ajuda = require('../src/commands/geral/ajuda');

test('ajuda envia o painel e o link para a lista completa', async () => {
  const respostas = [];
  await ajuda.execute({ plataforma: 'fluxer', reply: r => respostas.push(r), channel: { send: r => respostas.push(r) } });
  assert.equal(respostas.length, 2);
  const { content, files } = respostas[0];
  assert.equal(content, undefined);
  assert.equal(respostas[1], '-# **Dica:** Salas de voz em `g.call ajuda`. Veja os comandos no [site do Global](<https://globalbot.site/comandos>).');
  assert.equal(files[0].name, 'ajuda.png');
  assert.equal(files[0].data.readUInt32BE(16), 1600);
  assert.equal(files[0].data.readUInt32BE(20), 900);
});

for (const plataforma of ['fluxer', 'stoat', 'discord']) {
  test(`ajuda em texto usa os comandos de ${plataforma} quando o anexo falha`, async () => {
    let texto;
    await ajuda.execute({
      plataforma,
      channel: { send: async () => {} },
      async reply(resposta) {
        if (resposta.files) throw new Error('Sem permissão para anexos');
        texto = resposta;
      }
    });
    const nomes = Array.from(texto.split('-#')[0].matchAll(/`([^`]+)`/g), m => m[1]);
    assert.deepEqual(nomes, plataforma === 'discord'
      ? ['/perfil', 'g.verreacao', 'g.enquete', 'g.report', '/conectar', '/config', '/automod', '/ponte']
      : ['g.perfil', 'g.verreacao', 'g.enquete', 'g.report', 'g.conectar', 'g.config', 'g.automod', 'g.pontes']);
  });
}
