const { abrirPainel } = require('../../services/call/comandos');

module.exports = {
  name: 'painel',
  description: 'Mostra o painel do seu canal de voz.',
  execute: abrirPainel
};
