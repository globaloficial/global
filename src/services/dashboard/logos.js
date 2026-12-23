const Logo = require('../../models/LogoPlataforma');
const { validarEmojis } = require('../catalogoBadges');
const { ErroPainel } = require('./erros');

let cache;

async function carregar() {
  const logos = { discord: {}, fluxer: { discord: '<:fluxer:1585321879877714043>' }, stoat: {} };
  for (const { origem, discord, fluxer } of await Logo.find({}).lean()) {
    logos[origem] = { discord, fluxer };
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
