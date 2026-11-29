const { Schema, model } = require('mongoose');

const atualizacaoSchema = new Schema({
  numero: { type: Number, required: true, unique: true },
  titulo: { type: String, required: true },
  descricao: { type: String, default: '' },
  conteudo: { type: String, default: '' },
  tag: { type: String, default: 'novidade' },
  data: { type: Date, default: Date.now },
  publicado: { type: Boolean, default: true },
  imagemTipo: { type: String, default: null },
  imagemDados: { type: Buffer, default: null },
  imagemVersao: { type: Number, default: 0 }
}, { timestamps: true });

atualizacaoSchema.index({ publicado: 1, data: -1 });

module.exports = model('Atualizacao', atualizacaoSchema);
