const { iniciarFluxo } = require('../../services/enquete/fluxo');

module.exports = {
  name: 'enquete',
  aliases: ['poll'],
  description: 'Cria uma enquete e envia para todos os servidores conectados ao Global.',

  async execute(message) {
    await iniciarFluxo(message);
  }
};
