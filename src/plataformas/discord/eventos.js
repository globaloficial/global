const { APRESENTACAO } = require('../../util/respostas');
const { Events } = require('discord.js');
const { espelharReacao, removerReacao } = require('../../services/reacoes');
const { tratarRespostaEnquete } = require('../../services/enquete/fluxo');
const { discordClient } = require('../../lib/discordClient');
const Guild = require('../../models/Guild');
const { removerConexaoDeGuild } = require('../../services/destinos');
const { desconectarCanalRemovido, varrerCanaisInexistentes } = require('../../services/canaisRemovidos');
const { sincronizarEdicao } = require('../../services/chat/sincronizacao');
const { retransmitirMensagemGlobal } = require('../../services/chat/retransmissao');
const { aoApagarOriginal } = require('../../services/chat/exclusao');
const { espelharTopico, atualizarTopico } = require('../../services/chat/espelhamento');
const { rotaDaMensagem } = require('../../services/chat/topicos');
const { tratarComando } = require('../../handlers/commandHandler');
const { log, errMsg, descreverContexto } = require('../../util/logger');
const { reacaoDiscord } = require('../../services/comunidadesPonte');
const { criarMensagemCompat } = require('./compat');
const { registrarSlash, tratarInteracao } = require('./slash');
const { logServidorAdicionado } = require('../../services/logsGlobal');
const { iniciarStatusDiscord } = require('../../services/statusDiscord');

const servidoresConhecidos = new Set();

const CATEGORIAS = ['conexao', 'geral'];

async function aoCriarMensagem(raw) {
  if (!raw.guild || raw.system || raw.webhookId) return;
  if (raw.author.bot || raw.author.id === discordClient.user.id) return;

  const message = criarMensagemCompat(raw);
  const conteudo = raw.content ? raw.content.trim() : '';

  if (conteudo === `<@${discordClient.user.id}>` || conteudo === `<@!${discordClient.user.id}>`) {
    log.info('MENCAO', descreverContexto(message));
    await raw.channel.send(APRESENTACAO);
    return;
  }

  if (await require('../../services/call/interacoes').resposta(message)) return;
  if (await tratarRespostaEnquete(message)) return;

  if (await tratarComando(message, conteudo, CATEGORIAS)) return;

  const rota = await rotaDaMensagem(message);
  if (rota) await retransmitirMensagemGlobal(message, rota.ponte, { grupoTopico: rota.grupoTopico });
}

async function aoAtualizarMensagem(antiga, nova) {
  if (nova.partial) nova = await nova.fetch();
  if (nova.webhookId || (nova.author && nova.author.bot)) return;

  await sincronizarEdicao(
    { content: antiga ? antiga.content : null },
    { id: nova.id, content: nova.cleanContent, channelId: nova.channelId, plataforma: 'discord' }
  );
}

function protegido(tag, funcao) {
  return async (...args) => {
    try {
      await funcao(...args);
    } catch (e) {
      log.error(tag, `Erro no evento do Discord: ${errMsg(e)}`, e);
    }
  };
}

function registrarEventosDiscord() {
  const calls = require('../../services/call/sessoes');
  discordClient.once(Events.ClientReady, protegido('DISCORD', async (cliente) => {
    const conectados = await Guild.countDocuments({ canalId: { $ne: null }, plataforma: 'discord' });
    log.ok('DISCORD', `Conectado como ${cliente.user.tag} (${cliente.user.id}) | ${cliente.guilds.cache.size} servidor(es) | ${conectados} conectado(s) ao global`);
    for (const guild of cliente.guilds.cache.values()) servidoresConhecidos.add(guild.id);
    await registrarSlash(cliente);
    iniciarStatusDiscord();
    varrerCanaisInexistentes('discord', (id) => cliente.channels.fetch(String(id))).catch((e) => log.warn('LIMPEZA', `Falha na varredura de canais: ${errMsg(e)}`));
  }));

  discordClient.on(Events.GuildCreate, protegido('LOGS', async (guild) => {
    if (servidoresConhecidos.has(guild.id)) return;
    servidoresConhecidos.add(guild.id);
    logServidorAdicionado('discord', guild);
  }));

  discordClient.on(Events.GuildDelete, protegido('LIMPEZA', async (guild) => {
    if (guild?.id && !guild.unavailable) calls.canalRemovido('discord', null, guild.id);
    if (guild.available === false) return;
    await removerConexaoDeGuild(guild.id);
  }));

  discordClient.on(Events.ThreadCreate, protegido('TOPICO', async (topico, novo) => {
    if (novo) await espelharTopico('discord', topico);
  }));
  discordClient.on(Events.Raw, protegido('TOPICO', async ({ t, d }) => {
    if (t === 'THREAD_DELETE') return desconectarCanalRemovido(d.id, 'discord');
    if (t !== 'THREAD_UPDATE') return;
    await atualizarTopico('discord', {
      id: d.id, guildId: d.guild_id, ownerId: d.owner_id, name: d.name, nsfw: d.nsfw,
      archived: d.thread_metadata?.archived, locked: d.thread_metadata?.locked
    });
  }));

  discordClient.on(Events.ChannelDelete, protegido('LIMPEZA', async (canal) => {
    if (canal?.id) calls.canalRemovido('discord', canal.id);
    if (canal && canal.id) await desconectarCanalRemovido(canal.id);
  }));

  discordClient.on(Events.MessageCreate, protegido('MSG', aoCriarMensagem));
  discordClient.on(Events.MessageUpdate, protegido('SYNC', aoAtualizarMensagem));
  discordClient.on(Events.MessageDelete, protegido('SYNC', async (msg) => {
    if (msg?.id) calls.mensagemRemovida('discord', msg.id);
    if (msg && msg.id) await aoApagarOriginal(msg.id);
  }));
  discordClient.on(Events.MessageBulkDelete, protegido('SYNC', async (mensagens) => {
    for (const id of mensagens.keys()) {
      calls.mensagemRemovida('discord', id);
      await aoApagarOriginal(id);
    }
  }));
  const dadosDaReacao = (reacao, usuario) => ({
    msgId: reacao.message.id,
    emoji: { id: reacao.emoji.id, name: reacao.emoji.name },
    usuarioId: usuario && usuario.id,
    plataforma: 'discord',
    bot: Boolean(usuario && usuario.bot)
  });
  discordClient.on(Events.MessageReactionAdd, protegido('REACAO', async (reacao, usuario) => {
    if (await reacaoDiscord(reacao, usuario)) return;
    await espelharReacao(dadosDaReacao(reacao, usuario));
  }));
  discordClient.on(Events.MessageReactionRemove, protegido('REACAO', async (reacao, usuario) => {
    const dados = dadosDaReacao(reacao, usuario);
    if (!dados.bot) await removerReacao(dados);
  }));
  discordClient.on(Events.InteractionCreate, tratarInteracao);
  discordClient.on(Events.Error, (e) => log.error('DISCORD', `Erro no cliente: ${errMsg(e)}`, e));
}

module.exports = { registrarEventosDiscord };
