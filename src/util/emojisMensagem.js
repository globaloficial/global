const { converterConteudo } = require('./conversao');

function formato(emoji) {
  return {
    emoji,
    inicio: new RegExp(`^\\s*((?:${emoji.source}\\s*)+)`),
    fim: new RegExp(`((?:\\s*${emoji.source})+)\\s*$`)
  };
}

const PADRAO = formato(/<(a?):([\w~]+):(\d+)>/g);
const STOAT = formato(/:([0-9A-HJKMNP-TV-Z]{26}):/g);
const MAX_EMOJIS = 5;
const JANELA_FINAL = 600;
const PLATAFORMAS = new Set(['fluxer', 'discord', 'stoat']);

function listar(grupo, padrao) {
  return [...grupo.matchAll(padrao.emoji)].map(([, primeiro, nome, id]) => {
    if (padrao === STOAT) return { animado: false, nome: primeiro, id: primeiro };
    return { animado: primeiro === 'a', nome, id };
  });
}

function emojisDasPontas(message) {
  const bruto = String(message.contentBruto ?? message.content ?? '');
  const padrao = message.plataforma === 'stoat' ? STOAT : PADRAO;
  const inicio = bruto.match(padrao.inicio);
  const resto = inicio ? bruto.slice(inicio[0].length) : bruto;
  const fim = resto.slice(-JANELA_FINAL).match(padrao.fim);
  const antes = inicio ? listar(inicio[1], padrao).slice(0, MAX_EMOJIS) : [];
  const depois = fim ? listar(fim[1], padrao).slice(0, MAX_EMOJIS - antes.length) : [];
  return { antes, depois };
}

function removerDoTexto(texto, { antes, depois }) {
  let resultado = String(texto || '');
  for (const emoji of antes) {
    resultado = resultado.replace(new RegExp(`^\\s*(?:<a?:${emoji.nome}:\\d+>|:${emoji.nome}:)`), '');
  }
  for (const emoji of [...depois].reverse()) {
    resultado = resultado.replace(new RegExp(`(?:<a?:${emoji.nome}:\\d+>|:${emoji.nome}:)\\s*$`), '');
  }
  return resultado.trim();
}

function emojisEntrePlataformas(origem, destino) {
  return origem !== destino && PLATAFORMAS.has(origem) && PLATAFORMAS.has(destino);
}

function conteudoParaDestino(message, origem, destino) {
  if (!emojisEntrePlataformas(origem, destino)) return converterConteudo(message.content, origem, destino);
  const pontas = emojisDasPontas(message);
  if (pontas.antes.length + pontas.depois.length === 0) return converterConteudo(message.content, origem, destino);
  return converterConteudo(removerDoTexto(message.content, pontas), origem, destino);
}

module.exports = { emojisDasPontas, removerDoTexto, conteudoParaDestino, emojisEntrePlataformas };
