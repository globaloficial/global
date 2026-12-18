const { Schema, model } = require('mongoose');

const painelSchema = new Schema({
  messageId: { type: String, required: true, unique: true },
  guildId: { type: String, required: true },
  ponteId: { type: String, default: null },
  userId: { type: String, required: true },
  tipo: { type: String, enum: ['config', 'automod', 'configimagem', 'automodimagem', 'listaponte'], required: true },
  criadoEm: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 7 }
});

module.exports = model('Painel', painelSchema);
