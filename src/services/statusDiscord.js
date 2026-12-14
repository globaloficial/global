const { ActivityType } = require('discord.js');
const { discordClient } = require('../lib/discordClient');
const { log } = require('../util/logger');
const { contarComunidades, textoComunidades } = require('./comunidades');

const INTERVALO_MS = 30_000;

const STATUS_ROTATIVOS = [
  async () => 'Globalmente conversando',
  async () => textoComunidades((await contarComunidades()).discord, ' no Discord'),
  async () => textoComunidades((await contarComunidades()).total, ' no total'),
  async () => '@global | g.ajuda'
];

let intervalo = null;

function iniciarStatusDiscord() {
  let indice = 0;
  const atualizar = async () => {
    try {
      const texto = await STATUS_ROTATIVOS[indice % STATUS_ROTATIVOS.length]();
      indice++;
      discordClient.user.setPresence({
        status: 'online',
        activities: [{ name: texto, state: texto, type: ActivityType.Custom }]
      });
    } catch (e) {
      log.error('STATUS', 'Erro ao atualizar presença do Discord', e);
    }
  };

  atualizar();
  if (intervalo) clearInterval(intervalo);
  intervalo = setInterval(atualizar, INTERVALO_MS);
}

module.exports = { iniciarStatusDiscord };
