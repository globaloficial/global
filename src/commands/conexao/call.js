const { comando } = require('../../services/call/comandos');

module.exports = {
  name: 'call',
  description: 'Crie e gerencie salas de voz entre o Discord e o Fluxer.',
  execute: comando
};
