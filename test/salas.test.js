const { test } = require('node:test');
const assert = require('node:assert/strict');
const { client } = require('../src/lib/client');
const { discordClient } = require('../src/lib/discordClient');
const Call = require('../src/models/Call');
const { Voz } = require('../src/services/call/voz');
const { comando, responderCanal } = require('../src/services/call/comandos');
const { estadoFluxer } = require('../src/services/call/presenca');
const { interacaoDiscord, reacao, resposta } = require('../src/services/call/interacoes');
const sessoes = require('../src/services/call/sessoes');

function servidor(plataforma, guildId, canalId, usuarioId) {
  const discord = plataforma === 'discord';
  const bot = discord ? discordClient : client;
  const mensagens = new Map();
  const permissao = { has: () => true };
  const membro = { user: { id: usuarioId, username: 'Teste' }, permissionsIn: () => permissao };
  const canal = {
    id: canalId, type: 2, guildId, ...(discord ? { permissionsFor: () => permissao } : { isVoice: () => true, canSendMessage: () => true }),
    messages: { fetch: async id => mensagens.get(id) },
    async send(payload) {
      const id = canalId + '-' + (mensagens.size + 1);
      const msg = {
        payload, id, react: async () => {}, removeReaction: async () => {},
        delete: async () => mensagens.delete(id),
        async edit(novo) { this.payload = novo; return this; }
      };
      mensagens.set(id, msg);
      return msg;
    }
  };
  bot.user = { id: '100' };
  bot.channels.cache.set(canalId, canal);
  const members = new Map([[usuarioId, membro], ['100', membro]]);
  members.fetch = async id => members.get(id);
  const guild = { id: guildId, name: 'Teste', members, channels: new Map([[canalId, canal]]) };
  if (!discord) guild.fetchMember = members.fetch;
  if (discord) {
    guild.voiceStates = { cache: new Map([[usuarioId, { id: usuarioId, channelId: canalId, member: membro }]]) };
    bot.guilds.cache.set(guildId, guild);
  } else {
    bot.guilds.set(guildId, guild);
    estadoFluxer({ guild_id: guildId, channel_id: canalId, user_id: usuarioId });
  }
  return {
    guildId, guild, channel: canal, plataforma, author: membro.user,
    reply: async texto => texto, mensagens, content: ''
  };
}

test('criação, entrada, autorização, controles e recuperação sem duplicar a sala', async t => {
  t.mock.method(client.rest, 'patch', async () => ({}));
  const Registro = require('../src/models/AutorizacaoVoz');
  const { aviso, autorizado } = require('../src/services/call/autorizacoes');
  const contas = new Map();
  t.mock.method(Registro, 'find', () => ({ lean: async () => [...contas.values()] }));
  t.mock.method(Registro, 'updateOne', async ({ _id }, { $set }) => {
    await new Registro({ _id, ...$set }).validate();
    contas.set(_id, { _id, ...$set });
  });
  t.mock.method(Registro, 'deleteOne', async ({ _id }) => contas.delete(_id));
  let registro;
  t.mock.method(Call, 'init', async () => {});
  t.mock.method(Call, 'find', () => ({ lean: async () => registro ? [structuredClone(registro)] : [] }));
  t.mock.method(Call, 'create', async dados => { registro = structuredClone(dados); });
  t.mock.method(Call, 'replaceOne', async (_, dados) => {
    await new Call(dados).validate();
    registro = structuredClone(dados);
    return { matchedCount: 1 };
  });
  t.mock.method(Call, 'updateOne', async () => ({}));
  t.mock.method(Call, 'deleteOne', async () => { registro = null; });
  t.mock.method(Voz.prototype, 'sincronizar', () => true);
  t.mock.method(Voz.prototype, 'configurar', function (canais) { this.saidas = canais; });
  t.after(() => sessoes.parar());
  const d = servidor('discord', '111', '1000000000000001', '1000000000000004');
  const f = servidor('fluxer', '222', '1000000000000002', '1000000000000005');
  await sessoes.iniciar();
  assert.match(await comando(d, ['criar']), /qual canal/);
  assert.equal(await responderCanal({ ...d, content: '<#' + d.channel.id + '>' }), true);
  const sala = sessoes.porServidor('discord:111');
  assert.ok(sala);
  assert.match(await comando(f, ['entrar', 'INVALIDO', f.channel.id]), /inválido/);
  assert.match(await comando(f, ['entrar', registro.codigo, f.channel.id]), /Conectando/);
  assert.equal(registro.servidores.length, 2);
  sala.dados.servidores[0].mensagemId = 'painel';
  sala.dados.servidores[1].mensagemId = 'painel-f';
  const i = {
    message: { id: 'painel' }, guildId: d.guildId, channelId: d.channel.id, user: d.author,
    customId: 'call:' + registro.codigo + ':pausar', isModalSubmit: () => false, deferUpdate: async () => {},
    deferReply: async () => {}, editReply: async texto => texto, reply: async resposta => resposta.content
  };
  const aceitar = { ...i, customId: 'call:' + registro.codigo + ':permitir' };
  assert.match(await interacaoDiscord({ ...aceitar, message: { id: 'antigo' } }), /expirado/);
  assert.match(await interacaoDiscord({ ...aceitar, user: { id: '999' } }), /Entre/);
  assert.equal(contas.size, 0);
  assert.match(await interacaoDiscord(aceitar), /ativado/);
  const reagir = id => reacao({ msgId: 'painel-f', usuarioId: f.author.id, emoji: { id } });
  await reagir('1562606683371339777');
  assert.equal(contas.size, 1);
  sala.paineis.set('fluxer:222', { mensagem: { content: aviso, removeReaction: async () => {} } });
  await reagir('1562606683371339777');
  assert.equal(sala.voz.saidas.flatMap(s => s.usuarios).length, 2);
  assert.equal(contas.size, 2);
  await reagir('1562606683371339786');
  assert.equal(sala.voz.saidas[1].usuarios.length, 0);
  await reagir('1562606683371339777');
  sala.paineis.delete('fluxer:222');
  assert.match(await comando(f, ['musica', 'off']), /proprietário/);
  await comando(d, ['musica', 'off']);
  assert.equal(registro.botsAtivos, false);
  await comando(d, ['musica', 'on']);
  assert.equal(registro.botsAtivos, true);
  assert.match(await comando(f, ['remover', '111']), /proprietário/);
  await interacaoDiscord(i);
  assert.equal(registro.pausada, true);
  assert.equal(sala.voz.saidas.length, 0);
  await sessoes.parar();
  await sessoes.iniciar();
  const volta = sessoes.porServidor('discord:111');
  assert.equal(volta.status, 'Pausada');
  assert.equal(volta.dados.servidores[0].mensagemId, 'painel');
  assert.equal(sessoes.salas.size, 1);
  assert.equal(autorizado('fluxer', f.author.id), true);
  await comando(d, ['transferir', f.author.id]);
  assert.equal(registro.dono.plataforma, 'fluxer');
  volta.dados.servidores[1].mensagemId = 'painel-f';
  await reacao({ msgId: 'painel-f', usuarioId: f.author.id, emoji: { id: '1584680188640231428' } });
  await resposta({ ...f, content: '62%' });
  assert.equal(registro.volume, 62);
  assert.match(await comando(f, ['bloquear', '111']), /bloqueado/);
  assert.match(await comando(d, ['entrar', registro.codigo, d.channel.id]), /bloqueado/);
  await comando(f, ['sair', 'confirmar']);
  assert.equal(registro, null);
  assert.equal(sessoes.salas.size, 0);
  assert.equal(contas.size, 2);
  await comando(f, ['revogar']);
  assert.equal(autorizado('fluxer', f.author.id), false);
  assert.equal(contas.size, 1);
});

test('painel apagado é reposto e o encerramento remove os controles', async () => {
  const { Publicacao } = require('../src/services/call/publicacao');
  const d = servidor('discord', '333', '1000000000000006', '1000000000000007');
  const local = { plataforma: 'discord', guildId: d.guildId, canalId: d.channel.id, pagina: 1 };
  const painel = new Publicacao();
  const call = {
    codigo: 'ABCD-1234', dono: { nome: 'Teste' }, duracao: '00:01:00', volume: 75, musica: 40,
    status: 'Conectada', servidores: [{ ...local, nome: 'Teste', participantes: [] }]
  };
  await painel.atualizar(call, local);
  const primeira = painel.mensagem;
  await primeira.delete();
  painel.apagada(local, primeira.id);
  painel.tentativa = 0;
  await painel.atualizar(call, local);
  assert.notEqual(painel.mensagem, primeira);
  assert.equal(d.mensagens.size, 1);
  assert.ok(painel.mensagem.payload.components.some(c => c.type === 1));
  await painel.atualizar({ ...call, status: 'Encerrada' }, local, true);
  assert.equal(painel.mensagem.payload.components.length, 1);
});
