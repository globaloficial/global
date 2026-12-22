const { comando } = require('../../services/call/comandos');

module.exports = {
  name: 'call',
  description: 'Crie e gerencie salas de voz entre Discord, Fluxer e Stoat.',
  execute: comando
};
