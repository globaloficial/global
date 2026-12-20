const { Schema, model } = require('mongoose');
const { RETENCAO_MENSAGENS_MS } = require('../config');

const schema = new Schema({
  _id: String,
  em: { type: Date, required: true, expires: RETENCAO_MENSAGENS_MS / 1000 },
  plataforma: String,
  texto: String,
  midias: [String],
  usuario: { id: String, nome: String, username: String, avatar: String, criado: Number },
  servidor: { id: String, nome: String, icone: String }
}, { versionKey: false });

schema.index({ em: -1, _id: -1 });

module.exports = model('MensagemPainel', schema);
