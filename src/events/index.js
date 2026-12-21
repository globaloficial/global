const { APRESENTACAO } = require('../util/respostas');
const { Events } = require('@fluxerjs/core');
const { client } = require('../lib/client');
const { SUPORTE_GUILD_ID, SUPORTE_CANAL_BOAS_VINDAS } = require('../config');
const Guild = require('../models/Guild');
const User = require('../models/User');
const { removerConexaoDeGuild } = require('../services/destinos');
const { desconectarCanalRemovido, varrerCanaisInexistentes } = require('../services/canaisRemovidos');
const { sincronizarEdicao } = require('../services/chat/sincronizacao');
const { retransmitirMensagemGlobal } = require('../services/chat/retransmissao');
const { aoApagarOriginal } = require('../services/chat/exclusao');
const { espelharTopico, atualizarTopico } = require('../services/chat/espelhamento');
const { rotaDaMensagem } = require('../services/chat/topicos');
const { tratarComando } = require('../handlers/commandHandler');
const { log, descreverContexto } = require('../util/logger');
const { iniciarStatusRotativo } = require('../services/status');
const { tratarReacaoPainel } = require('../services/paineis');
const { espelharReacao, removerReacao } = require('../services/reacoes');
const { tratarRespostaEnquete } = require('../services/enquete/fluxo');
const { logServidorAdicionado } = require('../services/logsGlobal');

const servidoresConhecidos = new Set();

function registrarEventos() {
  const calls = require('../services/call/sessoes');
  const { reacao: reacaoCall, resposta } = require('../services/call/interacoes');
  const { estadoFluxer, sincronizarFluxer } = require('../services/call/presenca');
  client.on(Events.VoiceStatesSync, ({ guildId, voiceStates }) => sincronizarFluxer(guildId, voiceStates));
  client.on(Events.VoiceStateUpdate, dados => {
    estadoFluxer(dados);
    if (dados.user_id === client.user?.id) calls.porServidor('fluxer:' + dados.guild_id)?.voz.estadoFluxer(dados);
  });
  client.on(Events.VoiceServerUpdate, dados => {
    for (const sala of calls.salas.values()) sala.voz.servidorFluxer(dados);
  });
  const dadosDaReacao = (payload) => {
    const usuario = payload.user || (payload.member && payload.member.user) || {};
    const usuarioId = String(payload.userId || usuario.id || '');
    const doProprioBot = client.user && usuarioId === String(client.user.id);
    return {
      msgId: payload.messageId || (payload.message && payload.message.id),
      emoji: payload.emoji || (payload.reaction && payload.reaction.emoji),
      usuarioId,
      plataforma: 'fluxer',
      bot: Boolean(usuario.bot) || Boolean(doProprioBot)
    };
  };
  const espelhar = (payload) => espelharReacao(dadosDaReacao(payload))
    .catch((e) => log.warn('REACAO', `Falha ao espelhar reação: ${e && e.message}`));

  if (Events.MessageReactionRemove) {
    client.on(Events.MessageReactionRemove, async (payload) => {
      const dados = dadosDaReacao(payload);
      if (!dados.bot) await removerReacao(dados).catch(() => {});
    });
  }

  client.on(Events.MessageReactionAdd, async (payload) => {
    if (await reacaoCall(dadosDaReacao(payload))) return;
    if (await tratarReacaoPainel(payload)) return;
    await espelhar(payload);
  });

  client.on(Events.MessageReactionAddMany, async (payload) => {
    for (const reacao of payload.reactions || []) {
      const individual = { ...payload, userId: reacao.userId, member: reacao.member, emoji: reacao.emoji };
      if (await reacaoCall(dadosDaReacao(individual))) continue;
      if (await tratarReacaoPainel(individual)) continue;
      await espelhar(individual);
    }
  });

  function aoReceberEvento({ payload }) {
    if (payload.t !== 'CHANNEL_DELETE' || !payload.d?.id) return;
    const id = payload.d.id;
    calls.canalRemovido('fluxer', id);
    return desconectarCanalRemovido(id, 'fluxer').catch(e => log.error('LIMPEZA', 'Falha ao remover canal ' + id, e));
  }

  let socket;
  client.on(Events.Ready, async () => {
    if (socket !== client.ws) {
      socket = client.ws;
      socket.on('dispatch', aoReceberEvento);
    }
    const [canais, staffs] = await Promise.all([
      Guild.countDocuments({ canalId: { $ne: null } }),
      User.countDocuments({ staff: true })
    ]);
    log.ok('BOT', `Conectado como ${client.user.username} (${client.user.id}) | ${canais} servidor(es) conectado(s) | ${staffs} staff(s)`);
    iniciarStatusRotativo();
    varrerCanaisInexistentes('fluxer', (id) => client.channels.fetch(String(id))).catch((e) => log.warn('LIMPEZA', `Falha na varredura de canais: ${e && e.message}`));
    for (const guild of client.guilds.values()) servidoresConhecidos.add(String(guild.id));
  });

  client.on(Events.ThreadCreate, topico => {
    espelharTopico('fluxer', topico)?.catch(e => log.error('TOPICO', 'Falha ao espelhar tópico do Fluxer', e));
  });

  client.on(Events.ThreadUpdate, (_anterior, atual) =>
    atualizarTopico('fluxer', atual)?.catch(e => log.error('TOPICO', 'Falha ao atualizar tópico do Fluxer', e))
  );

  if (Events.GuildCreate) {
    client.on(Events.GuildCreate, (guild) => {
      const id = String(guild.id);
      if (servidoresConhecidos.has(id)) return;
      servidoresConhecidos.add(id);
      logServidorAdicionado('fluxer', guild);
    });
  }

  client.on(Events.GuildDelete, async (guild) => {
    if (guild?.id) {
      sincronizarFluxer(guild.id, []);
      calls.canalRemovido('fluxer', null, guild.id);
    }
    try {
      await removerConexaoDeGuild(guild.id);
    } catch (e) {
      log.error('LIMPEZA', 'Erro ao tratar GuildDelete', e);
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    if (message.author.bot || message.webhookId || message.author.id === client.user.id) return;

    try {
      if ([18, 21].includes(message.type)) return;
      if (!message.channel && message.channelId) await client.channels.fetch(message.channelId);
      if (!message.channel) return;
      const conteudo = message.content ? message.content.trim() : '';

      if (conteudo.includes(`<@${client.user.id}>`)) {
        log.info('MENCAO', descreverContexto(message));
        await message.channel.send(APRESENTACAO);
        return;
      }

      if (await resposta(message)) return;
      if (await tratarRespostaEnquete(message)) return;

      if (await tratarComando(message, conteudo)) return;

      const rota = await rotaDaMensagem(message);
      if (rota) await retransmitirMensagemGlobal(message, rota.ponte, { grupoTopico: rota.grupoTopico });
    } catch (e) {
      log.error('MSG', `Erro ao processar mensagem ${message.id} de ${descreverContexto(message)}`, e);
    }
  });

  client.on(Events.MessageUpdate, async (antiga, nova) => {
    try {
      await sincronizarEdicao(antiga, nova);
    } catch (e) {
      log.error('SYNC', 'Erro ao sincronizar edição', e);
    }
  });

  client.on(Events.MessageDelete, async (msg) => {
    try {
      if (!msg || !msg.id) return;
      calls.mensagemRemovida('fluxer', msg.id);
      await aoApagarOriginal(msg.id);
    } catch (e) {
      log.error('SYNC', 'Erro ao sincronizar exclusão', e);
    }
  });

  client.on(Events.GuildMemberAdd, async (member) => {
    const guildId = member.guild ? member.guild.id : /** @type {any} */ (member).guildId;
    if (guildId !== SUPORTE_GUILD_ID) return;
    if (member.user && member.user.bot) return;

    const userId = member.user ? member.user.id : member.id;

    try {
      /** @type {any} */
      const canal = await client.channels.fetch(SUPORTE_CANAL_BOAS_VINDAS);
      if (!canal) return;
      await canal.send(`<:heart2fill:1562975992086007808> Saalve <@${userId}>, bem-vindo(a) a minha casa, o lugar onde surgi e cresci, aqui leia sobre minhas atualizações, erros e entre outras coisas...`);
      log.info('BOAS-VINDAS', `Novo membro no servidor de suporte: ${userId}`);
    } catch (e) {
      log.error('BOAS-VINDAS', 'Falha ao enviar mensagem', e);
    }
  });
}

module.exports = { registrarEventos };
