const MensagemGlobal = require('../models/MensagemGlobal');
const TotalMensagens = require('../models/TotalMensagens');
const { RETENCAO_MENSAGENS_MS } = require('../config');

const SOMENTE_ORIGEM = { $expr: { $eq: ['$msgId', '$grupoId'] } };

async function totalMensagens(userId, plataforma = 'fluxer') {
  const total = await TotalMensagens.findOne({ tipo: 'usuario', id: String(userId), plataforma }).lean();
  return total?.mensagens ?? 0;
}

async function servidorMaisAtivo(userId, plataforma = 'fluxer') {
  const [topo] = await MensagemGlobal.aggregate([
    { $match: { autorId: String(userId), plataforma, criadoEm: { $gte: Date.now() - RETENCAO_MENSAGENS_MS }, ...SOMENTE_ORIGEM } },
    { $group: { _id: '$guildId', total: { $sum: 1 } } },
    { $sort: { total: -1, _id: 1 } },
    { $limit: 1 }
  ]);
  return topo ? { guildId: topo._id, total: topo.total } : null;
}

module.exports = { SOMENTE_ORIGEM, totalMensagens, servidorMaisAtivo };
