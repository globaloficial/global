const { Schema, model } = require('mongoose');

const servidor = new Schema({
  chave: { type: String, required: true },
  plataforma: { type: String, enum: ['discord', 'fluxer', 'stoat'], required: true },
  guildId: String, canalId: String, painelId: String, nome: String, iconeUrl: String,
  mensagemId: String, imagemId: String, pagina: Number
}, { _id: false });

const schema = new Schema({
  codigo: { type: String, required: true, unique: true },
  inicio: Number, vaziaDesde: Number, pausada: Boolean,
  dono: { id: String, guildId: String, plataforma: String, nome: String, avatarUrl: String },
  volume: { type: Number, min: 1, max: 100 },
  musica: { type: Number, min: 1, max: 100 },
  botsAtivos: { type: Boolean, default: true }, bloqueados: [String], servidores: [servidor]
}, { versionKey: false });

schema.index({ 'servidores.chave': 1 }, { unique: true });
module.exports = model('Call', schema);
