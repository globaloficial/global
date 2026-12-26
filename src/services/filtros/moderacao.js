const { EMOJI } = require('../../util/respostas');
const { emojis } = require('../../util/emojis');
const Guild = require('../../models/Guild');
const { log, descreverContexto } = require('../../util/logger');
const { reagir } = require('../../util/reacoes');
const { logMensagemNaoEnviada } = require('../logsGlobal');
const { temLink } = require('./links');
const { acharPalavraProibida } = require('./palavras');

function analisarConteudo(texto) {
  if (!texto) return { palavra: null, link: false };
  return { texto: String(texto), cache: new Map(), palavra: acharPalavraProibida(texto), link: temLink(texto) };
}

async function configDaGuild(guildId) {
  const row = await Guild.findOne({ guildId: String(guildId) }).lean();
  return {
    filtros: row?.filtros,
    filtrarPalavroes: Boolean(row && row.filtrarPalavroes === true),
    filtrarLinks: !!(row && row.filtrarLinks)
  };
}


function motivoFiltroGuild(analise, cfg, contexto = null) {
  if (analise.texto) return require('./regras').detectar(analise, cfg, contexto);
  if (cfg.filtrarLinks && analise.link) return 'links não são permitidos neste servidor';
  if (cfg.filtrarPalavroes && analise.palavra) return 'sua mensagem contém uma palavra proibida';
  return null;
}

async function removerAviso(message, aviso) {
  if (typeof aviso?.delete === 'function') return aviso.delete();
  const msgId = aviso?._id || aviso?.id;
  if (!msgId) return;
  const { apagarCopia, plataformaDaMensagem } = require('../../plataformas');
  return apagarCopia({ plataforma: plataformaDaMensagem(message), canalId: message.channel.id, msgId }, new Map());
}

async function bloquearPorFiltro(message, motivo, { retransmitida = false } = {}) {
  log.warn('FILTRO', `${descreverContexto(message)} | ${motivo}`);
  logMensagemNaoEnviada(message, motivo);
  const apagou = await message.delete().then(() => true).catch(() => false);
  if (!apagou) await reagir(message, [emojis.error]);
  try {
    const texto = retransmitida ? 'sua mídia foi bloqueada' : 'sua mensagem não foi enviada';
    const aviso = await message.channel.send(`${EMOJI.erro} ${message.author}, ${texto}.\n-# Motivo: ${motivo}.`);
    setTimeout(() => {
      removerAviso(message, aviso).catch(e => log.error('FILTRO', 'Erro ao remover aviso', e));
    }, 6000).unref();
  } catch (e) {
    log.error('FILTRO', 'Erro ao avisar usuário', e);
  }
}

module.exports = { analisarConteudo, configDaGuild, motivoFiltroGuild, bloquearPorFiltro };
