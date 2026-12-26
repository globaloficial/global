const { Schema, model } = require('mongoose');

const participanteSchema = new Schema(
  {
    guildId: { type: String, required: true },
    plataforma: { type: String, enum: ['fluxer', 'discord', 'stoat'], default: 'fluxer' },
    canalPaiId: { type: String, default: null },
    canalId: { type: String, required: true },
    nomeServidor: { type: String, default: null },
    webhookId: { type: String, default: null },
    webhookToken: { type: String, default: null },
    webhookCanalId: { type: String, default: null },
    filtros: Object,
    pausado: { type: Boolean, default: false },
    modoEnvio: { type: String, enum: ['embed', 'webhook'], default: null },
    ocultarServidor: { type: Boolean, default: false },
    ocultarPerfil: { type: Boolean, default: false },
    ocultarInfoRecebida: { type: Boolean, default: false },
    mostrarIcone: { type: Boolean, default: false },
    entrouEm: { type: Number, default: () => Date.now() }
  },
  { _id: false }
);

const ponteSchema = new Schema({
  codigo: { type: String, required: true, unique: true },
  nome: { type: String, default: null },
  gestao: Object,
  filtros: Object,
  layout: { type: Object, default: null },
  donoId: { type: String, required: true },
  donoGuildId: { type: String, required: true },
  participantes: { type: [participanteSchema], default: [] },
  criadoEm: { type: Number, default: () => Date.now() }
});

module.exports = model('Ponte', ponteSchema);
