const { Schema, model } = require('mongoose');
const { invalidarDestinos } = require('../lib/cacheDestinos');

const guildSchema = new Schema(
  {
    guildId: { type: String, required: true, unique: true },
    plataforma: { type: String, enum: ['fluxer', 'discord', 'stoat', null], default: null },
    layout: { type: Object, default: null },
    canalPaiId: { type: String, default: null },
    canalId: { type: String, default: null },
    pausado: { type: Boolean, default: false },
    filtros: Object,
    filtrarPalavroes: { type: Boolean, default: false },
    filtrarLinks: { type: Boolean, default: false },
    cor: { type: Number, default: null },
    ocultarServidor: { type: Boolean, default: false },
    ocultarPerfil: { type: Boolean, default: false },
    ocultarInfoRecebida: { type: Boolean, default: false },
    mostrarIcone: { type: Boolean, default: false },
    webhookId: { type: String, default: null },
    webhookToken: { type: String, default: null, select: false },
    webhookCanalId: { type: String, default: null },
    modoEnvio: { type: String, enum: ['webhook', 'embed', null], default: null },
    configPainelMessageId: { type: String, default: null },
    configPainelUserId: { type: String, default: null }
  },
  { timestamps: true }
);

function atualizarDestinos() {
  invalidarDestinos();
}

guildSchema.post('updateOne', atualizarDestinos);
guildSchema.post('updateMany', atualizarDestinos);
guildSchema.post('findOneAndUpdate', atualizarDestinos);
guildSchema.post('findOneAndReplace', atualizarDestinos);
guildSchema.post('findOneAndDelete', atualizarDestinos);
guildSchema.post('deleteOne', atualizarDestinos);
guildSchema.post('deleteMany', atualizarDestinos);
guildSchema.post('replaceOne', atualizarDestinos);
guildSchema.post('save', atualizarDestinos);
guildSchema.post('insertMany', atualizarDestinos);

module.exports = model('Guild', guildSchema);
