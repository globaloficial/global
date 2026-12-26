const { Schema, model } = require('mongoose');
const { RETENCAO_MENSAGENS_MS } = require('../config');
const schema = new Schema({
  escopo: String,
  origem: String,
  canal: String,
  sentido: String,
  texto: String,
  achados: [Object],
  em: { type: Date, expires: RETENCAO_MENSAGENS_MS / 1000 }
});
schema.index({ escopo: 1, em: -1 });
module.exports = model('RegistroFiltro', schema);
