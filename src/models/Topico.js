const { Schema, model } = require('mongoose');

const topico = new Schema({
  grupoId: { type: String, required: true },
  plataforma: { type: String, required: true },
  guildId: { type: String, required: true },
  canalId: { type: String, required: true },
  canalPaiId: { type: String, required: true },
  nome: String,
  apelido: String,
  arquivado: Boolean,
  bloqueado: Boolean,
  ponteId: { type: String, default: null }
});

topico.index({ canalId: 1, plataforma: 1 }, { unique: true });
topico.index({ grupoId: 1, plataforma: 1, guildId: 1 }, { unique: true });
topico.index({ canalPaiId: 1 });
topico.index({ guildId: 1, ponteId: 1 });

module.exports = model('Topico', topico);
