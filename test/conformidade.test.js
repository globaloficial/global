const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const H = require('./harness/falsos');

H.instalarApi(H.criarApi());

const { limparLogsAntigos } = require('../src/services/limpeza');
const { canalAdulto, servidorAdulto, origemAdulta } = require('../src/services/filtros/adulto');
const { checarMidia } = require('../src/services/filtros/nsfw');
const { configDaGuild } = require('../src/services/filtros/moderacao');

test('apaga só os logs com mais dias que o prazo e ignora outros arquivos', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'logs-'));
  const dia = 24 * 60 * 60 * 1000;
  const criar = (nome, idadeDias) => {
    const caminho = path.join(pasta, nome);
    fs.writeFileSync(caminho, 'x');
    const quando = new Date(Date.now() - idadeDias * dia);
    fs.utimesSync(caminho, quando, quando);
  };
  criar('2026-01-01.log', 45);
  criar('2026-10-20.log', 31);
  criar('2026-11-05.log', 5);
  criar('notas.txt', 90);

  assert.equal(limparLogsAntigos(pasta, 30), 2);
  assert.deepEqual(fs.readdirSync(pasta).sort(), ['2026-11-05.log', 'notas.txt']);
});

test('reconhece canal 18+, override 18+ e servidor 18+', () => {
  assert.equal(canalAdulto({ nsfw: true }), true);
  assert.equal(canalAdulto({ nsfw: false, nsfwOverride: true }), true);
  assert.equal(canalAdulto({ nsfw: false, nsfwOverride: null }), false);
  assert.equal(servidorAdulto({ nsfw: true }), true);
  assert.equal(origemAdulta({ channel: { nsfw: false }, guild: { nsfw: true } }), true);
  assert.equal(origemAdulta({ channel: { nsfw: false }, guild: null }), false);
});

test('servidor sem configuração já nasce com o filtro de palavras desligado', async () => {
  const cfg = await configDaGuild('servidor-novo');
  assert.equal(cfg.filtrarPalavroes, false);
  assert.equal(cfg.filtrarLinks, false);
});

test('a verificação NSFW olha todos os anexos e figurinhas, não só o primeiro', async () => {
  const consultadas = [];
  global.fetch = async (url, opcoes) => {
    const alvo = JSON.parse(opcoes.body).url;
    consultadas.push(alvo);
    return { ok: true, json: async () => ({ nsfw: alvo.includes('ruim'), tipo: 'imagem', score: 0.1, ms: 1 }) };
  };

  const message = {
    attachments: [
      { url: 'https://cdn.exemplo/boa.png' },
      { url: 'https://cdn.exemplo/audio.mp3' },
      { url: 'https://cdn.exemplo/ruim.png' }
    ],
    stickers: [{ url: 'https://cdn.exemplo/figurinha.webp' }, { url: 'https://cdn.exemplo/anim.json' }],
    author: { id: 'u1', username: 'u1' },
    guildId: 'g1'
  };

  const motivo = await checarMidia(message);
  assert.match(motivo, /NSFW/);
  assert.deepEqual(consultadas, ['https://cdn.exemplo/boa.png', 'https://cdn.exemplo/ruim.png']);

  consultadas.length = 0;
  message.attachments = [{ url: 'https://cdn.exemplo/boa.png' }];
  assert.equal(await checarMidia(message), null);
  assert.deepEqual(consultadas, ['https://cdn.exemplo/boa.png', 'https://cdn.exemplo/figurinha.webp']);
});

test('timeout em vídeo permite segunda tentativa e não pula a imagem seguinte', async t => {
  const limites = [];
  t.mock.method(AbortSignal, 'timeout', ms => { limites.push(ms); return new AbortController().signal; });
  t.mock.method(global, 'fetch', async (_, { body }) => {
    if (JSON.parse(body).url.endsWith('video')) throw new Error('The operation timed out.');
    return { ok: true, json: async () => ({ nsfw: true, tipo: 'imagem' }) };
  });
  const mensagem = H.mensagemDe({ guildIdx: 1, anexos: [
    { url: 'https://cdn.exemplo/video', content_type: 'video/mp4' },
    { url: 'https://cdn.exemplo/foto.jpg' }
  ] });
  assert.match(await checarMidia(mensagem), /NSFW/);
  assert.deepEqual(limites, [120000, 120000, 30000]);
});

test('falhas temporárias são repetidas uma vez e a segunda detecção vale', async t => {
  const consulta = t.mock.method(global, 'fetch', async () => ({ ok: true, json: async () => ({ nsfw: true }) }));
  consulta.mock.mockImplementationOnce(async () => ({ ok: false, status: 503, json: async () => ({}) }));
  const mensagem = H.mensagemDe({ guildIdx: 1, anexos: [{ url: 'https://cdn.exemplo/foto.png' }] });
  assert.match(await checarMidia(mensagem), /NSFW/);
  assert.equal(consulta.mock.callCount(), 2);
});

test('aviso do Stoat sem delete usa o ID da mensagem e tolera aviso já removido', async t => {
  const { registrarPlataforma } = require('../src/plataformas');
  const { bloquearPorFiltro } = require('../src/services/filtros/moderacao');
  const apagadas = [];
  registrarPlataforma({ nome: 'stoat', async apagarCopia(c) { apagadas.push(c.msgId); return 'ausente'; } });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const msg = H.mensagemDe({ guildIdx: 1 });
  msg.plataforma = 'stoat';
  msg.channel.send = async () => ({ _id: 'aviso' });
  await bloquearPorFiltro(msg, 'teste');
  t.mock.timers.tick(6000);
  assert.deepEqual(apagadas, ['aviso']);
});

test('chat global e pontes retransmitem sem apagar a origem se o verificador falhar nas três plataformas', async t => {
  const { registrarPlataforma } = require('../src/plataformas');
  const { retransmitirMensagemGlobal } = require('../src/services/chat/retransmissao');
  const redes = ['discord', 'fluxer', 'stoat'];
  const entregas = [];
  const consulta = t.mock.method(global, 'fetch', async () => ({ ok: false, status: 503, json: async () => ({}) }));
  H.popularDestinos(3);
  const participantes = H.dados.get('Guild');
  redes.forEach((nome, i) => {
    participantes[i].plataforma = nome;
    registrarPlataforma({
      nome,
      enfileirar: (_, tarefa) => tarefa(),
      criarPreparo: () => ({}),
      async entregar(destino, { message }) {
        entregas.push([message.id, nome]);
        return { ...destino, msgId: message.id + '-' + nome };
      }
    });
  });
  const ponte = { codigo: 'TESTE', participantes };
  for (const [i, plataforma] of redes.entries()) {
    for (const rota of [null, ponte]) {
      const msg = H.mensagemDe({ guildIdx: i + 1, anexos: [{ url: 'https://cdn.exemplo/filme.mp4' }] });
      msg.plataforma = plataforma;
      msg.delete = async () => assert.fail('apagou o original');
      await retransmitirMensagemGlobal(msg, rota);
      assert.deepEqual(entregas.splice(0).map(([id, rede]) => {
        assert.equal(id, msg.id);
        return rede;
      }).sort(), redes.filter(r => r !== plataforma).sort());
    }
  }
  await t.waitFor(() => assert.equal(consulta.mock.callCount(), 6), { timeout: 3000 });
  assert.equal(consulta.mock.callCount(), 6);
});

test('NSFW remove apenas o grupo global e não consulta mídias das pontes', { timeout: 5000 }, async t => {
  const { registrarPlataforma } = require('../src/plataformas');
  const { retransmitirMensagemGlobal } = require('../src/services/chat/retransmissao');
  const redes = ['discord', 'fluxer', 'stoat'];
  H.popularDestinos(3);
  const participantes = H.dados.get('Guild');
  const removidas = [];
  let resultado;
  const consulta = t.mock.method(global, 'fetch', () => resultado.promise);
  redes.forEach((nome, i) => {
    participantes[i].plataforma = nome;
    registrarPlataforma({
      nome,
      enfileirar: (_, tarefa) => tarefa(),
      criarPreparo: () => ({}),
      async entregar(destino, { message }) {
        return { ...destino, msgId: message.id + '-' + nome };
      },
      async apagarCopia(copia) { removidas.push(copia.msgId); return 'apagada'; }
    });
  });
  const registros = () => H.dados.get('MensagemGlobal');
  registros().push({ grupoId: 'outro', msgId: 'outra-copia' });
  for (const [i, plataforma] of redes.entries()) {
    for (const ponte of [null, { codigo: 'TESTE', participantes }]) {
      resultado = Promise.withResolvers();
      const msg = H.mensagemDe({ guildIdx: i + 1, anexos: [{ url: 'https://cdn.exemplo/filme.mp4' }] });
      msg.plataforma = plataforma;
      msg.delete = async () => { removidas.push(msg.id); };
      const antes = consulta.mock.callCount();
      await retransmitirMensagemGlobal(msg, ponte);
      assert.equal(registros().filter(m => m.grupoId === msg.id).length, 3);
      assert.deepEqual(removidas, []);
      if (ponte) {
        assert.equal(consulta.mock.callCount(), antes);
        registros().splice(1);
        continue;
      }
      resultado.resolve({ ok: true, json: async () => ({ nsfw: true, tipo: 'video', score: 1, ms: 123 }) });
      await t.waitFor(() => assert.equal(registros().length, 1));
      assert.deepEqual(removidas.splice(0).sort(), [msg.id, ...redes.filter(r => r !== plataforma).map(r => msg.id + '-' + r)].sort());
      assert.equal(registros()[0].grupoId, 'outro');
    }
  }
});

test('NSFW durante a entrega cancela a fila e remove a cópia que estava sendo enviada mesmo sem acesso ao original', { timeout: 5000 }, async t => {
  const { registrarPlataforma } = require('../src/plataformas');
  const { retransmitirMensagemGlobal } = require('../src/services/chat/retransmissao');
  const resultado = Promise.withResolvers();
  const envioIniciado = Promise.withResolvers();
  const bloqueada = Promise.withResolvers();
  const removidas = [];
  t.mock.method(global, 'fetch', () => resultado.promise);
  const msg = H.mensagemDe({ guildIdx: 1, anexos: [{ url: 'https://cdn.exemplo/foto.jpg' }] });
  msg.delete = async () => { bloqueada.resolve(); throw new Error('Sem permissão'); };
  H.popularDestinos(3);
  const enviadas = [];
  registrarPlataforma({
    nome: 'fluxer',
    enfileirar: async (id, tarefa) => {
      if (id === 'c3') await bloqueada.promise;
      return tarefa();
    },
    criarPreparo: () => ({}),
    async entregar(destino) {
      enviadas.push(destino.canalId);
      envioIniciado.resolve();
      await bloqueada.promise;
      return { ...destino, msgId: 'copia-' + destino.canalId };
    },
    async apagarCopia(copia) { removidas.push(copia.msgId); return 'apagada'; }
  });
  const envio = retransmitirMensagemGlobal(msg);
  await envioIniciado.promise;
  resultado.resolve({ ok: true, json: async () => ({ nsfw: true, tipo: 'imagem', score: 1, ms: 123 }) });
  await envio;
  assert.deepEqual(enviadas, ['c2']);
  assert.deepEqual(removidas, ['copia-c2']);
});
