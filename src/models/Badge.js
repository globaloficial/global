const { Schema, model } = require('mongoose');

const esquema = new Schema({
  chave: { type: String, required: true, unique: true },
  nome: { type: String, required: true },
  indice: { type: String, required: true, unique: true },
  emojis: { discord: String, fluxer: String, stoat: String },
  imagem: { type: Buffer, select: false },
  versaoImagem: { type: String, index: true, sparse: true },
  icone: { type: String, required: true }
}, { timestamps: true });

module.exports = model('Badge', esquema);
