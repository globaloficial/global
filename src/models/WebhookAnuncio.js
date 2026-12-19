const { Schema, model } = require('mongoose');

const esquema = new Schema({
  canalId: { type: String, required: true, unique: true },
  webhookId: { type: String, required: true },
  token: { type: String, required: true, select: false }
});

module.exports = model('WebhookAnuncio', esquema);
