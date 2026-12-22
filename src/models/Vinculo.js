const { Schema, model } = require('mongoose');

const conta = new Schema({
  id: { type: String, required: true, immutable: true },
  nome: { type: String, required: true }
}, { _id: false });

const esquema = new Schema({
  fluxer: conta,
  discord: conta,
  stoat: conta,
  ordem: [String],
  destaque: String
}, { timestamps: true });

for (const rede of ['fluxer', 'discord', 'stoat']) {
  esquema.index({ [rede + '.id']: 1 }, { unique: true, sparse: true, name: 'conta_' + rede });
}

module.exports = model('Vinculo', esquema);
