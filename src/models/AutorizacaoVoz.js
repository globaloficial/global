const { Schema, model } = require('mongoose');

const schema = new Schema({
  _id: String,
  aviso: { type: String, required: true },
  data: { type: Date, required: true },
  mensagemId: { type: String, required: true }
}, { versionKey: false });

module.exports = model('AutorizacaoVoz', schema);
