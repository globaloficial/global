const { Schema, model } = require('mongoose');

const copiaSchema = new Schema(
  {
    plataforma: { type: String, enum: ['fluxer', 'discord', 'stoat'], default: 'fluxer' },
    guildId: { type: String, required: true },
    canalId: { type: String, required: true },
    msgId: { type: String, required: true }
  },
  { _id: false }
);

const enqueteSchema = new Schema({
  titulo: { type: String, required: true },
  multipla: { type: Boolean, default: false },
  opcoes: { type: [String], required: true },
  terminaEm: { type: Date, required: true, index: true },
  encerrada: { type: Boolean, default: false },
  criador: {
    plataforma: { type: String, default: 'fluxer' },
    id: { type: String, required: true },
    nome: { type: String, default: null }
  },
  ultimoVoto: {
    type: new Schema(
      {
        plataforma: String,
        usuarioId: String,
        nome: String,
        avatar: { type: String, default: null },
        opcao: Number
      },
      { _id: false }
    ),
    default: null
  },
  copias: { type: [copiaSchema], default: [] },
  criadoEm: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 }
});

enqueteSchema.index({ 'copias.msgId': 1 });

module.exports = model('Enquete', enqueteSchema);
