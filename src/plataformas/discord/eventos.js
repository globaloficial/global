const { Events, PermissionsBitField } = require('discord.js');
const { espelharReacao, removerReacao } = require('../../services/reacoes');
const { tratarRespostaEnquete } = require('../../services/enquete/fluxo');
const { discordClient } = require('../../lib/discordClient');
const { PREFIXO } = require('../../config');
const Guild = require('../../models/Guild');
const { removerConexaoDeGuild } = require('../../services/destinos');
const { desconectarCanalRemovido, varrerCanaisInexistentes } = require('../../services/canaisRemovidos');
const { sincronizarEdicao } = require('../../services/chat/sincronizacao');
const { retransmitirMensagemGlobal } = require('../../services/chat/retransmissao');
const { aoApagarOriginal } = require('../../services/chat/exclusao');
const { pontePorCanal } = require('../../services/pontes');
const { tratarComando } = require('../../handlers/commandHandler');
const { COMANDOS_SLASH } = require('../../util/conversao');
const { log, errMsg, descreverContexto } = require('../../util/logger');
const { reacaoDiscord } = require('../../services/comunidadesPonte');
const { criarMensagemCompat } = require('./compat');
const { registrarSlash, tratarInteracao } = require('./slash');
const { logServidorAdicionado } = require('../../services/logsGlobal');
const { iniciarStatusDiscord } = require('../../services/statusDiscord');

const servidoresConhecidos = new Set();

const CATEGORIAS = ['conexao', 'geral'];

const PERMISSOES_CONVITE = new PermissionsBitField([
  'ViewChannel',
  'SendMessages',
  'EmbedLinks',
  'AttachFiles',
  'ReadMessageHistory',
  'AddReactions',
  'ManageMessages',
  'ManageWebhooks'
]);

function linkDeConvite() {
  return `https://discord.com/oauth2/authorize?client_id=${discordClient.user.id}&scope=bot%20applications.commands&permissions=${PERMISSOES_CONVITE.bitfield}`;
}

const COMANDOS_SO_TEXTO = new Set(['enquete', 'poll', 'verreacao', 'verreação', 'reacao', 'reação', 'inforeacao', 'inforeação']);

function comandoDisponivel(conteudo) {
  if (!conteudo.startsWith(PREFIXO)) return false;
  const nome = conteudo.slice(PREFIXO.length).trim().split(/\s+/)[0];
  const minusculo = (nome || '').toLowerCase();
  return COMANDOS_SLASH.has(minusculo) || COMANDOS_SO_TEXTO.has(minusculo);
}

async function aoCriarMensagem(raw) {
  if (!raw.guild || raw.system || raw.webhookId) return;
  if (raw.author.bot || raw.author.id === discordClient.user.id) return;

  const message = criarMensagemCompat(raw);
  const conteudo = raw.content ? raw.content.trim() : '';

  if (conteudo === `<@${discordClient.user.id}>` || conteudo === `<@!${discordClient.user.id}>`) {
    log.info('MENCAO', descreverContexto(message));
    await message.channel.send(`<:earthline:1571357865464303686> Olá, eu sou o **Global**, eu conecto comunidades através de um chat global e o meu prefixo é \`g.\`, caso você gostar de mim, que tal me [adicionar em seu servidor?](<${linkDeConvite()}>)`);
    return;
  }

  if (await tratarRespostaEnquete(message)) return;

  if (comandoDisponivel(conteudo) && await tratarComando(message, conteudo, CATEGORIAS)) return;

  const ponte = await pontePorCanal(raw.channelId);
  if (ponte) {
    await retransmitirMensagemGlobal(message, ponte);
    return;
  }

  const row = await Guild.findOne({ guildId: String(raw.guildId) }).lean();
  if (!row || (row.plataforma || 'fluxer') !== 'discord') return;
  if (String(raw.channelId) !== String(row.canalId) || row.pausado) return;

  await retransmitirMensagemGlobal(message);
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
    if (guild.available === false) return;
    await removerConexaoDeGuild(guild.id);
  }));

  discordClient.on(Events.ChannelDelete, protegido('LIMPEZA', async (canal) => {
    if (canal && canal.id) await desconectarCanalRemovido(canal.id);
  }));

  discordClient.on(Events.MessageCreate, protegido('MSG', aoCriarMensagem));
  discordClient.on(Events.MessageUpdate, protegido('SYNC', aoAtualizarMensagem));
  discordClient.on(Events.MessageDelete, protegido('SYNC', async (msg) => {
    if (msg && msg.id) await aoApagarOriginal(msg.id);
  }));
  discordClient.on(Events.MessageBulkDelete, protegido('SYNC', async (mensagens) => {
    for (const id of mensagens.keys()) await aoApagarOriginal(id);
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

module.exports = { registrarEventosDiscord, linkDeConvite };
