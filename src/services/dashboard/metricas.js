const MensagemGlobal = require('../../models/MensagemGlobal');
const Total = require('../../models/TotalMensagens');
const { SOMENTE_ORIGEM } = require('../perfilDados');
const { pontesDoServidor } = require('../pontes');
const Guild = require('../../models/Guild');
const { inicioDoDia } = require('../estatisticas');

async function metricas(plataforma, guildId) {
  const dia = 86400000;
  const inicio = inicioDoDia() - 6 * dia;
  const [linhas, total, pontes, global] = await Promise.all([
    MensagemGlobal.aggregate([
      { $match: { guildId, plataforma, ...SOMENTE_ORIGEM, criadoEm: { $gte: inicio } } },
      { $group: { _id: { $floor: { $divide: [{ $subtract: ['$criadoEm', inicio] }, dia] } }, n: { $sum: 1 } } }
    ]),
    Total.findOne({ tipo: 'servidor', id: guildId, plataforma }).lean(),
    pontesDoServidor(guildId),
    Guild.countDocuments({ canalId: { $ne: null } })
  ]);
  const semana = Array.from({ length: 7 }, (_, i) => ({ dia: inicio + i * dia, mensagens: linhas.find(l => l._id === i)?.n || 0 }));
  const ativas = pontes.filter(p => p.participantes.filter(a => !a.pausado).length > 1 &&
    p.participantes.some(a => a.guildId === guildId && !a.pausado));
  return { semana, total: total?.mensagens || 0, servidores: global, pontes: ativas.length };
}

module.exports = { metricas };
