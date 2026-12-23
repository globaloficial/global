const { EmbedBuilder } = require('@fluxerjs/core');
const { client } = require('../../lib/client');
const { DONO_ID, MUBI_ID, COR_EMBED_MUBI, ROTULO_BADGE, ehDev, NOME_WEBHOOK_MAX } = require('../../config');
const User = require('../../models/User');
const Guild = require('../../models/Guild');
const { configDoParticipante } = require('../pontes');
const { corDaBadge, badgeAtiva } = require('../badges');
const { nomeAutor } = require('../dashboard/layout');
const { logosAtuais } = require('../dashboard/logos');
const { descricaoFluxer } = require('./cartao');
const { nomeServidor: limparServidor } = require('./midia');
const { urlDaFigurinha, separarGif, textoWebhook } = require('./anexos');

const CONTEUDO_MAX = 2000;
const RESERVA_MENCAO = 40;
const ROTULO_PLATAFORMA = { fluxer: 'Fluxer', discord: 'Discord', stoat: 'Stoat' };

function obterIconeServidor(g) {
  if (!g) return null;

  if (typeof g.iconURL === 'function') {
    try {
      const url = g.iconURL({ extension: 'gif', forceStatic: false, size: 128 }) || g.iconURL();
      if (url) return url;
    } catch (_) {
      try {
        const url = g.iconURL();
        if (url) return url;
      } catch (_) {}
    }
  }

  if (g.icon) {
    const animado = String(g.icon).startsWith('a_');
    const ext = animado ? 'gif' : 'png';
    return `https://fluxerusercontent.com/icons/${g.id}/${g.icon}.${ext}?size=128`;
  }

  return null;
}

const URL_PERFIL_INDISPONIVEL = 'https://globalbot.site/blog/16';
const TEXTO_PERFIL_INDISPONIVEL = `Perfil indisponível. [Por quê?](<${URL_PERFIL_INDISPONIVEL}>)`;

function urlDoPerfil(plataforma, autorId) {
  if (plataforma === 'stoat') return 'https://globalbot.site/perfil/stoat/' + encodeURIComponent(autorId);
  return plataforma === 'discord'
    ? `https://discord.com/users/${autorId}`
    : `https://fluxer.com/users/${autorId}`;
}

function infoParaDestinoDiscord(info) {
  if (info.plataforma !== 'discord') return info;
  return { ...info, perfilUrl: null, perfilIndisponivel: true };
}

async function infoMensagem(message, ponteId = null) {
  const autor = message.author;
  const plataforma = message.plataforma || 'fluxer';
  const guildId = String(message.guildId || (message.guild ? message.guild.id : '0'));
  const g = message.guild || (plataforma === 'fluxer' ? client.guilds.get(guildId) : null);
  const nomeServidor = g && g.name ? g.name : 'Servidor Desconhecido';

  const nickname = autor.globalName || autor.displayName || autor.username;
  const username = autor.username;

  const [servidor, logos] = await Promise.all([
    Guild.findOne({ guildId }).select('ocultarServidor ocultarPerfil mostrarIcone cor').lean(),
    logosAtuais().catch(() => null)
  ]);
  const config = ponteId ? await configDoParticipante(ponteId, guildId) : servidor;
  const usuario = await User.findOne({ userId: String(autor.id) }).select('staff badges badgesPorPlataforma selectedBadge ordem cores').lean();
  const visual = await require('../dashboard/contas').perfil(plataforma, String(autor.id), usuario);
  const badge = visual.selectedBadge || (plataforma === 'fluxer' && ehDev(autor.id) ? 'developer' : badgeAtiva(visual));
  const definicao = visual.definicoes.find(b => b.id === badge);

  let urlMidia = null;
  if (message.attachments && message.attachments.size > 0) {
    urlMidia = message.attachments.first().url;
  }
  if (!urlMidia) {
    const figurinhas = message.stickers;
    const figurinha = Array.isArray(figurinhas) ? figurinhas[0] : (figurinhas && figurinhas.first ? figurinhas.first() : null);
    if (figurinha && figurinha.url && !/\.json(\?|$)/i.test(figurinha.url)) {
      urlMidia = urlDaFigurinha(figurinha.url);
    }
  }

  const rotuloBadge = definicao?.nome || ROTULO_BADGE[badge] || null;
  const iconeServidor = !config || config.mostrarIcone !== false ? obterIconeServidor(g) : null;
  const rotuloOrigem = ROTULO_PLATAFORMA[plataforma] || plataforma;
  const authorText = nomeAutor({ nickname, username, rotuloBadge, rotuloOrigem });
  let corEmbed = corDaBadge(visual) ?? servidor?.cor ?? 0x0B0B0B;
  if (autor.id === DONO_ID) corEmbed = 0xC0B29D;
  else if (autor.id === MUBI_ID) corEmbed = COR_EMBED_MUBI;
  corEmbed = usuario?.cores?.[plataforma] ?? corEmbed;
  const perfilUrl = urlDoPerfil(plataforma, autor.id);
  const avatarUrl = autor.displayAvatarURL ? autor.displayAvatarURL() : null;

  return {
    plataforma,
    ocultarServidor: false,
    ocultarPerfil: !!(config && config.ocultarPerfil),
    rotuloOrigem,
    guildId,
    nomeServidor: config?.ocultarServidor ? 'Recurso indisponível' : nomeServidor,
    urlMidia,
    nickname,
    username,
    discriminator: autor.discriminator,
    logos: logos?.[plataforma],
    rotuloBadge, iconeBadge: definicao?.icone, emojisBadge: definicao?.emojis,
    iconeServidor: config?.ocultarServidor ? null : iconeServidor,
    authorText,
    corEmbed,
    perfilUrl,
    avatarUrl
  };
}

function montarRodape(info) {
  const partes = [];
  const servidor = limparServidor(info.nomeServidor);
  if (!info.ocultarServidor && servidor) partes.push(servidor);
  if (!info.ocultarPerfil && info.perfilUrl) partes.push(`[Ver perfil](<${info.perfilUrl}>)`);
  if (!info.ocultarPerfil && info.perfilIndisponivel) partes.push(TEXTO_PERFIL_INDISPONIVEL);
  return partes.length ? `-# ${partes.join(' · ')}` : '';
}

function rodapeSeparado(anexos, opcoes = {}) {
  const emojis = anexos && anexos.emojis;
  return Boolean(anexos?.gifSo || opcoes.rotulo && emojis && !emojis.somente && emojis.depois.length > 0);
}

function montarConteudoWebhook(message, info, links = [], opcoes = {}) {
  const conteudo = opcoes.conteudo === undefined ? message.content : opcoes.conteudo;
  const rodape = montarRodape(info);
  const texto = [conteudo || '', ...links].filter(Boolean).join('\n');
  const limite = CONTEUDO_MAX - rodape.length - RESERVA_MENCAO;
  const corpo = texto.length > limite ? `${texto.slice(0, limite - 1)}…` : texto;
  return [corpo, rodape].filter(Boolean).join('\n');
}

function montarPayloadWebhook(message, info, anexos = { arquivos: [], links: [], emojis: null }, opcoes = {}) {
  const infoPrincipal = rodapeSeparado(anexos, opcoes) ? semInfoDoServidor(info) : info;
  const payload = {
    username: nomeAutor(info, NOME_WEBHOOK_MAX),
    content: montarConteudoWebhook(message, infoPrincipal, anexos.links, {
      ...opcoes, conteudo: textoWebhook(separarGif(message, opcoes.conteudo ?? message.content, anexos, null).conteudo, anexos)
    }),
    allowedMentions: { parse: [] }
  };
  if (anexos.imagemGif) {
    payload.content = payload.content.replace(anexos.imagemGif, '').trim();
    payload.embeds = [{ image: { url: anexos.imagemGif } }];
  }
  if (info.avatarUrl) payload.avatarUrl = info.avatarUrl;
  const emojis = opcoes.rotulo && anexos.emojis && anexos.emojis.somente ? anexos.emojis.antes : [];
  const arquivos = [...anexos.arquivos, ...emojis];
  if (arquivos.length > 0) payload.files = arquivos;
  return payload;
}

function montarCorpoEdicaoWebhook(message, info, opcoes = {}) {
  return {
    content: montarConteudoWebhook(message, info, [], opcoes),
    allowedMentions: { parse: [] }
  };
}

function montarEmbedGlobal(message, info, opcoes = {}) {
  const embed = new EmbedBuilder().setColor(info.corEmbed).setDescription(descricaoFluxer(message, info, opcoes));
  if (info.avatarUrl) embed.setThumbnail(info.avatarUrl);
  return embed;
}

function semInfoDoServidor(info) {
  return { ...info, ocultarServidor: true, ocultarPerfil: true };
}

module.exports = {
  infoMensagem,
  semInfoDoServidor,
  montarEmbedGlobal,
  montarPayloadWebhook,
  montarRodape,
  rodapeSeparado,
  montarCorpoEdicaoWebhook,
  obterIconeServidor,
  urlDoPerfil,
  infoParaDestinoDiscord
};
