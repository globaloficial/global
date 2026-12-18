const { client } = require('../lib/client');
const { obterPlataforma } = require('../plataformas');
const { canalEmCache } = require('../plataformas/stoat/dados');
const { guildDoPainel, urlDoIcone } = require('./painelImagem');
const { gerarPainelPonte } = require('../util/render/painelPonte');

const PLATAFORMAS = { fluxer: 'Fluxer', discord: 'Discord', stoat: 'Stoat' };

function nomeCanal(p, atual) {
  const id = String(p.canalId);
  if (atual && String(atual.id) === id && atual.name) return `#${atual.name}`;

  let canal;
  if (p.plataforma === 'discord') {
    const { discordClient } = require('../lib/discordClient');
    canal = discordClient.channels.cache?.get(id);
  } else if (p.plataforma === 'stoat') {
    canal = canalEmCache(id);
  } else {
    canal = client.channels.get?.(id);
  }
  return canal?.name ? `#${canal.name}` : null;
}

function resumirPonte(ponte, guildId, canal) {
  const local = ponte.participantes.find((p) => p.guildId === guildId);
  const outros = ponte.participantes.filter((p) => p.guildId !== guildId);
  const destino = outros.find((p) => !p.pausado) || outros[0];
  const servidorDestino = destino
    ? obterPlataforma(destino.plataforma)?.nomeServidor?.(destino.guildId) || destino.nomeServidor || null
    : null;
  const canalDestino = destino && nomeCanal(destino);
  const pausada = local.pausado || (destino && destino.pausado);
  const status = pausada ? 'Pausada' : destino ? 'Ativa' : 'Aguardando';
  return {
    nome: ponte.nome || 'Ponte sem nome',
    origem: nomeCanal(local, canal) || 'Canal conectado',
    servidorDestino,
    destino: destino ? [PLATAFORMAS[destino.plataforma] || 'Fluxer', canalDestino].filter(Boolean).join(' ') : 'Sem outro servidor',
    extras: Math.max(0, outros.length - 1),
    status
  };
}

function imagemDasPontes(message, guildId, pontes) {
  const plataforma = message.plataforma || 'fluxer';
  const guild = plataforma === 'fluxer' ? guildDoPainel(guildId, message.guild) : message.guild;
  const servidor = {
    nome: guild?.name || 'Servidor',
    plataforma: PLATAFORMAS[plataforma],
    iconeUrl: urlDoIcone(guild)
  };
  return gerarPainelPonte(servidor, pontes.map((p) => resumirPonte(p, guildId, message.channel)));
}

module.exports = { imagemDasPontes, resumirPonte };
