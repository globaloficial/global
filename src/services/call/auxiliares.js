const { Client: Discord, GatewayIntentBits } = require('discord.js');
const { Client: Fluxer, Events } = require('@fluxerjs/core');
const { log } = require('../../util/logger');

const auxiliares = new Map();

function conta(local) {
  if (local.vozId) return auxiliares.get(local.plataforma + ':' + local.vozId);
  if (local.plataforma === 'discord') return require('../../lib/discordClient').discordClient;
  return require('../../lib/client').client;
}

function chavePersistida(local) {
  return local.vozId ? local.chave + ':' + local.vozId : local.chave;
}

function documento(dados) {
  return { ...dados, servidores: dados.servidores.map(s => ({ ...s, chave: chavePersistida(s) })) };
}

function restaurar(s) {
  const chave = s.plataforma + ':' + s.guildId;
  if (chavePersistida({ ...s, chave }) !== s.chave) throw new Error('Conta de voz inválida.');
  return { ...s, chave };
}

function reservar(local, chamadas) {
  const usados = chamadas.flatMap(c => c.dados.servidores.filter(s => s.chave === local.chave));
  if (usados.some(s => s.canalId === local.canalId)) return 'Este canal de voz já está em uma chamada.';
  if (!usados.some(s => !s.vozId)) return null;
  for (const [chave, bot] of auxiliares) {
    if (!chave.startsWith(local.plataforma + ':') || !bot.user || usados.some(s => s.vozId === bot.user.id)) continue;
    const guilds = bot.guilds.cache || bot.guilds;
    if (!guilds.has(local.guildId)) continue;
    local.vozId = bot.user.id;
    return null;
  }
  return local.plataforma === 'stoat' ? 'O Stoat aceita uma chamada por servidor.'
    : 'Outra call está ativa. É necessário um bot de voz auxiliar livre neste servidor.';
}

async function iniciarAuxiliares(salas) {
  const pendentes = [];
  const conhecidos = new Set([process.env.TOKEN, process.env.DISCORD_TOKEN]);
  for (const plataforma of ['discord', 'fluxer']) {
    const tokens = process.env['CALL_' + plataforma.toUpperCase() + '_TOKENS'] || '';
    for (const token of tokens.split(',').map(t => t.trim()).filter(Boolean).slice(0, 2)) {
      if (conhecidos.has(token)) continue;
      conhecidos.add(token);
      pendentes.push(iniciarConta(plataforma, token, salas));
    }
  }
  await Promise.all(pendentes);
}

async function iniciarConta(plataforma, token, salas) {
  const bot = plataforma === 'discord'
    ? new Discord({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] })
    : new Fluxer({});
  const falha = () => log.warn('CALL', 'Auxiliar de voz indisponível em ' + plataforma);
  if (bot instanceof Discord) bot.on('error', falha);
  if (bot instanceof Fluxer) {
    bot.on('error', falha);
    bot.on(Events.VoiceStateUpdate, dados => {
      if (!bot.user || dados.user_id !== bot.user.id) return;
      for (const sala of salas.values()) sala.voz.estadoFluxer(dados, bot.user.id);
    });
    bot.on(Events.VoiceServerUpdate, dados => {
      if (!bot.user) return;
      for (const sala of salas.values()) sala.voz.servidorFluxer(dados, bot.user.id);
    });
  }
  let timer;
  try {
    const pronto = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Tempo esgotado')), 30000);
      if (bot instanceof Fluxer) bot.once(Events.Ready, resolve);
      else bot.once('clientReady', resolve);
    });
    await Promise.all([pronto, bot.login(token)]);
    const id = bot.user?.id;
    if (!id || conta({ plataforma }).user?.id === id || auxiliares.has(plataforma + ':' + id)) throw new Error('Conta duplicada.');
    auxiliares.set(plataforma + ':' + id, bot);
  } catch {
    falha();
    await bot.destroy().catch(() => {});
  } finally { clearTimeout(timer); }
}

async function pararAuxiliares() {
  await Promise.allSettled([...auxiliares.values()].map(c => c.destroy()));
  auxiliares.clear();
}

module.exports = { conta, reservar, documento, restaurar, chavePersistida, iniciarAuxiliares, pararAuxiliares };
