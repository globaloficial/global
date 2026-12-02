const { Schema, model } = require('mongoose');

const votoEnqueteSchema = new Schema({
  enqueteId: { type: String, required: true, index: true },
  plataforma: { type: String, default: 'fluxer' },
  usuarioId: { type: String, required: true },
  opcao: { type: Number, required: true },
  nome: { type: String, default: null },
  avatar: { type: String, default: null },
  criadoEm: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 }
});

votoEnqueteSchema.index({ enqueteId: 1, plataforma: 1, usuarioId: 1, opcao: 1 }, { unique: true });

module.exports = model('VotoEnquete', votoEnqueteSchema);
