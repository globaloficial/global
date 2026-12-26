const { test } = require('node:test');
const assert = require('node:assert/strict');
const { client } = require('../src/lib/client');
const { discordClient } = require('../src/lib/discordClient');
const Call = require('../src/models/Call');
const { Voz } = require('../src/services/call/voz');
const { comando, abrirPainel } = require('../src/services/call/comandos');
const { estadoFluxer } = require('../src/services/call/presenca');
const { interacaoDiscord, reacao, resposta } = require('../src/services/call/interacoes');
const sessoes = require('../src/services/call/sessoes');

function servidor(plataforma, guildId, canalId, usuarioId) {
  const discord = plataforma === 'discord';
  const bot = discord ? discordClient : client;
  const mensagens = new Map();
  let sequencia = 0;
  const permissao = { has: () => true };
  const membro = { user: { id: usuarioId, username: 'Teste' }, permissionsIn: () => permissao };
  const canal = {
    id: canalId, type: 2, guildId, ...(discord ? { permissionsFor: () => permissao } : { isVoice: () => true, canSendMessage: () => true }),
    messages: { fetch: async id => mensagens.get(id) },
    async send(payload) {
      const id = canalId + '-' + (++sequencia);
      const msg = {
        payload, id, reply: async dados => canal.send({ ...dados, respostaA: id }), react: async () => {}, removeReaction: async () => {},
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

test('detecta o canal, avisa antes do áudio, troca painéis e preserva a sala ao reiniciar', async t => {
  t.mock.method(client.rest, 'patch', async () => ({}));
  let registro;
  t.mock.method(Call, 'init', async () => {});
  t.mock.method(Call, 'find', () => ({ lean: async () => registro ? [structuredClone(registro)] : [] }));
  t.mock.method(Call, 'create', async dados => { registro = structuredClone(dados); });
  t.mock.method(Call, 'replaceOne', async (_, dados) => {
    await new Call(dados).validate();
    registro = structuredClone(dados);
    return { matchedCount: 1 };
  });
  const gravar = t.mock.method(Call, 'updateOne', async () => ({ matchedCount: 1 }));
  t.mock.method(Call, 'deleteOne', async () => { registro = null; });
  t.mock.method(Voz.prototype, 'sincronizar', () => true);
  t.mock.method(Voz.prototype, 'configurar', function (canais) { this.saidas = canais; });
  t.after(() => sessoes.parar());
  const d = servidor('discord', '111', '1000000000000001', '1000000000000004');
  const f = servidor('fluxer', '222', '1000000000000002', '1000000000000005');
  const voz = d.channel;
  d.channel = { ...voz, id: '1000000000000008', type: 0, isTextBased: () => true };
  discordClient.channels.cache.set(d.channel.id, d.channel);
  const vozF = f.channel;
  f.channel = { ...vozF, id: '1000000000000009', type: 0, isTextBased: () => true };
  client.channels.cache.set(f.channel.id, f.channel);
  await sessoes.iniciar();
  const fora = { ...d, author: { id: '999' } };
  assert.match(await comando(fora, ['iniciar']), /Entre em um canal/);
  assert.match(await comando(d, ['iniciar']), /Conectando/);
  const sala = sessoes.porServidor('discord:111');
  assert.equal(sala.dados.servidores[0].canalId, voz.id);
  assert.equal(sala.dados.servidores[0].painelId, d.channel.id);
  assert.match(await comando(f, ['entrar', 'INVALIDO']), /inválido/);
  assert.match(await comando(f, ['entrar', registro.codigo]), /Conectando/);
  assert.equal(sala.voz.saidas.flatMap(s => s.usuarios).length, 0);
  const mensagensFluxer = f.mensagens.size;
  await sessoes.avisarEntrada(sala);
  assert.equal(f.mensagens.size, mensagensFluxer);
  assert.match([...d.mensagens.values()].at(-1).payload.content, /Silencie o microfone/);
  sessoes.atualizarVoz(sala);
  assert.equal(sala.voz.saidas.flatMap(s => s.usuarios).length, 2);
  assert.match(await abrirPainel(fora), /Entre no canal/);
  await abrirPainel({ ...d, reply: assert.fail });
  const painel = sala.paineis.get('discord:111').mensagem;
  assert.match(await abrirPainel(d), /Aguarde/);
  const outro = { ...d, author: { id: '555' } };
  d.guild.voiceStates.cache.set('555', { id: '555', channelId: voz.id, member: { user: outro.author } });
  await abrirPainel({ ...outro, reply: assert.fail });
  const copia = [...d.mensagens.values()].at(-1);
  assert.ok(copia.payload.components.filter(c => c.type === 1).every(c => c.components.every(b => b.disabled)));
  assert.equal(sala.dados.servidores[0].mensagemId, painel.id);
  sala.pedidos.clear();
  gravar.mock.mockImplementationOnce(async () => { throw new Error('Banco indisponível'); });
  assert.match(await abrirPainel(d), /Não consegui/);
  assert.equal(d.mensagens.has(painel.id), true);
  assert.equal(sala.dados.servidores[0].mensagemId, painel.id);
  await abrirPainel({ ...d, reply: assert.fail });
  assert.equal(d.mensagens.has(painel.id), false);
  const novo = sala.paineis.get('discord:111').mensagem;
  const i = {
    message: novo, guildId: d.guildId, channelId: d.channel.id, user: d.author,
    customId: 'call:' + registro.codigo + ':pausar', isModalSubmit: () => false, deferUpdate: async () => {},
    reply: async resposta => resposta.content
  };
  assert.match(await interacaoDiscord({ ...i, message: painel }), /expirado/);
  assert.match(await interacaoDiscord({ ...i, user: outro.author }), /proprietário/);
  await interacaoDiscord(i);
  assert.equal(registro.pausada, true);
  assert.equal(sala.voz.saidas.length, 0);
  await sessoes.parar();
  await sessoes.iniciar();
  const volta = sessoes.porServidor('discord:111');
  assert.equal(volta.status, 'Pausada');
  assert.equal(volta.dados.servidores[0].mensagemId, novo.id);
  const { gerenciar, opcoes } = require('../src/services/call/gestao');
  const autor = { plataforma: 'discord', id: d.author.id, guildId: d.guildId, mensagemId: novo.id };
  const lista = opcoes(volta.dados);
  await gerenciar(registro.codigo, autor, lista.find(item => item.acao === 'bots'));
  assert.equal(registro.botsAtivos, false);
  await gerenciar(registro.codigo, autor, lista.find(item => item.id === f.author.id));
  assert.equal(registro.dono.plataforma, 'fluxer');
  await abrirPainel({ ...f, reply: assert.fail });
  const painelF = volta.paineis.get('fluxer:222').mensagem;
  const clicar = (msgId, id) => reacao({ msgId, usuarioId: f.author.id, emoji: { id } });
  await clicar(painelF.id, '1571001388731731968');
  const menu = [...f.mensagens.values()].at(-1);
  assert.equal(menu.payload.respostaA, painelF.id);
  assert.equal(menu.payload.files[0].name, 'gerenciar.png');
  await clicar(menu.id, '1577430772397125633');
  const ajustes = [...f.mensagens.values()].at(-1);
  await clicar(ajustes.id, '1577430327280795648');
  const pedido = [...f.mensagens.values()].at(-1);
  assert.equal(pedido.payload.respostaA, painelF.id);
  assert.match(pedido.payload.content, /volumeupfill.*\*\*Teste\*\*/);
  await resposta({ ...f, content: '62%' });
  assert.equal(registro.volume, 62);
  await sessoes.encerrar(volta);
  assert.match([...f.mensagens.values()].at(-1).payload.content, /stopfill.*Sala encerrada/);
  assert.equal(registro, null);
  assert.equal(sessoes.salas.size, 0);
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

test('cinco minutos sem pessoas retiram só o servidor vazio e passam a sala a um humano', async t => {
  const a = servidor('discord', '777', '71', '7');
  const b = servidor('discord', '888', '81', '8');
  const locais = [a, b].map(({ guildId, channel }) => ({
    chave: 'discord:' + guildId, plataforma: 'discord', guildId, canalId: channel.id
  }));
  const dono = { id: '7', plataforma: 'discord', guildId: '777' };
  const sala = sessoes.preparar({ codigo: 'TEST', dono, servidores: locais });
  t.mock.method(Voz.prototype, 'sincronizar', () => true);
  t.mock.method(Voz.prototype, 'configurar', () => {});
  const gravar = t.mock.method(Call, 'replaceOne', async () => ({ matchedCount: 1 }));
  const fechar = t.mock.method(Call, 'deleteOne', async () => ({}));
  const cache = a.guild.voiceStates.cache;
  const pessoa = cache.get('7');
  cache.clear();
  cache.set('9', { ...pessoa, id: '9', member: { user: { bot: true } } });
  await sessoes.retirarVazios(sala, 0);
  await sessoes.retirarVazios(sala, 299999);
  assert.equal(gravar.mock.callCount(), 0);
  cache.set('7', pessoa);
  await sessoes.retirarVazios(sala, 300000);
  cache.delete('7');
  await sessoes.retirarVazios(sala, 301000);
  assert.equal(sala.dados.servidores.length, 2);
  await sessoes.retirarVazios(sala, 601000);
  assert.deepEqual(sessoes.resumo(sala).servidores.map(s => s.guildId), ['888']);
  assert.equal(sala.dados.dono.id, '8');
  assert.equal(gravar.mock.callCount(), 1);
  b.guild.voiceStates.cache.clear();
  await sessoes.retirarVazios(sala, 602000);
  await sessoes.retirarVazios(sala, 902000);
  assert.equal(fechar.mock.callCount(), 1);
});

test('Call Global tem dono fixo, permite consultas e revalida a equipe ao moderar', async t => {
  const { MUBI_ID, DONO_ID } = require('../src/config');
  const { permitido } = require('../src/services/call/global');
  const { gerenciar } = require('../src/services/call/gestao');
  const User = require('../src/models/User');
  const Vinculo = require('../src/models/Vinculo');
  t.mock.method(Vinculo, 'findOne', filtro => ({ lean: async () => filtro['discord.id'] === '99' ? { fluxer: { id: MUBI_ID } } : null }));
  let staff = true;
  t.mock.method(User, 'exists', async filtro => staff && filtro.userId === '55');
  t.mock.method(Call, 'init', async () => {});
  t.mock.method(Call, 'find', () => ({ lean: async () => [] }));
  t.mock.method(Call, 'create', async dados => new Call(dados).validate());
  t.mock.method(Call, 'replaceOne', async () => ({ matchedCount: 1 }));
  t.mock.method(Call, 'updateOne', async () => ({ matchedCount: 1 }));
  t.mock.method(Voz.prototype, 'sincronizar', () => true);
  t.mock.method(Voz.prototype, 'configurar', () => {});
  const d = servidor('discord', '966', '21011', '55');
  const f = servidor('fluxer', '977', '21012', '77');
  await sessoes.iniciar();
  t.after(() => sessoes.parar());
  assert.match(await comando(f, ['entrar', 'Global']), /Conectando/);
  assert.match(await comando(d, ['entrar', 'global']), /Conectando/);
  const sala = sessoes.salas.get('GLOBAL');
  assert.equal(sala.dados.servidores.length, 2);
  assert.equal(sala.dados.dono.id, 'GLOBAL');
  assert.equal(sala.dados.botsAtivos, true);
  const criador = { plataforma: 'fluxer', id: '77' };
  assert.equal(await permitido(sala.dados, criador, 'volume'), false);
  assert.equal(await permitido(sala.dados, { plataforma: 'discord', id: '99' }, 'volume'), true);
  assert.equal(await permitido(sala.dados, criador, 'proxima'), true);
  for (const id of [MUBI_ID, DONO_ID]) {
    assert.equal(await permitido(sala.dados, { id, plataforma: 'fluxer' }, 'volume'), true);
    assert.equal(await permitido(sala.dados, { id, plataforma: 'fluxer' }, 'transferir'), false);
  }
  await abrirPainel(f);
  const consulta = [...f.mensagens.values()].at(-1);
  assert.equal(consulta.payload.files[0].name, 'paineis.png');
  assert.equal(await reacao({ msgId: consulta.id, usuarioId: '77', emoji: { id: '1577430327280795648' } }), true);
  assert.match([...f.mensagens.values()].at(-1).payload.content, /Escolha uma call/);
  const autor = { plataforma: 'discord', id: '55', guildId: '966', mensagemId: 'm1' };
  sala.dados.servidores[1].mensagemId = 'm1';
  const item = { acao: 'desconectar', chave: 'fluxer:977', id: '77' };
  const mover = t.mock.fn(async () => {});
  f.guild.members.get('77').move = mover;
  assert.equal(await permitido(sala.dados, autor, 'volume'), true);
  staff = false;
  assert.match(await gerenciar('GLOBAL', autor, item), /expirado/);
  assert.equal(mover.mock.callCount(), 0);
  staff = true;
  assert.match(await gerenciar('GLOBAL', autor, item), /desconectado/);
  assert.equal(mover.mock.calls[0].arguments[0], null);
  assert.match(await gerenciar('GLOBAL', autor, { ...item, acao: 'remover' }), /removido/);
  assert.equal(sala.dados.servidores.length, 1);
  assert.equal(sala.dados.dono.id, 'GLOBAL');
});

test('a Global e uma privada usam canais, credenciais e painéis separados no mesmo servidor', async t => {
  const { Client, Events } = require('@fluxerjs/core');
  const { documento, restaurar, reservar } = require('../src/services/call/auxiliares');
  const f = servidor('fluxer', '5001', '5002', '5003');
  f.channel.isTextBased = () => true;
  const outro = { ...f.channel, id: '5004', name: 'Sala privada' };
  f.guild.channels.set(outro.id, outro);
  client.channels.cache.set(outro.id, outro);
  f.guild.members.set('5005', f.guild.members.get('5003'));
  const antigos = process.env.CALL_FLUXER_TOKENS;
  process.env.CALL_FLUXER_TOKENS = 'teste-local';
  t.after(async () => {
    if (antigos === undefined) delete process.env.CALL_FLUXER_TOKENS;
    else process.env.CALL_FLUXER_TOKENS = antigos;
    await sessoes.parar();
  });
  let auxiliar;
  t.mock.method(Client.prototype, 'login', async function () {
    auxiliar = this;
    this.user = { id: '5005' };
    this.guilds.set('5001', f.guild);
    this.emit(Events.Ready);
  });
  t.mock.method(Client.prototype, 'destroy', async () => {});
  t.mock.method(Call, 'init', async () => {});
  t.mock.method(Call, 'find', () => ({ lean: async () => [] }));
  t.mock.method(Call, 'create', async dados => new Call(dados).validate());
  t.mock.method(Voz.prototype, 'sincronizar', () => true);
  t.mock.method(Voz.prototype, 'configurar', () => {});
  await sessoes.iniciar();
  assert.match(await comando(f, ['entrar', 'global']), /Conectando/);
  assert.match(await comando(f, ['iniciar']), /já está/);
  estadoFluxer({ guild_id: '5001', channel_id: '5004', user_id: '5003' });
  assert.match(await comando(f, ['iniciar']), /Conectando/);
  const [aberta, privada] = [...sessoes.salas.values()];
  const local = privada.dados.servidores[0];
  assert.equal(local.vozId, '5005');
  assert.equal(aberta.dados.servidores[0].vozId, undefined);
  assert.equal(documento(privada.dados).servidores[0].chave, 'fluxer:5001:5005');
  assert.deepEqual(restaurar(documento(privada.dados).servidores[0]), local);
  assert.match(reservar({ ...local, canalId: '5009' }, [aberta, privada]), /auxiliar/);
  const principal = t.mock.method(aberta.voz, 'enviar', () => {});
  const segundo = t.mock.method(privada.voz, 'enviar', () => {});
  for (const sala of [aberta, privada]) sala.voz.canais.set(local.chave, { local: sala.dados.servidores[0] });
  auxiliar.emit(Events.VoiceServerUpdate, { guild_id: '5001', connection_id: 'aux' });
  assert.equal(principal.mock.callCount(), 0);
  assert.equal(segundo.mock.callCount(), 1);
  privada.voz.servidorFluxer({ guild_id: '5001', connection_id: 'principal' });
  assert.equal(segundo.mock.callCount(), 1);
  await abrirPainel(f);
  const consulta = [...f.mensagens.values()].at(-1);
  assert.match(consulta.payload.content, /Escolha uma call/);
  const selecionar = usuarioId => reacao({ msgId: consulta.id, usuarioId, emoji: { id: '1577430334692130817' } });
  assert.equal(await selecionar('333'), false);
  assert.equal(await reacao({ msgId: consulta.id, usuarioId: '5003', emoji: { id: '1577430334692130817' } }), true);
  assert.match([...f.mensagens.values()].at(-1).payload.content, /Chamadas do servidor/);
  for (const sala of [aberta, privada]) sala.voz.canais.clear();
});
