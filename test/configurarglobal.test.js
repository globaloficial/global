const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness/falsos');

H.instalarApi(H.criarApi());

const Guild = require('../src/models/Guild');
const Painel = require('../src/models/Painel');
const comando = require('../src/commands/conexao/config');
const { tratarReacaoPainel } = require('../src/services/paineis');

function canalFalso() {
  const enviadas = [];
  const canal = {
    id: 'c1',
    name: 'chat-global',
    guild: { members: { get: () => ({ permissions: { has: () => true } }) } },
    enviadas,
    send: async (conteudo) => {
      const mensagem = {
        id: `p${enviadas.length + 1}`,
        conteudo,
        reacoes: [],
        apagada: false,
        channel: canal,
        react: async (emoji) => { mensagem.reacoes.push(emoji); },
        delete: async () => { mensagem.apagada = true; }
      };
      enviadas.push(mensagem);
      return mensagem;
    }
  };
  return canal;
}

function mensagemDe(autorId, canal) {
  const respostas = [];
  return {
    respostas,
    plataforma: 'fluxer',
    guildId: 'g1',
    guild: { id: 'g1', name: 'Servidor Um' },
    channel: canal,
    author: { id: autorId },
    podeGerenciarCanais: async () => autorId === 'admin',
    reply: async (conteudo) => { respostas.push(conteudo); return { id: 'r1' }; }
  };
}

test('sem Gerenciar canais não abre o painel em imagem', async () => {
  const canal = canalFalso();
  const intruso = mensagemDe('999', canal);
  await comando.execute(intruso);
  assert.match(intruso.respostas[0], /Gerenciar Canais/);
  assert.equal(canal.enviadas.length, 0);
  assert.equal(intruso.respostas.length, 1);
});

test('painel em imagem abre com reações personalizadas e muda a config ao reagir', async () => {
  await Guild.updateOne({ guildId: 'g1' }, { $set: { guildId: 'g1', canalId: 'c1', plataforma: 'fluxer', modoEnvio: 'webhook' } }, { upsert: true });

  const canal = canalFalso();
  await comando.execute(mensagemDe('admin', canal));

  assert.equal(canal.enviadas.length, 1);
  const painel = canal.enviadas[0];
  assert.equal(painel.conteudo.files[0].data.subarray(0, 4).toString('hex'), '89504e47');
  assert.deepEqual(painel.reacoes, ['chat1fill:1569877160041132032', 'imagecirclefill1:1583193120206487552', 'information2fill:1562606683371339784', 'infocardfill1:1583194225292349440']);

  const reagir = (mensagem, id, userId = 'admin') => tratarReacaoPainel({ userId, emoji: { id }, message: mensagem, messageId: mensagem.id, channel: canal });

  assert.equal(await reagir(painel, '1569877160041132032', '999'), false);
  assert.equal((await Guild.findOne({ guildId: 'g1' })).modoEnvio, 'webhook');

  assert.equal(await reagir(painel, '1569877160041132032'), true);
  assert.equal((await Guild.findOne({ guildId: 'g1' })).modoEnvio, 'embed');
  assert.equal(painel.apagada, true);
  assert.equal(canal.enviadas.length, 2);
  assert.equal(canal.enviadas[1].reacoes.length, 4);
  assert.ok(await Painel.findOne({ messageId: 'p2' }));

  assert.equal(await reagir(canal.enviadas[1], '1583193120206487552'), true);
  assert.equal((await Guild.findOne({ guildId: 'g1' })).mostrarIcone, true);
  assert.equal(await reagir(canal.enviadas[2], '1583194225292349440'), false);
  assert.equal(Boolean((await Guild.findOne({ guildId: 'g1' })).ocultarInfoRecebida), false);
  assert.equal(await reagir(canal.enviadas[2], '1562606683371339784'), true);
  assert.equal((await Guild.findOne({ guildId: 'g1' })).ocultarServidor, true);
});

test('uma reação recusada mantém o painel e tenta as demais sem publicar embeds', async () => {
  const canal = canalFalso();
  const enviar = canal.send;
  canal.send = async (conteudo) => {
    const mensagem = await enviar(conteudo);
    const reagir = mensagem.react;
    mensagem.react = async (emoji) => {
      if (emoji.startsWith('imagecircle')) throw Object.assign(new Error('Sem acesso'), { status: 403 });
      return reagir(emoji);
    };
    return mensagem;
  };
  await comando.execute(mensagemDe('admin', canal));
  assert.equal(canal.enviadas.length, 1);
  assert.equal(canal.enviadas[0].apagada, false);
  assert.equal(canal.enviadas[0].reacoes.length, 3);
  assert.ok(canal.enviadas[0].conteudo.files);
});

test('cliques simultâneos editam o mesmo painel sem reenviar as reações', async () => {
  const api = H.criarApi();
  H.instalarApi(api);
  const canal = canalFalso();
  await comando.execute(mensagemDe('admin', canal));
  const message = canal.enviadas[0];
  const removidas = [];
  const imagens = [];
  message.removeReaction = async (emoji) => removidas.push(emoji);
  api.cliente.rest.patch = async (rota, { files }) => {
    assert.equal(rota, '/channels/c1/messages/p1');
    imagens.push(files[0].data);
  };
  await Promise.all(['1569877160041132032', '1562606683371339784'].map(id =>
    tratarReacaoPainel({ userId: 'admin', emoji: { id }, message, messageId: message.id, channel: canal })
  ));
  assert.equal(canal.enviadas.length, 1);
  assert.equal(message.apagada, false);
  assert.equal(message.reacoes.length, 4);
  assert.equal(removidas.length, 2);
  assert.equal(imagens.length, 2);
  assert.notDeepEqual(imagens[0], imagens[1]);
});

test('os dois desenvolvedores abrem config sem Gerenciar canais', async () => {
  const { DONO_ID, MUBI_ID } = require('../src/config');
  await Guild.updateOne({ guildId: 'g1' }, { $set: { guildId: 'g1', canalId: 'c1', plataforma: 'fluxer', modoEnvio: 'webhook' } }, { upsert: true });
  for (const id of [DONO_ID, MUBI_ID]) {
    const canal = canalFalso();
    await comando.execute(mensagemDe(id, canal));
    assert.equal(canal.enviadas.length, 1);
  }
});
