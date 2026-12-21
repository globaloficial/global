const { Schema, model } = require('mongoose');

const servidor = new Schema({
  chave: { type: String, required: true },
  plataforma: { type: String, enum: ['discord', 'fluxer'], required: true },
  guildId: String, canalId: String, nome: String, iconeUrl: String,
  mensagemId: String, imagemId: String, pagina: Number
}, { _id: false });

const schema = new Schema({
  codigo: { type: String, required: true, unique: true },
  inicio: Number, vaziaDesde: Number, pausada: Boolean,
  dono: { id: String, guildId: String, plataforma: String, nome: String, avatarUrl: String },
  volume: { type: Number, min: 1, max: 100 },
  musica: { type: Number, min: 1, max: 100 },
  botMusica: String, bloqueados: [String], servidores: [servidor],
  permissoes: [{ _id: false, pessoa: String, data: Number, destinos: [String] }]
}, { versionKey: false });

schema.index({ 'servidores.chave': 1 }, { unique: true });
module.exports = model('Call', schema);
