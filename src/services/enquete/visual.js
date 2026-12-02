const { EmbedBuilder } = require('@fluxerjs/core');
const { textoDoBotParaDiscord } = require('../../util/conversao');
const { urlDoPerfil } = require('../chat/mensagem');
const { linkDaMensagem } = require('../../util/linkMensagem');
const { LETRAS, USUARIOS, TITULO, CORACAO, BARRA, emojiDaOpcao, IDS_DISCORD } = require('./emojis');

const COR = 0x0330EF;
const ROTULO_PLATAFORMA = { fluxer: 'Fluxer', discord: 'Discord', stoat: 'Stoat' };
const LIMITE_VOTANTES = 20;
const PERFIL_STOAT = 'https://stoat.chat';

function etiqueta(plataforma, destino) {
  return plataforma === destino ? '' : `[${ROTULO_PLATAFORMA[plataforma] || plataforma}] `;
}

function limpar(texto) {
  return String(texto || '').replace(/[*_~`|\\[\]<>]/g, '').replace(/@/g, '@​').replace(/\s+/g, ' ').trim();
}

function curto(texto, limite) {
  const valor = limpar(texto);
  return valor.length > limite ? `${valor.slice(0, limite - 3).trimEnd()}...` : valor;
}

function tituloCurto(texto) {
  const valor = limpar(texto);
  return valor.length > 20 ? `${valor.slice(0, 14).trimEnd()}...` : valor;
}

function urlDoPerfilOuStoat(plataforma, id) {
  return plataforma === 'stoat' ? PERFIL_STOAT : urlDoPerfil(plataforma, id);
}

function linkDaCopia(copia) {
  return linkDaMensagem(copia.plataforma, { guildId: copia.guildId, channel: { id: copia.canalId } }, copia.msgId);
}

function timestamp(terminaEm) {
  return Math.floor(new Date(terminaEm).getTime() / 1000);
}

function ranking(contagem) {
  return contagem
    .map((votos, indice) => ({ votos, indice }))
    .filter((o) => o.votos > 0)
    .sort((a, b) => b.votos - a.votos || a.indice - b.indice);
}

function textoDeVotos(votos, opcao) {
  const quem = votos === 1 ? 'pessoa votou' : 'pessoas votaram';
  return `*${votos} ${quem} em "${curto(opcao, 10)}"*`;
}

function montarEnquete({ enquete, contagem, plataforma, encerrada = false }) {
  const posicao = new Map(ranking(contagem).slice(0, 3).map((o, i) => [o.indice, i + 1]));
  const discord = plataforma === 'discord';
  const fim = timestamp(enquete.terminaEm);
  const nome = limpar(enquete.criador.nome) || 'Usuário';
  const titulo = limpar(enquete.titulo);

  const campos = enquete.opcoes.map((opcao, i) => ({
    name: `${emojiDaOpcao(i)} ${limpar(opcao)}${posicao.has(i) ? ` (#${posicao.get(i)})` : ''}`,
    value: textoDeVotos(contagem[i] || 0, opcao),
    inline: true
  }));

  let descricao;
  if (encerrada) descricao = '-# Enquete encerrada.';
  else if (discord) descricao = `-# ${BARRA} Clique nos botões abaixo para votar, clique em ${USUARIOS} para consultar as votações.\n-# Termina <t:${fim}:R>`;
  else descricao = `-# ${BARRA} Reaja as opções abaixo para votar, reaja em ${USUARIOS} para consultar as votações.`;

  const ultimo = enquete.ultimoVoto;
  const rodape = ultimo && enquete.opcoes[ultimo.opcao] !== undefined
    ? {
        text: `${etiqueta(ultimo.plataforma, plataforma)}${limpar(ultimo.nome) || 'Usuário'} escolheu a opção "${limpar(enquete.opcoes[ultimo.opcao])}"`,
        iconURL: ultimo.avatar || undefined
      }
    : null;

  let tituloFinal = `${TITULO} ${titulo}`;
  if (!discord) tituloFinal += encerrada ? ' (encerrada)' : ` (<t:${fim}:R>)`;

  return {
    color: COR,
    author: {
      name: `${etiqueta(enquete.criador.plataforma, plataforma)}${nome} iniciou uma enquete:`,
      url: urlDoPerfilOuStoat(enquete.criador.plataforma, enquete.criador.id) || undefined
    },
    title: tituloFinal,
    description: descricao,
    fields: campos,
    footer: rodape
  };
}

function montarVotantes({ enquete, votos, plataforma, copia }) {
  const discord = plataforma === 'discord';
  const link = linkDaCopia(copia);
  const cabecalho = `${USUARIOS} Votaram em: [${tituloCurto(enquete.titulo)}](${link})`;

  const exibidos = votos.slice(0, LIMITE_VOTANTES);
  const linhas = exibidos.map((v) => {
    const nome = limpar(v.nome) || 'Usuário';
    const url = urlDoPerfilOuStoat(v.plataforma, v.usuarioId);
    const pessoa = url ? `[${nome}](${url})` : nome;
    const opcao = limpar(enquete.opcoes[v.opcao]);
    return `- ${etiqueta(v.plataforma, plataforma)}${pessoa}: Votou em "${opcao}" (+1)`;
  });
  if (votos.length > exibidos.length) linhas.push(`-# e mais ${votos.length - exibidos.length} voto(s)`);
  if (linhas.length === 0) linhas.push('Ninguém votou ainda.');

  return {
    color: COR,
    title: discord ? null : cabecalho,
    description: discord ? `## ${cabecalho}\n${linhas.join('\n')}` : linhas.join('\n'),
    fields: []
  };
}

function montarResultado({ enquete, contagem, plataforma, copia }) {
  const link = linkDaCopia(copia);
  const nome = limpar(enquete.criador.nome) || 'Usuário';
  const lista = ranking(contagem);
  const podio = lista.slice(0, 3);
  const resto = lista.slice(3);

  const linhas = [];
  if (lista.length === 0) {
    linhas.push('Ninguém votou nessa enquete.');
  } else {
    podio.forEach((o, i) => {
      const votos = `([${o.votos} ${o.votos === 1 ? 'voto' : 'votos'}](${link}))`;
      const corpo = `#${i + 1} ${limpar(enquete.opcoes[o.indice])} ${votos}`;
      linhas.push(i === 0 ? `## ${CORACAO} ${corpo}` : `### ${corpo}`);
    });
  }

  if (resto.length === 1) {
    const o = resto[0];
    linhas.push(`> A outra opção titulada como: **${limpar(enquete.opcoes[o.indice])}** teve *(${o.votos} ${o.votos === 1 ? 'voto' : 'votos'})*`);
  } else if (resto.length > 1) {
    const iguais = resto.every((o) => o.votos === resto[0].votos);
    const nomes = resto.map((o) => `**${limpar(enquete.opcoes[o.indice])}**`);
    if (iguais) {
      linhas.push(`> As outras opções tituladas como: ${nomes.join(', ')} obtiveram *(${resto[0].votos} ${resto[0].votos === 1 ? 'voto' : 'votos'})* cada`);
    } else {
      const detalhes = resto.map((o) => `**${limpar(enquete.opcoes[o.indice])}** *(${o.votos})*`);
      linhas.push(`> As outras opções tituladas como: ${detalhes.join(', ')} obtiveram votos`);
    }
  }

  return {
    color: COR,
    author: {
      name: `${etiqueta(enquete.criador.plataforma, plataforma)}${nome} iniciou essa enquete`,
      url: urlDoPerfilOuStoat(enquete.criador.plataforma, enquete.criador.id) || undefined
    },
    title: `Resultado da Enquete: [${tituloCurto(enquete.titulo)}](${link})`,
    description: linhas.join('\n'),
    fields: []
  };
}

function botoesDiscord(enquete) {
  const botoes = enquete.opcoes.map((_, i) => ({
    type: 2,
    style: 2,
    custom_id: `enq|${enquete._id}|${i}`,
    emoji: { name: LETRAS[i], id: IDS_DISCORD[i] }
  }));
  const usuarios = { type: 2, style: 2, custom_id: `enq|${enquete._id}|u`, emoji: { name: USUARIOS } };
  const linhas = [];
  if (botoes.length + 1 <= 5) {
    linhas.push({ type: 1, components: [...botoes, usuarios] });
  } else {
    linhas.push({ type: 1, components: botoes });
    linhas.push({ type: 1, components: [usuarios] });
  }
  return linhas;
}

function paraFluxer(spec) {
  const embed = new EmbedBuilder().setColor(spec.color);
  if (spec.author) embed.setAuthor(/** @type {any} */ (spec.author.url ? { name: spec.author.name, url: spec.author.url } : { name: spec.author.name }));
  if (spec.title) embed.setTitle(spec.title);
  if (spec.description) embed.setDescription(spec.description);
  if (spec.fields && spec.fields.length) embed.addFields(...spec.fields);
  if (spec.footer) embed.setFooter(/** @type {any} */ (spec.footer.iconURL ? { text: spec.footer.text, iconURL: spec.footer.iconURL } : { text: spec.footer.text }));
  return embed;
}

function paraDiscord(spec) {
  const t = (texto) => textoDoBotParaDiscord(texto);
  const embed = { color: spec.color };
  if (spec.author) embed.author = { name: t(spec.author.name).slice(0, 256), ...(spec.author.url ? { url: spec.author.url } : {}) };
  if (spec.title) embed.title = t(spec.title).slice(0, 256);
  if (spec.description) embed.description = t(spec.description).slice(0, 4096);
  if (spec.fields && spec.fields.length) embed.fields = spec.fields.map((f) => ({ name: t(f.name).slice(0, 256), value: t(f.value).slice(0, 1024), inline: f.inline }));
  if (spec.footer) embed.footer = { text: t(spec.footer.text).slice(0, 2048), ...(spec.footer.iconURL ? { icon_url: spec.footer.iconURL } : {}) };
  return embed;
}

function paraStoat(spec) {
  const partes = [];
  if (spec.author) partes.push(spec.author.url ? `**[${spec.author.name}](${spec.author.url})**` : `**${spec.author.name}**`);
  if (spec.description) partes.push(spec.description);
  if (spec.fields && spec.fields.length) partes.push(spec.fields.map((f) => `${f.name} - ${f.value}`).join('\n'));
  const embed = { color: spec.color, description: partes.join('\n') };
  if (spec.title) embed.title = spec.title;
  if (spec.footer) embed.footer = { text: spec.footer.text };
  return embed;
}

module.exports = {
  COR,
  etiqueta,
  limpar,
  curto,
  tituloCurto,
  ranking,
  linkDaCopia,
  urlDoPerfilOuStoat,
  montarEnquete,
  montarVotantes,
  montarResultado,
  botoesDiscord,
  paraFluxer,
  paraDiscord,
  paraStoat
};
