const { client } = require('../../lib/client');
const { discordClient } = require('../../lib/discordClient');
const { EMOJI } = require('../../util/respostas');

async function medirApi(plataforma) {
  const discord = plataforma === 'discord';
  const inicio = Date.now();
  try {
    if (plataforma === 'stoat') await require('../../plataformas/stoat/api').euMesmo();
    else if (discord) await discordClient.rest.get('/users/@me');
    else await client.rest.get('/users/@me');
    return Math.max(0, Date.now() - inicio);
  } catch (_) {
    return null;
  }
}

function medirGateway(plataforma) {
  const discord = plataforma === 'discord';
  if (plataforma === 'stoat') return require('../../plataformas/stoat/gateway').medirLatencia();
  try {
    const ping = discord ? discordClient.ws.ping : client.ws.ping;
    return Number.isFinite(ping) && ping >= 0 ? ping : null;
  } catch (_) {
    return null;
  }
}

function latencia(ms) {
  return ms === null ? 'está indisponível' : 'é de ' + Math.round(ms) + '`ms`';
}

module.exports = {
  name: 'ping',
  aliases: [],
  description: 'Mostra a latência do Global e da API.',

  async execute(message) {
    const plataforma = message.plataforma || 'fluxer';
    const api = await medirApi(plataforma);
    const gateway = medirGateway(plataforma);

    await message.reply(`${EMOJI.pingue} **Pong!** A minha latência ${latencia(gateway)}\n-# A latência da minha API ${latencia(api)}`);
  }
};
