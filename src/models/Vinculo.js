const { Schema, model } = require('mongoose');

const conta = new Schema({
  id: { type: String, required: true, immutable: true },
  nome: { type: String, required: true }
}, { _id: false });

const esquema = new Schema({
  fluxer: { type: conta, required: true },
  discord: { type: conta, required: true },
  ordem: [String],
  destaque: String
}, { timestamps: true });

esquema.index({ 'fluxer.id': 1 }, { unique: true });
esquema.index({ 'discord.id': 1 }, { unique: true });

module.exports = model('Vinculo', esquema);
