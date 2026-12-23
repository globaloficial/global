const Logo = require('../../models/LogoPlataforma');
const { validarEmojis } = require('../catalogoBadges');
const { ErroPainel } = require('./erros');

let cache;

async function carregar() {
  const logos = {
    discord: { discord: '<:discord:1585336526932279397>', fluxer: '<:discord:1585336173188882436>' },
    fluxer: { discord: '<:fluxer:1585336528765456516>', fluxer: '<:fluxer:1585336173188882437>' },
    stoat: { discord: '<:stoat:1585336536839364771>', fluxer: '<:stoat:1585336173188882441>' }
  };
  for (const { origem, discord, fluxer } of await Logo.find({}).lean()) {
    if (discord) logos[origem].discord = discord;
    if (fluxer) logos[origem].fluxer = fluxer;
  }
  return logos;
}

function logosAtuais() {
  if (!cache || cache.ate < Date.now()) {
    const atual = { ate: Date.now() + 60000, dados: carregar() };
    cache = atual;
    atual.dados.catch(() => { if (cache === atual) cache = null; });
  }
  return cache.dados;
}

async function gerenciar(usuario, metodo, origem, corpo) {
  if (!usuario.administrador) throw new ErroPainel(403, 'Apenas administradores do Global podem configurar os logos.');
  if (metodo === 'PATCH') {
    if (!['discord', 'fluxer', 'stoat'].includes(origem)) throw new ErroPainel(400, 'Plataforma inválida.');
    const { discord, fluxer } = validarEmojis(corpo);
    await Logo.updateOne({ origem }, { $set: { discord: discord || '', fluxer: fluxer || '' } }, { upsert: true });
    cache = null;
  }
  return { logos: await logosAtuais() };
}

module.exports = { logosAtuais, gerenciar };
