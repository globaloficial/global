const Guild = require('../models/Guild');
const { configDoParticipante, definirConfigDoParticipante } = require('./pontes');

const CAMPOS_DA_PONTE = ['modoEnvio', 'ocultarServidor', 'ocultarPerfil', 'ocultarInfoRecebida', 'mostrarIcone'];

async function lerConfig(guildId, ponteId = null) {
  if (ponteId) return (await configDoParticipante(ponteId, guildId)) || {};
  return (await Guild.findOne({ guildId: String(guildId) }).lean()) || {};
}

async function gravarConfig(guildId, ponteId, campos) {
  if (ponteId) {
    const permitidos = Object.fromEntries(Object.entries(campos).filter(([chave]) => CAMPOS_DA_PONTE.includes(chave)));
    if (Object.keys(permitidos).length === 0) return false;
    return definirConfigDoParticipante(ponteId, guildId, permitidos);
  }
  await Guild.updateOne({ guildId: String(guildId) }, { $set: campos }, { upsert: true });
  return true;
}

module.exports = { lerConfig, gravarConfig };
