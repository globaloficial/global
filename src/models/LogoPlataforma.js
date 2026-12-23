const { Schema, model } = require('mongoose');

module.exports = model('LogoPlataforma', new Schema({
  origem: { type: String, required: true, unique: true, enum: ['discord', 'fluxer', 'stoat'] },
  discord: String,
  fluxer: String
}));
