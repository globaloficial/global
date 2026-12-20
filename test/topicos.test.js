const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness/falsos');
const fluxer = H.criarApi();
const discord = H.criarApiDiscord();
H.instalarApi(fluxer);
H.instalarApiDiscord(discord);
const { DONO_ID } = require('../src/config');
const { client } = require('../src/lib/client');
const { discordClient } = require('../src/lib/discordClient');
const { invalidarDestinos } = require('../src/lib/cacheDestinos');
const { registrarPlataforma } = require('../src/plataformas');
const { recarregarPontes, pontePorCanal, destinosDaPonte } = require('../src/services/pontes');
const { espelharTopico, atualizarTopico } = require('../src/services/chat/espelhamento');
const { rotaDaMensagem } = require('../src/services/chat/topicos');
const { retransmitirMensagemGlobal } = require('../src/services/chat/retransmissao');
const { desconectarCanalRemovido } = require('../src/services/canaisRemovidos');
const conectar = require('../src/commands/conexao/conectar');
const ponte = require('../src/commands/conexao/ponte');

function mensagem(i) {
  const msg = H.mensagemDe({ guildIdx: i, autor: DONO_ID });
  msg.channelId = 't' + i;
  msg.channel = { id: msg.channelId, type: 11, parentId: 'c' + i };
  msg.reply = async () => {};
  if (i === 2) {
    msg.plataforma = 'discord';
    msg.raw = { channel: msg.channel };
    msg.channel = { id: msg.channelId };
  }
  return msg;
}

function topico(i) {
  const membros = new Map([['autor', { nick: 'Lu', user: { username: 'lua' } }]]);
  return {
    id: 't' + i, type: 11, parentId: 'c' + i, guildId: 'g' + i, ownerId: 'autor', name: 'Futebol',
    guild: { members: i === 2 ? { cache: membros } : membros }
  };
}

async function preparar(n) {
  H.popularDestinos(n);
  if (n >= 2) H.dados.get('Guild')[1].plataforma = 'discord';
  invalidarDestinos();
  H.dados.set('Topico', []);
  H.dados.set('Ponte', []);
  await recarregarPontes();
  const criados = [];
  const copias = new Map();
  const envios = [];
  const canal = id => ({
    id, type: 0,
    threads: { async create({ name }) {
      if (id === 'c3') throw new Error('Sem permissão');
      criados.push([id, name]);
      const i = Number(id.slice(1));
      const bot = i === 2 ? discordClient : client;
      const copia = {
        ...topico(i), ownerId: bot.user.id, name, archived: false, locked: false,
        async edit(dados) { Object.assign(this, dados); },
        async delete() { copias.delete(this.id); }
      };
      copias.set(copia.id, copia);
      if (i === 2) discordClient.channels.cache.set(copia.id, copia);
      return copia;
    } }
  });
  client.channels.get = id => copias.get(id) || canal(id);
  discordClient.channels.cache = new Map([['c2', canal('c2')]]);
  for (const nome of ['discord', 'fluxer']) {
    registrarPlataforma({
      nome, nomeServidor: id => id, enfileirar: (id, tarefa) => tarefa(), criarPreparo: () => ({}),
      async entregar(d) {
        envios.push(d.canalId);
        return { ...d, msgId: 'msg' + envios.length };
      }
    });
  }
  return { criados, envios, copias };
}

async function enviar(msg) {
  const rota = await rotaDaMensagem(msg);
  assert.ok(rota);
  await retransmitirMensagemGlobal(msg, rota.ponte, { grupoTopico: rota.grupoTopico });
}

test('conectar dentro do tópico mantém o pai apenas para o webhook', async () => {
  await preparar(0);
  const msg = mensagem(1);
  await conectar.execute(msg);
  const [config] = H.dados.get('Guild');
  assert.equal(config.canalId, 't1');
  assert.equal(config.canalPaiId, 'c1');
  assert.equal((await rotaDaMensagem(msg)).grupoTopico, null);
  assert.equal(await rotaDaMensagem(H.mensagemDe({ guildIdx: 1 })), null);
  await desconectarCanalRemovido('c1');
  assert.equal(config.canalId, null);
});

test('ponte direta liga dois tópicos sem usar os canais principais', async () => {
  const { envios } = await preparar(0);
  await ponte.execute(mensagem(1), ['criar', 'Amigos']);
  const { codigo } = await pontePorCanal('t1');
  await ponte.execute(mensagem(2), ['entrar', codigo]);
  const ativa = await pontePorCanal('t2');
  assert.equal(destinosDaPonte(ativa, 'g1')[0].canalPaiId, 'c2');
  await enviar(mensagem(1));
  await enviar(mensagem(2));
  assert.deepEqual(envios, ['t2', 't1']);
});

test('primeira mensagem aguarda o espelhamento e as respostas voltam ao tópico original', async () => {
  const { criados, envios } = await preparar(3);
  const origem = topico(1);
  await Promise.all([espelharTopico('fluxer', origem), espelharTopico('fluxer', origem), enviar(mensagem(1))]);
  await espelharTopico('fluxer', origem);
  await espelharTopico('discord', { ...topico(2), ownerId: discordClient.user.id });
  assert.deepEqual(criados, [['c2', 'Futebol | [Fluxer] Lu']]);
  await enviar(mensagem(2));
  assert.deepEqual(envios, ['t2', 't1']);
  const copia = H.dados.get('MensagemGlobal').find(m => m.canalId === 't2' && m.msgId === 'msg1');
  assert.equal(copia.canalPaiId, 'c2');
  await desconectarCanalRemovido('t2', 'discord');
  assert.equal(await rotaDaMensagem(mensagem(2)), null);
  await enviar(mensagem(1));
  assert.deepEqual(envios, ['t2', 't1']);
  assert.equal(H.dados.get('Guild')[1].canalId, 'c2');
});

test('tópicos da ponte ficam isolados do global e respeitam a pausa', async () => {
  const { criados, envios } = await preparar(4);
  const participantes = H.dados.get('Guild').splice(0, 2);
  H.dados.set('Ponte', [{ codigo: 'ABCD-EFGH', participantes }]);
  await recarregarPontes();
  await espelharTopico('discord', topico(2));
  assert.deepEqual(criados, [['c1', 'Futebol | [Discord] Lu']]);
  await enviar(mensagem(2));
  await enviar(mensagem(1));
  assert.deepEqual(envios, ['t1', 't2']);
  participantes[0].pausado = true;
  await recarregarPontes();
  assert.equal(await rotaDaMensagem(mensagem(1)), null);
  await enviar(mensagem(2));
  assert.deepEqual(envios, ['t1', 't2']);
});

test('tópicos privados, bloqueados e de usuários banidos não são espelhados', async () => {
  const { criados } = await preparar(2);
  const origem = topico(1);
  await espelharTopico('fluxer', { ...origem, type: 12 });
  await espelharTopico('fluxer', { ...origem, locked: true });
  H.dados.set('Bloqueio', [{ tipo: 'usuario', id: origem.ownerId }]);
  await espelharTopico('fluxer', origem);
  assert.deepEqual(criados, []);
  assert.equal(await rotaDaMensagem(mensagem(1)), null);
});

test('transferir a conexão para o tópico desfaz o espelhamento anterior sem afetar as pontes', async () => {
  await preparar(2);
  await espelharTopico('fluxer', topico(1));
  const outros = { guildId: 'g1', ponteId: 'ABCD-EFGH', canalId: 'outro' };
  H.dados.get('Topico').push(outros);
  const msg = mensagem(1);
  await conectar.execute(msg);
  assert.equal((await rotaDaMensagem(msg)).grupoTopico, 'fluxer:t1');
  await conectar.execute(msg);
  assert.equal((await rotaDaMensagem(msg)).grupoTopico, null);
  assert.deepEqual(H.dados.get('Topico').filter(t => t.guildId === 'g1'), [outros]);
});

test('a dashboard identifica o pai e exclui tópicos privados, arquivados ou bloqueados', async () => {
  const { listarCanais } = require('../src/services/dashboard/plataformas');
  const pai = { id: 'c1', type: 0, name: 'global', nsfw: true };
  const t = topico(1);
  const canais = [pai, t, { ...t, id: 'a', archived: true }, { ...t, id: 'p', type: 12 }, { ...t, id: 'b', locked: true }];
  const cache = new Map(canais.map(c => [c.id, c]));
  for (const lista of [
    await listarCanais('fluxer', { fetchChannels: async () => [pai], channels: cache }),
    await listarCanais('discord', { channels: { cache } })
  ]) {
    assert.deepEqual(lista.map(c => c.id), ['c1', 't1']);
    assert.deepEqual(lista[1], { id: 't1', nome: 'global / Futebol', canalPaiId: 'c1', nsfw: true });
  }
});

test('o webhook do Fluxer envia, edita e apaga no tópico', async () => {
  const { Routes } = require('@fluxerjs/core');
  const transporte = require('../src/services/entrega/transporte');
  Routes.webhookExecute = id => '/webhooks/' + id;
  Routes.webhookMessage = (id, token, msg) => '/webhooks/' + id + '/messages/' + msg;
  const chamadas = [];
  for (const metodo of ['post', 'patch', 'delete']) {
    client.rest[metodo] = async (rota, opcoes) => {
      chamadas.push([metodo, rota, opcoes.auth]);
      return { id: 'm1' };
    };
  }
  const destino = { guildId: 'g1', canalId: 't1', canalPaiId: 'c1' };
  const { webhookId } = await transporte.enviarPorWebhook(destino, { content: 'oi' }, null);
  const cred = fluxer.webhooks.get(webhookId);
  assert.equal(cred.canalId, 'c1');
  const mapa = new Map([['g1', { webhookId, webhookToken: cred.token }]]);
  const copia = { ...destino, webhookId, msgId: 'm1' };
  await transporte.editarMensagemWebhook(copia, mapa, { content: 'oi!' });
  await transporte.apagarCopia(copia, mapa);
  const url = '/webhooks/' + webhookId;
  assert.deepEqual(chamadas, [
    ['post', url + '?wait=true&thread_id=t1', false],
    ['patch', url + '/messages/m1?thread_id=t1', false],
    ['delete', url + '/messages/m1?thread_id=t1', false]
  ]);
});

test('o webhook do Discord envia, edita e apaga no tópico', async () => {
  const adaptador = require('../src/plataformas/discord/adaptador');
  const destino = { guildId: 'g2', canalId: 't2', canalPaiId: 'c2', modoEnvio: 'webhook' };
  const preparo = {
    payloadWebhook: () => ({ content: 'oi', username: 'Lu' }),
    emojisExtras: () => ({ antes: [], depois: [] })
  };
  const enviada = await adaptador.entregar(destino, { preparo });
  const cred = discord.webhooks.get(enviada.webhookId);
  assert.equal(cred.canalId, 'c2');
  const copia = { ...destino, ...enviada };
  const chave = 't2:' + copia.msgId;
  const mapa = new Map([['g2', { webhookId: copia.webhookId, webhookToken: cred.token }]]);
  assert.ok(discord.mensagens.has(chave));
  await adaptador.editarCopia(copia, { corpoWebhook: { content: 'oi!' } }, mapa);
  assert.equal(discord.mensagens.get(chave).opcoes.content, 'oi!');
  await adaptador.apagarCopia(copia, mapa);
  assert.equal(discord.mensagens.size, 0);
});

test('Global usa a plataforma só nas cópias externas e replica alterações do original', async () => {
  const { copias } = await preparar(4);
  const origem = topico(1);
  origem.guild.members.get('autor').nick = 'xMqR';
  origem.name = 'Carambaaa';
  await espelharTopico('fluxer', origem);
  const externa = copias.get('t2');
  const local = copias.get('t4');
  assert.equal(externa.name, 'Carambaaa | [Fluxer] xMqR');
  assert.equal(local.name, 'Carambaaa | xMqR');

  await atualizarTopico('fluxer', { ...origem, name: 'Partida' });
  assert.equal(externa.name, 'Partida | [Fluxer] xMqR');
  assert.equal(local.name, 'Partida | xMqR');
  await atualizarTopico('discord', { ...topico(2), name: 'Outra conversa', archived: true });
  assert.equal(local.name, 'Partida | xMqR');
  assert.equal(local.archived, false);

  await atualizarTopico('fluxer', { id: origem.id, archived: true, locked: true });
  for (const copia of copias.values()) {
    assert.equal(copia.archived, true);
    assert.equal(copia.locked, true);
  }
  assert.equal(await rotaDaMensagem(mensagem(2)), null);
  await atualizarTopico('fluxer', { id: origem.id, archived: false, locked: false });
  assert.equal(externa.archived, false);
  assert.equal(local.locked, false);
  assert.equal((await rotaDaMensagem(mensagem(2))).grupoTopico, 'fluxer:t1');
});

test('o Discord replica a edição e a exclusão na ponte mesmo depois de arquivar o tópico', async t => {
  const { copias } = await preparar(4);
  const participantes = H.dados.get('Guild').splice(0, 2);
  H.dados.set('Ponte', [{ codigo: 'ABCD-EFGH', participantes }]);
  await recarregarPontes();
  const { Events } = require('discord.js');
  Events.Raw = 'raw';
  const listeners = new Map();
  t.mock.method(discordClient, 'on', (evento, fn) => listeners.set(evento, fn));
  require('../src/plataformas/discord/eventos').registrarEventosDiscord();
  const pacote = listeners.get('raw');
  await espelharTopico('discord', topico(2));
  await pacote({ t: 'THREAD_UPDATE', d: {
    id: 't2', guild_id: 'g2', owner_id: 'autor', name: 'Final', thread_metadata: { archived: true, locked: false }
  } });
  assert.equal(copias.get('t1').name, 'Final | [Discord] Lu');
  assert.equal(copias.get('t1').archived, true);
  assert.equal(await rotaDaMensagem(mensagem(1)), null);
  await pacote({ t: 'THREAD_DELETE', d: { id: 't2' } });
  assert.equal(copias.size, 0);
  assert.equal(H.dados.get('Topico').length, 0);
  assert.equal((await pontePorCanal('c1')).participantes.length, 2);
});

test('excluir uma cópia é local e excluir a origem apaga somente as cópias ainda vinculadas', async () => {
  const { copias } = await preparar(4);
  await espelharTopico('fluxer', topico(1));
  const local = copias.get('t4');
  await desconectarCanalRemovido('t2', 'discord');
  assert.equal(H.dados.get('Topico').length, 2);
  assert.equal(copias.get('t4'), local);
  await desconectarCanalRemovido('t1', 'fluxer');
  assert.equal(copias.has('t4'), false);
  assert.equal(copias.has('t2'), true);
  assert.equal(H.dados.get('Topico').length, 0);
  assert.equal(H.dados.get('Guild')[0].canalId, 'c1');
});

test('edições e exclusão durante a criação são processadas na ordem de chegada', async () => {
  const { copias } = await preparar(2);
  const origem = topico(1);
  const ordem = [];
  const canal = discordClient.channels.cache.get('c2');
  const criar = canal.threads.create;
  canal.threads.create = async dados => {
    const copia = await criar(dados);
    copia.edit = async opcoes => ordem.push(opcoes.name || opcoes.archived);
    copia.delete = async () => ordem.push('removido');
    return copia;
  };
  await Promise.all([
    espelharTopico('fluxer', origem),
    atualizarTopico('fluxer', { ...origem, name: 'Jogo' }),
    atualizarTopico('fluxer', { id: origem.id, archived: true }),
    desconectarCanalRemovido(origem.id, 'fluxer')
  ]);
  assert.equal(copias.size, 1);
  assert.deepEqual(ordem, ['Jogo | [Fluxer] Lu', true, 'removido']);
  assert.equal(H.dados.get('Topico').length, 0);
});

test('uma falha de permissão não impede a sincronização nos outros servidores', async () => {
  const { copias } = await preparar(4);
  await espelharTopico('fluxer', topico(1));
  const falhar = async () => { throw new Error('Sem permissão'); };
  copias.get('t2').edit = falhar;
  copias.get('t2').delete = falhar;
  await atualizarTopico('fluxer', { id: 't1', archived: true });
  assert.equal(copias.get('t4').archived, true);
  assert.equal(await rotaDaMensagem(mensagem(2)), null);
  await desconectarCanalRemovido('t1', 'fluxer');
  assert.equal(copias.has('t4'), false);
  assert.equal(await rotaDaMensagem(mensagem(2)), null);
});

test('uma ponte direta não concede permissão para apagar o outro tópico', async () => {
  await preparar(0);
  await ponte.execute(mensagem(1), ['criar', 'Amigos']);
  const { codigo } = await pontePorCanal('t1');
  await ponte.execute(mensagem(2), ['entrar', codigo]);
  let apagado = false;
  discordClient.channels.cache.set('t2', { ...topico(2), async delete() { apagado = true; } });
  await desconectarCanalRemovido('t1', 'fluxer');
  assert.equal(apagado, false);
  assert.equal((await pontePorCanal('t2')).participantes.length, 1);
});

test('o Fluxer reconhece a exclusão mesmo quando o tópico saiu do cache', async t => {
  const { copias } = await preparar(2);
  const { Events } = require('@fluxerjs/core');
  Object.assign(Events, { Ready: 'ready', ThreadUpdate: 'threadUpdate' });
  const eventos = new Map();
  t.mock.method(client, 'on', (evento, fn) => eventos.set(evento, fn));
  t.mock.method(require('../src/services/status'), 'iniciarStatusRotativo', () => {});
  client.ws = { on: (evento, fn) => eventos.set(evento, fn) };
  client.guilds.values = () => [];
  require('../src/events').registrarEventos();
  await eventos.get('ready')();
  const origem = topico(1);
  await espelharTopico('fluxer', origem);
  await eventos.get('threadUpdate')(origem, { ...origem, archived: true });
  assert.equal(copias.get('t2').archived, true);
  await eventos.get('dispatch')({ payload: { t: 'CHANNEL_DELETE', d: { id: origem.id } } });
  assert.equal(copias.size, 0);
  assert.equal(H.dados.get('Topico').length, 0);
});
