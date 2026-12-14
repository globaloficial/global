const MensagemGlobal = require('../models/MensagemGlobal');
const ReacaoGlobal = require('../models/ReacaoGlobal');
const { obterPlataforma } = require('../plataformas');
const { bloqueioAtivo } = require('./entrega/fila');
const { tratarReacaoBloqueada } = require('./cooldownReenvio');
const { tratarReacaoEnquete, tratarRemocaoEnquete } = require('./enquete');
const { log, errMsg } = require('../util/logger');
const { logRateLimit } = require('../util/ratelimit');
const { desreagir } = require('../util/reacoes');

const EMOJI_UNICODE = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]️?⃣)/u;
const LOTE = 5;

function emojiUnicode(emoji) {
  if (!emoji) return null;
  if (typeof emoji === 'string') return EMOJI_UNICODE.test(emoji) ? emoji : null;
  if (emoji.id) return null;
  return emoji.name && EMOJI_UNICODE.test(emoji.name) ? emoji.name : null;
}

function chaveDoEmoji(unicode) {
  return unicode.replace(/️/g, '');
}

function variantesDoEmoji(unicode) {
  const chave = chaveDoEmoji(unicode);
  return [chave, `${chave}️`];
}

function comEspelho(idsDoGrupo, registros) {
  const origens = new Set(registros.map((r) => r.msgId || null));
  if (origens.size === 0) return new Set();
  if (origens.size === 1) {
    const [unica] = origens;
    return new Set(idsDoGrupo.filter((id) => id !== unica));
  }
  return new Set(idsDoGrupo);
}

function diferenca(a, b) {
  return [...a].filter((id) => !b.has(id));
}

async function reagirNaCopia(linha, emoji) {
  const adaptador = obterPlataforma(linha.plataforma);
  if (!adaptador || !adaptador.buscarMensagem) return false;
  try {
    const mensagem = await adaptador.buscarMensagem(linha.canalId, linha.msgId);
    await mensagem.react(emoji);
    return true;
  } catch (e) {
    logRateLimit(e, `reação espelhada msg ${linha.msgId}`);
    log.warn('REACAO', `Não consegui reagir em ${linha.msgId}: ${errMsg(e)}`);
    return false;
  }
}

async function tirarReacaoDaCopia(linha, emoji) {
  const adaptador = obterPlataforma(linha.plataforma);
  if (!adaptador || !adaptador.buscarMensagem) return false;
  try {
    const mensagem = await adaptador.buscarMensagem(linha.canalId, linha.msgId);
    return await desreagir(mensagem, emoji);
  } catch (e) {
    logRateLimit(e, `remoção de reação espelhada msg ${linha.msgId}`);
    log.warn('REACAO', `Não consegui tirar a reação de ${linha.msgId}: ${errMsg(e)}`);
    return false;
  }
}

async function aplicarEmLotes(linhas, funcao) {
  for (let i = 0; i < linhas.length; i += LOTE) {
    await Promise.allSettled(linhas.slice(i, i + LOTE).map(funcao));
  }
}

async function linhasDoGrupo(grupoId) {
  return MensagemGlobal.find({ grupoId }).lean();
}

async function espelharReacao({ msgId, emoji, emojiId = null, usuarioId, plataforma, bot }) {
  if (bot) return 0;
  if (await tratarReacaoBloqueada({ msgId, emoji, emojiId, usuarioId, plataforma })) return 0;
  if (await tratarReacaoEnquete({ msgId, emoji, emojiId, usuarioId, plataforma })) return 0;

  const unicode = emojiUnicode(emoji);
  if (!unicode || !usuarioId) return 0;
  const origem = await MensagemGlobal.findOne({ msgId: String(msgId) }).lean();
  if (!origem) return 0;

  const chave = chaveDoEmoji(unicode);
  const registros = await ReacaoGlobal.find({ grupoId: origem.grupoId, emoji: { $in: variantesDoEmoji(unicode) } }).lean();
  const dele = String(usuarioId);
  const outrosRegistros = registros.filter((r) => r.usuarioId !== dele);
  await ReacaoGlobal.updateOne(
    { grupoId: origem.grupoId, usuarioId: dele, emoji: chave },
    { $set: { msgId: String(msgId), plataforma: plataforma || 'fluxer' }, $setOnInsert: { criadoEm: new Date() } },
    { upsert: true }
  );
  if (registros.some((r) => r.usuarioId === dele && r.emoji !== chave)) {
    await ReacaoGlobal.deleteMany({ grupoId: origem.grupoId, usuarioId: dele, emoji: `${chave}️` });
  }

  if (bloqueioAtivo()) return 0;

  const linhas = await linhasDoGrupo(origem.grupoId);
  const ids = linhas.map((l) => l.msgId);
  const antes = comEspelho(ids, registros);
  const depois = comEspelho(ids, [...outrosRegistros, { msgId: String(msgId) }]);
  const faltando = new Set(diferenca(depois, antes));
  const alvos = linhas.filter((l) => faltando.has(l.msgId));
  await aplicarEmLotes(alvos, (l) => reagirNaCopia(l, unicode));
  return alvos.length;
}

async function removerReacao({ msgId, emoji, emojiId = null, usuarioId, plataforma }) {
  if (usuarioId && await tratarRemocaoEnquete({ msgId, emoji, emojiId, usuarioId, plataforma })) return;
  const unicode = emojiUnicode(emoji);
  if (!unicode || !usuarioId) return;
  const origem = await MensagemGlobal.findOne({ msgId: String(msgId) }).lean();
  if (!origem) return;

  const dele = String(usuarioId);
  const variantes = variantesDoEmoji(unicode);
  const registros = await ReacaoGlobal.find({ grupoId: origem.grupoId, emoji: { $in: variantes } }).lean();
  const restantes = registros.filter((r) => r.usuarioId !== dele);
  const tinhaRegistro = restantes.length !== registros.length;
  await ReacaoGlobal.deleteMany({ grupoId: origem.grupoId, usuarioId: dele, emoji: { $in: variantes } });

  if (bloqueioAtivo()) return;
  if (restantes.length > 0) {
    const linhas = await linhasDoGrupo(origem.grupoId);
    const ids = linhas.map((l) => l.msgId);
    const sobraram = comEspelho(ids, restantes);
    const tirar = new Set(diferenca(comEspelho(ids, registros), sobraram));
    await aplicarEmLotes(linhas.filter((l) => tirar.has(l.msgId)), (l) => tirarReacaoDaCopia(l, unicode));
    return;
  }

  const linhas = await linhasDoGrupo(origem.grupoId);
  const ids = linhas.map((l) => l.msgId);
  const espelhadas = tinhaRegistro ? comEspelho(ids, registros) : new Set(ids.filter((id) => id !== String(msgId)));
  await aplicarEmLotes(linhas.filter((l) => espelhadas.has(l.msgId)), (l) => tirarReacaoDaCopia(l, unicode));
}

module.exports = { espelharReacao, removerReacao, emojiUnicode };
