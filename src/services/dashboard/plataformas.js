const { PermissionFlags } = require('@fluxerjs/core');
const { PermissionFlagsBits } = require('discord.js');
const { client } = require('../../lib/client');
const { discordClient } = require('../../lib/discordClient');
const { obterIconeServidor } = require('../chat/mensagem');
const stoatDados = require('../../plataformas/stoat/dados');
const stoatCompat = require('../../plataformas/stoat/compat');
const { canalAdulto, servidorAdulto } = require('../filtros/adulto');

const PLATAFORMAS = ['fluxer', 'discord', 'stoat'];
const TIPOS_TEXTO = [0, 5, 10, 11];
const PERMISSAO_STOAT_GERENCIAR_SERVIDOR = 1n << 1n;

function stoatPronto() {
  return Boolean(stoatDados.meuId());
}

async function guildDe(plataforma, guildId) {
  const id = String(guildId);
  if (plataforma === 'stoat') {
    if (!stoatPronto()) return null;
    try {
      return stoatCompat.guildCompat(await stoatDados.obterServidor(id));
    } catch {
      return null;
    }
  }
  if (plataforma === 'fluxer') return client.guilds.get(id) || null;
  if (plataforma === 'discord') return discordClient.isReady() ? discordClient.guilds.cache.get(id) || null : null;
  return null;
}

async function todasAsGuilds(plataforma) {
  if (plataforma === 'stoat') {
    if (!stoatPronto()) return [];
    return (await stoatDados.listarServidores()).map((servidor) => stoatCompat.guildCompat(servidor));
  }
  if (plataforma === 'fluxer') return Array.from(client.guilds.values());
  if (plataforma === 'discord' && discordClient.isReady()) return Array.from(discordClient.guilds.cache.values());
  return [];
}

async function buscarMembro(plataforma, guild, userId) {
  try {
    if (plataforma === 'fluxer') return await guild.fetchMember(String(userId));
    return await guild.members.fetch({ user: String(userId), force: true });
  } catch {
    return null;
  }
}

async function permissoesDoStoat(guild, userId) {
  const servidor = await stoatDados.obterServidor(String(guild.id));
  const dono = String(guild.ownerId) === String(userId);
  const permissoes = await stoatCompat.permissoesDoMembro(servidor, String(userId));
  const administrador = dono || (permissoes & PERMISSAO_STOAT_GERENCIAR_SERVIDOR) !== 0n;
  const gerenciaCanais = await stoatCompat.podeGerenciar(servidor, String(userId));
  return { dono, administrador, gerenciaCanais, pode: gerenciaCanais };
}

async function permissoesDoUsuario(plataforma, guild, userId) {
  if (plataforma === 'stoat') return permissoesDoStoat(guild, userId);
  const dono = String(guild.ownerId) === String(userId);
  const membro = dono ? null : await buscarMembro(plataforma, guild, userId);
  const permissoes = membro ? membro.permissions : null;
  const flags = plataforma === 'fluxer' ? PermissionFlags : PermissionFlagsBits;

  const administrador = dono || Boolean(permissoes && permissoes.has(flags.Administrator));
  const gerenciaCanais = administrador || Boolean(permissoes && permissoes.has(flags.ManageChannels));

  return { dono, administrador, gerenciaCanais, pode: gerenciaCanais };
}

function resumoDoServidor(plataforma, guild) {
  return {
    plataforma,
    id: String(guild.id),
    nome: guild.name || `Servidor ${guild.id}`,
    icone: obterIconeServidor(guild)
  };
}

function ehCanalDeTexto(canal) {
  return TIPOS_TEXTO.includes(Number(canal.type));
}

async function listarCanais(plataforma, guild) {
  let canais;

  if (plataforma === 'stoat') {
    const servidor = await stoatDados.obterServidor(String(guild.id));
    return (await stoatDados.listarCanaisDoServidor(servidor))
      .filter((canal) => canal.channel_type === 'TextChannel')
      .map((canal) => ({ id: String(canal._id), nome: canal.name, canalPaiId: null, nsfw: canalAdulto(canal) }));
  }

  if (plataforma === 'fluxer') {
    try {
      canais = await guild.fetchChannels();
    } catch {
      canais = Array.from(guild.channels.values());
    }
  } else {
    canais = Array.from(guild.channels.cache.values());
  }

  const porId = new Map();
  for (const canal of canais) porId.set(canal.id, canal);
  if (plataforma === 'fluxer') {
    for (const canal of guild.channels?.values?.() || []) {
      if ([10, 11].includes(canal.type)) porId.set(canal.id, canal);
    }
  }
  return [...porId.values()]
    .filter(c => ehCanalDeTexto(c) && !c.locked && !c.archived && (c.type < 10 || porId.has(c.parentId)))
    .sort((a, b) => Number(a.position ?? a.rawPosition ?? 0) - Number(b.position ?? b.rawPosition ?? 0))
    .map(canal => {
      const pai = [10, 11].includes(canal.type) ? porId.get(canal.parentId) : null;
      const nome = pai ? pai.name + ' / ' + canal.name : canal.name;
      return { id: String(canal.id), nome, canalPaiId: pai?.id || null, nsfw: canalAdulto(canal) || canalAdulto(pai) };
    });
}

module.exports = {
  PLATAFORMAS,
  guildDe,
  todasAsGuilds,
  permissoesDoUsuario,
  resumoDoServidor,
  listarCanais,
  servidorAdulto
};
