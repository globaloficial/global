const { converterConteudo } = require('./conversao');

const EMOJI = /<(a?):([\w~]+):(\d+)>/g;
const INICIO = /^\s*((?:<a?:[\w~]+:\d+>\s*)+)/;
const FIM = /((?:\s*<a?:[\w~]+:\d+>)+)\s*$/;
const MAX_EMOJIS = 5;
const JANELA_FINAL = 600;
const PLATAFORMAS = new Set(['fluxer', 'discord']);

function textoBruto(message) {
  const bruto = message.contentBruto === undefined || message.contentBruto === null ? message.content : message.contentBruto;
  return String(bruto || '');
}

function listar(grupo) {
  return [...grupo.matchAll(EMOJI)].map(([, animado, nome, id]) => ({ animado: animado === 'a', nome, id }));
}

function emojisDasPontas(message) {
  const bruto = textoBruto(message);
  const inicio = bruto.match(INICIO);
  const resto = inicio ? bruto.slice(inicio[0].length) : bruto;
  const fim = resto.slice(-JANELA_FINAL).match(FIM);
  const antes = inicio ? listar(inicio[1]).slice(0, MAX_EMOJIS) : [];
  const depois = fim ? listar(fim[1]).slice(0, MAX_EMOJIS - antes.length) : [];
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
