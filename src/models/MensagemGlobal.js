const { Schema, model } = require('mongoose');

const mensagemGlobalSchema = new Schema({
  grupoId: { type: String, required: true },
  guildId: { type: String, required: true },
  plataforma: { type: String, default: 'fluxer' },
  canalPaiId: { type: String, default: null },
  canalId: { type: String, required: true },
  msgId: { type: String, required: true, unique: true },
  autorId: { type: String, required: true },
  anexosExtras: { type: [String], default: undefined },
  webhookId: { type: String, default: null },
  ponteId: { type: String, default: null },
  criadoEm: { type: Number, required: true, default: () => Date.now() }
});

mensagemGlobalSchema.index({ anexosExtras: 1 }, { sparse: true });
mensagemGlobalSchema.index({ grupoId: 1, guildId: 1 });
mensagemGlobalSchema.index({ criadoEm: 1 });
mensagemGlobalSchema.index({ autorId: 1, criadoEm: 1 });

module.exports = model('MensagemGlobal', mensagemGlobalSchema);
