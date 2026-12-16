const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness/falsos');

H.instalarApi(H.criarApi());

const Guild = require('../src/models/Guild');
const comando = require('../src/commands/dono/configurarglobal');
const { DONO_ID } = require('../src/config');

function mensagem(autorId) {
  const respostas = [];
  return {
    respostas,
    plataforma: 'fluxer',
    guildId: 'g1',
    guild: { id: 'g1', name: 'Servidor Um' },
    channel: { id: 'c1', name: 'chat-global' },
    author: { id: autorId },
    reply: async (conteudo) => { respostas.push(conteudo); return { id: 'r1' }; }
  };
}

test('só o desenvolvedor recebe o painel em imagem', async () => {
  await Guild.updateOne({ guildId: 'g1' }, { $set: { guildId: 'g1', canalId: 'c1', plataforma: 'fluxer' } }, { upsert: true });

  const intruso = mensagem('999');
  await comando.execute(intruso);
  assert.equal(intruso.respostas.length, 1);
  assert.equal(Boolean(intruso.respostas[0] && intruso.respostas[0].files), false);

  const dono = mensagem(DONO_ID);
  await comando.execute(dono);
  assert.equal(dono.respostas.length, 1);
  const [arquivo] = dono.respostas[0].files;
  assert.equal(arquivo.name, 'configuracoes.png');
  assert.equal(arquivo.data.subarray(0, 4).toString('hex'), '89504e47');
});
