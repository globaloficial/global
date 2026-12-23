const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness/falsos');
H.instalarApi(H.criarApi());
H.instalarApiDiscord(H.criarApiDiscord());
const api = require('../src/plataformas/stoat/api');
const dados = require('../src/plataformas/stoat/dados');
const voz = require('../src/plataformas/stoat/voz');
const { aoEvento, comandoDisponivel } = require('../src/plataformas/stoat/eventos');
const { Publicacao } = require('../src/services/call/publicacao');
const { participantes, novaSala } = require('../src/services/call/sala');
const { Mixer, AMOSTRAS } = require('../src/services/call/audio/mixer');
const { Voz } = require('../src/services/call/voz');
const { idUsuario } = require('../src/services/call/audio/fluxer');
const { canalAtual } = require('../src/services/call/presenca');
const stoat = require('../src/plataformas/stoat/adaptador');
const topicos = require('../src/plataformas/stoat/topicos');
const entrada = require('../src/services/suporte/stoat');

const id = '01HXA00000000000000000000B';
const bot = '01HXB00000000000000000000C';
const eu = '01HXC00000000000000000000D';
const local = { plataforma: 'stoat', chave: 'stoat:s', guildId: 's', canalId: 'voz', painelId: 'chat', nome: 'Praça' };
const dono = { id, nome: 'Nina', plataforma: 'stoat', guildId: 's' };

test.beforeEach(() => {
  dados.definirEu({ _id: eu, username: 'Global', bot: {} });
  dados.aplicarPronto({
    servers: [{ _id: 's', name: 'Praça', owner: id }],
    users: [{ _id: id, username: 'Nina' }, { _id: bot, username: 'Player', bot: {} }],
    channels: ['voz', 'chat', 'outro'].map(_id => ({ _id, server: 's', channel_type: 'TextChannel', voice: _id === 'chat' ? null : {} }))
  });
  voz.evento({ type: 'Ready', voice_states: [{ id: 'voz', participants: [id, bot, eu].map(id => ({ id, is_publishing: true })) }] });
});

test('Stoat identifica o canal, exclui o Global e respeita o controle de áudio de bots', async () => {
  for (const cmd of ['g.call iniciar', 'g.call entrar AAAA-BBBB', 'g.painel']) assert.ok(comandoDisponivel(cmd));
  assert.equal(canalAtual(dono), 'voz');
  assert.equal(idUsuario(id, 'stoat'), id);
  assert.equal(idUsuario(id, 'fluxer'), undefined);
  assert.equal(idUsuario('123', 'stoat'), undefined);
  const sala = { ...novaSala(dono), servidores: [local] };
  const p = participantes(sala, new Set(['stoat:s/' + bot]));
  assert.equal(p.humanos.size, 1);
  assert.equal(p.servidores[0].participantes.length, 2);
  assert.equal(p.servidores[0].participantes[1].falando, true);
  assert.deepEqual(p.canais[0].usuarios, [{ id, bot: false }, { id: bot, bot: true }]);
  sala.botsAtivos = false;
  assert.deepEqual(participantes(sala, new Set()).canais[0].usuarios, [{ id, bot: false }]);
  await aoEvento({ type: 'UserVoiceStateUpdate', id, channel_id: 'voz', data: { is_publishing: false } });
  assert.equal(participantes(sala, new Set()).canais[0].usuarios.length, 0);
  await aoEvento({ type: 'VoiceChannelMove', user: id, from: 'voz', to: 'outro', state: { id } });
  assert.equal(canalAtual(dono), 'outro');
  await aoEvento({ type: 'VoiceChannelLeave', user: id, id: 'outro' });
  assert.equal(canalAtual(dono), null);
  await aoEvento({ type: 'VoiceChannelJoin', id: 'voz', state: { id } });
  assert.equal(canalAtual(dono), 'voz');
  voz.evento({ type: 'Offline' });
  assert.equal(voz.presentes(local).size, 0);
});

test('o mixer separa a música do Stoat da voz do Discord e não devolve áudio à origem', () => {
  const mixer = new Mixer(0);
  const canais = [{ chave: local.chave, usuarios: [{ id: bot, bot: true }] },
    { chave: 'discord:b', usuarios: [{ id: '123' }] }, { chave: 'fluxer:c', usuarios: [] }];
  mixer.configurar(canais, 75, 40);
  for (let i = 0; i < 100; i++) {
    mixer.receber(local.chave, bot, new Int16Array(AMOSTRAS).fill(1000));
    mixer.receber('discord:b', '123', new Int16Array(AMOSTRAS).fill(2000));
    const saidas = {};
    mixer.ciclo(1000 + i * 20, (chave, pcm) => { saidas[chave] = pcm[0]; });
    assert.deepEqual(saidas, { 'stoat:s': 1500, 'discord:b': 400, 'fluxer:c': 1900 });
  }
  mixer.configurar([], 0, 0);
  mixer.ciclo(4000, assert.fail);
});

test('a reconexão pede outro token LiveKit sem desconectar as outras salas do bot', async t => {
  t.mock.method(api, 'obterConfiguracao', async () => ({ features: { livekit: { nodes: [{ name: 'br' }] } } }));
  let pedidos = 0;
  t.mock.method(api, 'requisitar', async (metodo, rota, opcoes) => {
    assert.equal(metodo, 'POST');
    assert.equal(rota, '/channels/voz/join_call');
    assert.deepEqual(opcoes.corpo, { node: 'br', force_disconnect: false });
    return { token: String(++pedidos), url: 'wss://voz.example' };
  });
  const conexao = new Voz();
  const tokens = [];
  conexao.filho = {};
  conexao.enviar = (_, tipo, dados) => { if (tipo === 'servidor') tokens.push(dados.token); };
  conexao.sincronizar([local]);
  await new Promise(resolve => setImmediate(resolve));
  conexao.canais.get(local.chave).falhou = true;
  assert.equal(conexao.sincronizar([local]), false);
  conexao.canais.get(local.chave).espera = Date.now() - 1;
  conexao.sincronizar([local]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(tokens, ['1', '2']);
});

test('painel Stoat mantém os IDs ao editar e recria os controles sob a imagem apagada', async t => {
  const enviadas = [], reacoes = [], editadas = [];
  t.mock.method(api, 'enviarArquivo', async data => {
    assert.equal(data.toString('ascii', 1, 4), 'PNG');
    return 'arquivo';
  });
  t.mock.method(api, 'enviarMensagem', async (canal, corpo) => {
    assert.equal(canal, 'chat');
    enviadas.push(corpo);
    return { _id: String(enviadas.length) };
  });
  t.mock.method(api, 'editarMensagem', async (_, id, corpo) => editadas.push({ id, corpo }));
  t.mock.method(api, 'reagirMensagem', async (_, id, emoji) => reacoes.push([id, emoji]));
  t.mock.method(api, 'obterMensagemApi', async () => { throw Object.assign(new Error(), { status: 404 }); });
  t.mock.method(api, 'apagarMensagem', async () => {});
  t.mock.method(api, 'removerReacao', async () => {});
  const painel = new Publicacao();
  const origem = { ...local };
  const call = { ...novaSala(dono), servidores: [{ ...local, participantes: [dono] }], status: 'Conectada', duracao: '00:00:30' };
  await painel.atualizar(call, origem);
  assert.equal(enviadas[0].embeds[0].media, 'arquivo');
  assert.match(enviadas[0].content, new RegExp(call.codigo));
  assert.deepEqual(reacoes, [
    ['2', '01MAF98NM6C66P3V5V7NAGEJGZ'],
    ['2', '01MAF9AX9NQ3GNJDAKZEZJG8F4'],
    ['2', '01MAF9CPDZJBBF6B2AN36PC686'],
    ['2', '01M82GBT86BHY5416M1ZA9YS9Q']
  ]);
  painel.tentativa = 0;
  await painel.atualizar({ ...call, volume: 40 }, origem);
  assert.equal(editadas[0].id, '1');
  assert.equal(enviadas.length, 2);
  painel.apagada(origem, '1');
  painel.tentativa = 0;
  await painel.atualizar(call, origem);
  assert.deepEqual([origem.imagemId, origem.mensagemId], ['3', '4']);
});

test('controles do Stoat usam IDs nas reações e dois-pontos no texto', () => {
  const { icone, reacaoDe, controles } = require('../src/services/call/painel');
  assert.equal(reacaoDe('retomar', 'stoat'), '01MAF9ABM4GCHF3STZTMA6WBBJ');
  assert.equal(reacaoDe('anterior', 'stoat'), '01MAF9DQX48GJRD2JVVGGBNGF8');
  assert.equal(reacaoDe('proxima', 'stoat'), reacaoDe('gerenciar', 'stoat'));
  assert.equal(icone('volume', 'stoat'), ':01MAF99K2Q06FWFGHYJER4BFXD:');
  assert.equal(icone('musica', 'stoat'), ':01MAF9B827TR0ZJRYTATA2VEM9:');
  for (const acao of Object.keys(controles)) {
    const emoji = reacaoDe(acao, 'stoat');
    assert.ok(dados.ehUlid(emoji));
    assert.equal(icone(acao, 'stoat'), ':' + emoji + ':');
  }
});

test('ao recuperar um painel pausado, substitui apenas os controles antigos do Global', async t => {
  const removidas = [], adicionadas = [];
  t.mock.method(api, 'obterMensagemApi', async (_, id) => ({
    _id: id, reactions: { '⏹️': [eu], '▶': [eu], '➡️': [eu], '❓': [eu], '⏸': [bot], '❤️': [eu] }
  }));
  t.mock.method(api, 'enviarArquivo', async () => 'arquivo');
  t.mock.method(api, 'editarMensagem', async () => {});
  t.mock.method(api, 'removerReacao', async (_, id, emoji) => removidas.push(emoji));
  t.mock.method(api, 'reagirMensagem', async (_, id, emoji) => adicionadas.push(emoji));
  const origem = { ...local, imagemId: '1', mensagemId: '2' };
  const call = { ...novaSala(dono), servidores: [{ ...local, participantes: [dono] }], status: 'Pausada', duracao: '00:01:00' };
  await new Publicacao().atualizar(call, origem);
  assert.deepEqual(new Set(removidas), new Set(['⏹️', '▶', '➡️', '❓']));
  assert.ok(adicionadas.includes('01MAF9ABM4GCHF3STZTMA6WBBJ'));
  assert.equal(adicionadas.length, 4);
});

test('webhook nativo cria, edita e apaga a cópia pelo token correto', async t => {
  const rotas = [];
  t.mock.method(api, 'requisitar', async (metodo, caminho) => {
    rotas.push(metodo + ' ' + caminho);
    return { _id: 'copia' };
  });
  const destino = { ...local, modoEnvio: 'webhook', webhookId: 'wh', webhookToken: 'tok', webhookCanalId: 'voz' };
  const preparo = { info: { nickname: 'Nina', username: 'nina', ocultarServidor: true }, conteudo: 'oi', anexos: async () => ({ arquivos: [], links: [] }) };
  const copia = await stoat.entregar(destino, { preparo });
  assert.equal(copia.webhookId, 'wh');
  const cred = new Map([['s', destino]]);
  await stoat.editarCopia(copia, { corpoTexto: 'texto' }, cred);
  await stoat.apagarCopia(copia, cred);
  assert.deepEqual(rotas, ['POST /webhooks/wh/tok', 'PATCH /webhooks/wh/tok/copia', 'DELETE /webhooks/wh/tok/copia']);
});

test('o Stoat recebe figurinhas e emojis em lotes de cinco e apaga todas as partes', async t => {
  const envios = [], apagadas = [];
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const data = await createCanvas(160, 96).encode('webp');
  t.mock.method(api, 'enviarArquivo', async (bytes, nome) => {
    if (nome === 'emoji.png') {
      const imagem = await loadImage(bytes);
      assert.deepEqual([imagem.width, imagem.height], [48, 48]);
      assert.equal(bytes.toString('ascii', 1, 4), 'PNG');
    }
    return nome;
  });
  t.mock.method(api, 'enviarMensagem', async (_, corpo) => ({ _id: String(envios.push(corpo)) }));
  t.mock.method(api, 'apagarMensagem', async (_, id) => apagadas.push(id));
  const preparo = {
    rotulo: 'Discord', conteudo: 'oi', info: { nickname: 'Nina', username: 'nina', ocultarServidor: true },
    anexos: async () => ({
      arquivos: Array.from({ length: 10 }, (_, i) => ({ name: i + '.png' })), links: [],
      emojis: { antes: [{ name: 'emoji.webp', data }], depois: [] }
    })
  };
  const copia = await stoat.entregar({ ...local, modoEnvio: 'embed' }, { preparo });
  assert.equal(envios[0].attachments, undefined);
  assert.ok(envios[0].embeds[0].description.startsWith('oi'));
  assert.deepEqual(envios.slice(1).map(c => c.attachments.length), [5, 5, 1]);
  assert.equal(envios[1].attachments[0], 'emoji.png');
  await stoat.apagarCopia(copia);
  assert.deepEqual(apagadas.sort(), ['1', '2', '3', '4']);
});

test('um emoji inválido chega como texto sem anexo quebrado', async t => {
  let mensagem;
  t.mock.method(api, 'enviarMensagem', async (_, corpo) => {
    mensagem = corpo;
    return { _id: 'msg' };
  });
  const preparo = {
    rotulo: 'Fluxer', conteudo: '', info: { nickname: 'Nina', username: 'nina', ocultarServidor: true },
    anexos: async () => ({
      arquivos: [], links: [],
      emojis: { antes: [{ name: 'oi.png', data: Buffer.from('inválido') }], depois: [], falhas: ['tchau'] }
    })
  };
  await stoat.entregar({ ...local, modoEnvio: 'embed' }, { preparo });
  assert.equal(mensagem.attachments, undefined);
  assert.match(mensagem.embeds[0].description, /:oi:.*:tchau:/s);
});

test('o código só é entregue em DM, expira e não pode ser repetido', async t => {
  const envios = [];
  t.mock.method(api, 'enviarMensagem', async (_, corpo) => envios.push(corpo.content));
  const raw = { author: id, channel: 'dm', content: 'g.vincular' };
  await entrada.responder(raw, { channel_type: 'Group' });
  await entrada.responder({ ...raw, masquerade: {} }, { channel_type: 'DirectMessage' });
  assert.equal(envios.length, 0);
  await entrada.responder(raw, { channel_type: 'DirectMessage' });
  assert.match(envios[0], /<https:\/\/globalbot\.site\/dashboard>/);
  const codigo = envios[0].match(/^# ([A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4})\n/)[1];
  assert.equal(entrada.consumir(codigo).id, id);
  assert.equal(entrada.consumir(codigo), null);
  const outro = entrada.emitir(dono);
  const agora = Date.now();
  t.mock.method(Date, 'now', () => agora + 180001);
  assert.equal(entrada.consumir(outro), null);
});

test('um tópico só é espelhado em canal público e a cópia é conferida antes de apagar', async t => {
  const Topico = require('../src/models/Topico');
  const pai = { _id: 'origem', server: 's', channel_type: 'TextChannel' };
  assert.equal(topicos.publico({ ...pai, default_permissions: { d: 1 } }), false);
  assert.equal(topicos.publico({ ...pai, nsfw: true }), false);
  dados.guardarCanal(pai);
  const acoes = [];
  let espelho;
  Topico.create = async copia => { espelho = copia; };
  t.mock.method(api, 'requisitar', async (metodo, rota, opcoes) => {
    acoes.push([metodo, rota]);
    if (metodo === 'POST') return { _id: 'espelho', ...opcoes.corpo, server: 's' };
  });
  await topicos.criar({ ...local, canalId: 'origem' }, 'Título | [Discord] Nina', 'discord:t', null);
  assert.equal(espelho.canalPaiId, 'origem');
  const canal = dados.canalEmCache('espelho');
  t.mock.method(api, 'obterCanalApi', async () => canal);
  H.dados.get('Topico').push({ grupoId: 'discord:t', canalId: 't', arquivado: true });
  const alvo = await topicos.abrir(espelho);
  await alvo.edit({ name: 'Novo nome', archived: true });
  await alvo.delete();
  assert.deepEqual(acoes.map(a => a[0]), ['POST', 'PATCH', 'PUT', 'DELETE']);
  canal.description = 'Canal reaproveitado';
  assert.equal(await topicos.abrir(espelho), null);
});

test('a permissão de ouvir é obrigatória e respeita a restrição do canal de voz', async t => {
  const servidor = dados.servidorEmCache('s');
  servidor.default_permissions = 2 ** 42 - 1;
  t.mock.method(dados, 'obterMembro', async () => ({ roles: [] }));
  assert.ok(await voz.validar(local, id));
  dados.atualizarCanal('voz', { default_permissions: { d: 2 ** 36, a: 0 } });
  assert.equal(await voz.validar(local, id), false);
});

test('a presença do Stoat usa o status do bot e alterna o texto', async t => {
  const chamadas = [];
  t.mock.method(api, 'requisitar', async (metodo, rota, opcoes) => {
    chamadas.push([metodo, rota, opcoes.corpo.status]);
    if (chamadas.length === 3) throw new Error('Falha temporária');
    return { _id: eu, status: opcoes.corpo.status };
  });
  require('../src/models/Guild').aggregate = async () => [{ _id: 'stoat', total: 2 }];
  const status = require('../src/plataformas/stoat/status');
  await status.atualizar();
  await status.atualizar();
  assert.deepEqual(chamadas[0], ['PATCH', '/users/' + eu, { text: 'Globalmente conversando', presence: 'Online' }]);
  assert.equal(chamadas[1][2].text, 'Em 2 comunidades no Stoat');
  await status.atualizar();
  await Promise.all([status.atualizar(), status.atualizar()]);
  assert.equal(chamadas.length, 4);
  assert.equal(dados.usuarioEmCache(eu).status.text, '@global | g.ajuda');
});

test('o Stoat agenda uma única rotação e respeita a espera da API', async t => {
  const status = require('../src/plataformas/stoat/status');
  require('../src/models/Guild').aggregate = async () => [];
  const timers = [];
  let agora = Date.now();
  t.mock.method(Date, 'now', () => agora);
  t.mock.method(global, 'setInterval', (fn, intervalo) => {
    timers.push({ fn, intervalo });
    return { unref() {} };
  });
  const requisicao = t.mock.method(api, 'requisitar', async (_, rota, { corpo }) => {
    if (requisicao.mock.callCount() === 0) throw new api.ErroStoat(429, null, 60000);
    return { _id: eu, status: corpo.status };
  });
  try {
    status.iniciar();
    status.iniciar();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(timers.length, 1);
    assert.equal(timers[0].intervalo, 30000);
    agora += 30000;
    await timers[0].fn();
    assert.equal(requisicao.mock.callCount(), 1);
    agora += 30000;
    await timers[0].fn();
    assert.equal(requisicao.mock.callCount(), 2);
  } finally {
    status.parar();
  }
});

test('emoji do Stoat usa a CDN da instância e o GIF conserva a extensão', async t => {
  const { prepararAnexos } = require('../src/services/chat/anexos');
  const { conteudoParaDestino } = require('../src/util/emojisMensagem');
  t.mock.method(api, 'urlDosArquivos', () => 'https://cdn.example');
  t.mock.method(global, 'fetch', async url => {
    assert.equal(url, 'https://cdn.example/emojis/' + id);
    return new Response('GIF89a');
  });
  const msg = { plataforma: 'stoat', content: ':' + id + ': oi' };
  assert.equal(conteudoParaDestino(msg, 'stoat', 'fluxer'), 'oi');
  const anexos = await prepararAnexos(msg);
  assert.equal(anexos.emojis.antes[0].name, id + '.gif');
});

test('o perfil público do Stoat mostra a tag de amizade com os zeros iniciais e as estatísticas dessa conta', async t => {
  const { consultar } = require('../src/services/perfilPublico');
  const req = { socket: { remoteAddress: '127.0.0.1' } };
  const usuario = { _id: id, username: 'ninacosta', display_name: 'Nina', discriminator: '0042' };
  t.mock.method(dados, 'obterUsuario', async () => usuario);
  const totais = require('../src/models/TotalMensagens');
  const busca = t.mock.method(totais, 'findOne', () => ({ lean: async () => ({ mensagens: 12486 }) }));
  assert.deepEqual(await consultar(req, id), {
    nome: 'Nina', tag: 'ninacosta#0042', avatar: dados.urlAvatar(usuario, null),
    desde: dados.tempoDoUlid(id), mensagens: 12486
  });
  assert.deepEqual(busca.mock.calls[0].arguments[0], { tipo: 'usuario', id, plataforma: 'stoat' });
  busca.mock.mockImplementation(() => ({ lean: async () => null }));
  assert.equal((await consultar(req, id)).mensagens, 0);
  busca.mock.mockImplementation(() => ({ lean: async () => { throw new Error('Sem conexão'); } }));
  const parcial = await consultar(req, id);
  assert.equal(parcial.tag, 'ninacosta#0042');
  assert.equal(parcial.mensagens, null);
  usuario.bot = {};
  assert.equal(await consultar(req, id), null);
  delete usuario.bot;
  usuario.discriminator = '';
  assert.equal(await consultar(req, id), null);
});
