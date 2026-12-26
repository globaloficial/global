const { client } = require('../../lib/client');
const { PermissionFlags } = require('@fluxerjs/core');
const { PermissionFlagsBits } = require('discord.js');

const { origemAdulta } = require('../filtros/adulto');

const stoat = require('../../plataformas/stoat/voz');
const estados = new Map();

function estadoFluxer(dados) {
  const { guild_id: guild, channel_id: canal, user_id: id } = dados;
  if (!guild || !id) return;
  if (!estados.has(guild)) estados.set(guild, new Map());
  const mapa = estados.get(guild);
  const chave = dados.connection_id || id;
  if (canal) mapa.set(chave, dados);
  else {
    mapa.delete(chave);
    if (!dados.connection_id) for (const [k, v] of mapa) if (v.user_id === id) mapa.delete(k);
  }
  if (!mapa.size) estados.delete(guild);
}

function sincronizarFluxer(guildId, lista) {
  estados.delete(guildId);
  for (const estado of lista) estadoFluxer({ ...estado, guild_id: guildId });
}

function cliente(plataforma) {
  return plataforma === 'discord' ? require('../../lib/discordClient').discordClient : client;
}

function guildLocal(local) {
  if (local.plataforma === 'stoat') return stoat.servidor(local);
  if (local.plataforma === 'discord') return require('../../lib/discordClient').discordClient.guilds.cache.get(local.guildId);
  return client.guilds.get(local.guildId);
}

async function canalLocal(local) {
  if (local.plataforma === 'stoat') return stoat.canal(local, local.canalId);
  const { canalId, guildId } = local;
  if (local.plataforma === 'fluxer') {
    const canal = client.channels.get(canalId) || await client.channels.fetch(canalId);
    if (canal?.isVoice() && canal.guildId === guildId) return canal;
  } else {
    const { channels } = require('../../lib/discordClient').discordClient;
    const canal = channels.cache.get(canalId) || await channels.fetch(canalId);
    if (canal?.type === 2 && canal.guildId === guildId) return canal;
  }
  throw new Error('Canal de voz indisponível.');
}

function destino(local) {
  return local.painelId || local.canalId;
}

async function canalPainel(local) {
  if (local.plataforma === 'stoat') return stoat.canal(local, destino(local));
  const id = destino(local);
  if (id === local.canalId) return canalLocal(local);
  if (local.plataforma === 'fluxer') {
    const canal = client.channels.get(id) || await client.channels.fetch(id);
    if (canal?.isTextBased() && 'guildId' in canal && canal.guildId === local.guildId && 'canSendMessage' in canal) return canal;
  } else {
    const { channels } = require('../../lib/discordClient').discordClient;
    const canal = channels.cache.get(id) || await channels.fetch(id);
    if (canal?.isTextBased() && 'guildId' in canal && canal.guildId === local.guildId && 'send' in canal) return canal;
  }
  throw new Error('Canal do painel indisponível.');
}

const consultas = new Set();

function buscarMembro(guild, id) {
  const chave = guild.id + '/' + id;
  if (consultas.has(chave)) return;
  consultas.add(chave);
  const busca = 'voiceStates' in guild ? guild.members.fetch(id) : guild.fetchMember(id);
  busca.catch(() => {}).finally(() => setTimeout(() => consultas.delete(chave), 30000).unref());
}

function canalAtual(ctx) {
  if (ctx.plataforma === 'stoat') return stoat.atual(ctx);
  const guild = guildLocal(ctx);
  if (!guild) return null;
  if ('voiceStates' in guild) return guild.voiceStates.cache.get(ctx.id)?.channelId;
  const canais = new Set();
  for (const estado of estados.get(ctx.guildId)?.values() || []) {
    if (estado.user_id === ctx.id && estado.channel_id) canais.add(estado.channel_id);
  }
  if (canais.has(ctx.canalId)) return ctx.canalId;
  return canais.size === 1 ? canais.values().next().value : null;
}

function presentes(local) {
  if (local.plataforma === 'stoat') return stoat.presentes(local);
  const guild = guildLocal(local);
  const eu = cliente(local.plataforma).user?.id;
  const lista = new Map();
  if (!guild) return lista;
  if ('voiceStates' in guild) {
    for (const v of guild.voiceStates.cache.values()) {
      if (v.channelId === local.canalId && v.id !== eu) lista.set(v.id, { membro: v.member, mudo: v.mute || v.suppress });
    }
  } else if ('members' in guild) {
    for (const v of estados.get(local.guildId)?.values() || []) {
      if (v.channel_id === local.canalId && v.user_id !== eu) lista.set(v.user_id, {
        membro: guild.members.get(v.user_id) || v.member, mudo: v.self_mute || v.mute || v.suppress
      });
    }
  }
  if (local.vozId) lista.delete(local.vozId);
  for (const [id, estado] of lista) {
    if (!estado.membro) buscarMembro(guild, id);
  }
  return lista;
}

function perfil(membro, id) {
  const user = membro?.user || membro;
  return {
    id, nome: membro?.displayName || membro?.nick || user?.globalName || user?.username || 'Participante',
    bot: !!user?.bot, avatarUrl: membro?.displayAvatarURL?.({ size: 128 }) || user?.displayAvatarURL?.({ size: 128 })
  };
}

async function validarCanal(local, id) {
  const canal = await canalLocal(local);
  const guild = guildLocal(local);
  const chat = await canalPainel(local);
  if (origemAdulta({ channel: canal, guild }) || origemAdulta({ channel: chat, guild })) return false;
  if (local.plataforma === 'stoat') return stoat.validar(local, id);
  const discord = local.plataforma === 'discord';
  const flags = discord ? PermissionFlagsBits : PermissionFlags;
  for (const usuario of [id, cliente(local.plataforma).user.id]) {
    const voz = ['ViewChannel', 'Connect'];
    const auxiliar = local.vozId && usuario === local.vozId;
    const painel = auxiliar ? [] : ['ViewChannel', 'SendMessages'];
    if (auxiliar) voz.push('Speak');
    if (usuario !== id) {
      voz.push('Speak', 'SendMessages');
      painel.push('AttachFiles', 'ReadMessageHistory');
      if (!discord) painel.push('AddReactions');
    }
    let acesso;
    let envio;
    if ('permissionsFor' in canal && 'permissionsFor' in chat && 'voiceStates' in guild) {
      const membro = await guild.members.fetch(usuario);
      acesso = canal.permissionsFor(membro);
      envio = chat.permissionsFor(membro);
      if (!auxiliar && chat.isThread?.()) painel[1] = 'SendMessagesInThreads';
    } else if ('fetchMember' in guild && 'canSendMessage' in canal && 'canSendMessage' in chat) {
      const membro = guild.members.get(usuario) || await guild.fetchMember(usuario);
      acesso = membro.permissionsIn(canal);
      envio = membro.permissionsIn(chat);
    } else return false;
    if (!voz.every(p => acesso.has(flags[p])) || !painel.every(p => envio.has(flags[p]))) return false;
  }
  return true;
}

module.exports = { estadoFluxer, sincronizarFluxer, guildLocal, canalLocal, canalPainel, destino, canalAtual, presentes, perfil, validarCanal };
