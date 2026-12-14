const Guild = require('../models/Guild');

async function contarComunidades() {
  const grupos = await Guild.aggregate([
    { $match: { canalId: { $ne: null } } },
    { $group: { _id: { $ifNull: ['$plataforma', 'fluxer'] }, total: { $sum: 1 } } }
  ]);
  const contagem = { fluxer: 0, discord: 0, stoat: 0 };
  for (const grupo of grupos) {
    if (grupo._id in contagem) contagem[grupo._id] += grupo.total;
  }
  return { ...contagem, total: contagem.fluxer + contagem.discord + contagem.stoat };
}

function textoComunidades(quantidade, sufixo = '') {
  return `Em ${quantidade} ${quantidade === 1 ? 'comunidade' : 'comunidades'}${sufixo}`;
}

module.exports = { contarComunidades, textoComunidades };
