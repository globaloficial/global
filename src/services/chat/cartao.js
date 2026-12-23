const { tituloEmbed } = require('../dashboard/layout');
const { badges } = require('../../util/emojis');
const { trocarEmojis } = require('../../plataformas/discord/emojis');
const { FLAG_COMPONENTES_V2, container, separador } = require('../../plataformas/discord/componentes');
const { descricaoEmbed, nomeServidor } = require('./midia');

function cabecalho(info, rede) {
  const titulo = tituloEmbed({ ...info, modeloAutor: '$nickname ($username)' }, 180)
    .replace(/([\\*_~`|[\]])/g, '\\$1');
  const logo = info.logos?.[rede];
  const base = badges[info.iconeBadge] || '';
  const badge = info.emojisBadge?.[rede] || (rede === 'discord' ? trocarEmojis(base) : base);
  return ['###', titulo, logo || info.rotuloOrigem, badge || info.rotuloBadge].filter(Boolean).join(' ');
}

function linhas(message, info, opcoes, rede) {
  const titulo = cabecalho(info, rede);
  const servidor = info.ocultarServidor ? 'Recurso indisponível' : nomeServidor(info.nomeServidor);
  const perfil = !info.ocultarPerfil && info.perfilUrl ? '[Ver perfil](<' + info.perfilUrl + '>)' : '';
  const rodape = [servidor, perfil].filter(Boolean).join(' · ');
  const texto = descricaoEmbed(message, opcoes?.conteudo);
  const limite = 3930 - titulo.length - rodape.length;
  const corpo = texto.length > limite ? texto.slice(0, limite - 1).replace(/[\uD800-\uDBFF]$/, '') + '…' : texto;
  return [titulo, corpo, rodape && '-# ' + rodape].filter(Boolean);
}

function cartaoDiscord(message, info, opcoes, mencao) {
  const textos = linhas(message, info, opcoes, 'discord').map(content => ({ type: 10, content }));
  const itens = info.avatarUrl ? [{
    type: 9, components: textos, accessory: { type: 11, media: { url: info.avatarUrl } }
  }] : textos;
  const components = [...(mencao ? [{ type: 10, content: mencao }] : []), container(itens, info.corEmbed ?? null), separador()];
  return { components, flags: FLAG_COMPONENTES_V2 };
}

function descricaoFluxer(message, info, opcoes) {
  return linhas(message, info, opcoes, 'fluxer').join('\n');
}

module.exports = { cartaoDiscord, descricaoFluxer };
