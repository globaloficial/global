const { atualizar, reagir } = require('../../services/controlePainel');
const { reacaoStoat } = require('../../services/comunidadesPonte');
const Painel = require('../../models/Painel');
const { alterarPainelPorChave, arquivoDoPainel } = require('../../services/paineis');
const { log, errMsg } = require('../../util/logger');
const api = require('./api');
const dados = require('./dados');
const { IDS } = require('./emojis');
const { guildCompat, podeGerenciar } = require('./compat');

const EMOJI_DA_CHAVE = {
  modo: 'chat1fill',
  icone: 'imagecirclefill1',
  info: 'information2fill',
  recebidas: 'infocardfill1',
  palavroes: 'chatprivatefill',
  links: 'linkm'
};

const CHAVE_DO_EMOJI = {
  [IDS.imagefill]: 'icone',
  [IDS.windowfill]: 'recebidas',
  [IDS.externallinkfill]: 'links',
  ...Object.fromEntries(Object.entries(EMOJI_DA_CHAVE).map(([chave, nome]) => [IDS[nome], chave]))
};

async function publicarPainel(canalId, id, tipo, config, servidor, ponteId) {
  const enviar = (embeds) => id ? api.editarMensagem(canalId, id, { embeds }) : api.enviarMensagem(canalId, { embeds });
  const arquivo = await arquivoDoPainel(tipo, config, 'stoat', servidor, ponteId);
  const media = await api.enviarArquivo(arquivo.data, arquivo.name);
  if (!media) throw new Error('Imagem indisponível');
  return enviar([{ media }]);
}

async function abrirPainelStoat(message, tipo, config, chaves, guildId, ponteId = null) {
  const painel = await publicarPainel(message.channelId, null, tipo, config, message.guild, ponteId);
  const messageId = String(painel._id);
  try {
    await Painel.updateOne({ messageId }, {
      $set: { guildId: String(guildId), ponteId, userId: String(message.author.id), tipo }
    }, { upsert: true });
  } catch (e) {
    await api.apagarMensagem(message.channelId, messageId).catch(() => {});
    throw e;
  }
  await reagir('stoat', message.channelId, messageId, chaves,
    (chave) => api.reagirMensagem(message.channelId, messageId, IDS[EMOJI_DA_CHAVE[chave]]));
  return true;
}

async function tratarReacaoPainelStoat(evento) {
  if (await reacaoStoat(evento)) return true;
  const chave = CHAVE_DO_EMOJI[evento.emoji_id];
  if (!chave || evento.user_id === dados.meuId()) return false;

  const painel = await Painel.findOne({ messageId: String(evento.id) }).lean();
  if (!painel || painel.userId !== String(evento.user_id)) return false;

  const servidor = await dados.obterServidor(painel.guildId).catch(() => null);
  if (!(await podeGerenciar(servidor, evento.user_id))) return false;

  return atualizar(painel.guildId, painel.ponteId, () => alterar(evento, painel, chave, servidor));
}

async function alterar(evento, painel, chave, servidor) {
  const resultado = await alterarPainelPorChave(painel.tipo, chave, painel.guildId, painel.ponteId || null);
  if (!resultado) return false;

  try {
    await api.requisitar(
      'DELETE',
      `/channels/${evento.channel_id}/messages/${evento.id}/reactions/${encodeURIComponent(evento.emoji_id)}?user_id=${encodeURIComponent(evento.user_id)}`
    );
  } catch (e) {
    log.warn('PAINEL', `Não consegui remover a reação do painel ${evento.id}: ${errMsg(e)}`);
  }

  await publicarPainel(evento.channel_id, evento.id, painel.tipo, resultado, guildCompat(servidor), painel.ponteId);
  log.ok('PAINEL', `${painel.tipo} alterado por ${evento.user_id} no servidor ${painel.guildId}`);
  return true;
}

module.exports = { abrirPainelStoat, tratarReacaoPainelStoat };
