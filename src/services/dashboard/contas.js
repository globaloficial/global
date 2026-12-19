const Vinculo = require('../../models/Vinculo');
const User = require('../../models/User');
const { ehDev } = require('../../config');
const { badgesDoUsuario } = require('../badges');
const { ErroPainel } = require('./erros');
const { azuis, originais, catalogo } = require('../catalogoBadges');

function ordenar(badges, ordem = []) {
  const lista = [...new Set([...ordem, ...originais, ...badges])].filter(b => badges.includes(b));
  return lista.sort((a, b) => Number(azuis.includes(b)) - Number(azuis.includes(a)));
}

function filtro(plataforma, id) {
  if (!['fluxer', 'discord'].includes(plataforma)) throw new ErroPainel(400, 'Plataforma inválida');
  return { [plataforma + '.id']: String(id) };
}

async function carregar(usuario) {
  const [conta, vinculo] = await Promise.all([
    User.findOne({ userId: usuario.id }).lean(),
    Vinculo.findOne(filtro(usuario.plataforma, usuario.id)).lean()
  ]);
  const ids = { [usuario.plataforma]: usuario.id };
  if (vinculo) Object.assign(ids, { fluxer: vinculo.fluxer.id, discord: vinculo.discord.id });
  const administrador = usuario.plataforma === 'fluxer' && ehDev(usuario.id);
  const equipe = administrador || usuario.equipe || (usuario.plataforma === 'fluxer' && conta?.staff === true);
  return { ...usuario, equipe, administrador, ids, vinculo, conta };
}

async function perfil(plataforma, id, conta, vinculo) {
  if (plataforma === 'stoat') vinculo = null;
  if (vinculo === undefined) vinculo = await Vinculo.findOne(filtro(plataforma, id)).lean();
  const outra = plataforma === 'fluxer' ? 'discord' : 'fluxer';
  const par = vinculo && await User.findOne({ userId: vinculo[outra].id }).lean();
  const fluxerId = plataforma === 'fluxer' ? id : vinculo?.fluxer.id;
  const extras = fluxerId && ehDev(fluxerId) ? ['developer'] : [];
  const recebidas = [...badgesDoUsuario(conta, plataforma), ...badgesDoUsuario(par, outra), ...extras];
  const definicoes = recebidas.length ? (await catalogo()).filter(b => recebidas.includes(b.id)) : [];
  const badges = ordenar(definicoes.map(b => b.id), vinculo?.ordem || conta?.ordem || []);
  const destaque = vinculo ? vinculo.destaque : conta?.selectedBadge;
  return { badges, definicoes, selectedBadge: badges.includes(destaque) ? destaque : null };
}

async function preferencias(u, corpo) {
  const atual = await perfil(u.plataforma, u.id, u.conta, u.vinculo);
  const { ordem, destaque } = corpo;
  if (!Array.isArray(ordem) || ordem.length !== atual.badges.length || new Set(ordem).size !== ordem.length ||
      ordenar(atual.badges, ordem).some((b, i) => b !== ordem[i]) ||
      (destaque !== null && !atual.badges.includes(destaque))) {
    throw new ErroPainel(400, 'Use apenas suas badges e mantenha cada cor no seu grupo.');
  }
  if (u.vinculo) await Vinculo.updateOne({ _id: u.vinculo._id }, { $set: { ordem, destaque } });
  else await User.updateOne({ userId: u.id }, { $set: { ordem, selectedBadge: destaque } }, { upsert: true });
  return { ok: true };
}

async function vincular(u, outra) {
  if (!outra || u.plataforma === outra.plataforma || u.vinculo) throw new ErroPainel(409, 'Confirme as duas contas novamente.');
  const registro = {};
  for (const c of [u, outra]) registro[c.plataforma] = { id: c.id, nome: c.nome };
  try {
    await Vinculo.init();
    await Vinculo.create({ ...registro, ordem: u.conta?.ordem || [], destaque: u.conta?.selectedBadge });
  } catch (e) {
    if (e.code === 11000) throw new ErroPainel(409, 'Uma das contas já está vinculada.');
    throw e;
  }
}

async function desvincular(u) {
  if (u.vinculo) await Vinculo.deleteOne({ _id: u.vinculo._id, ...filtro(u.plataforma, u.id) });
}

module.exports = { carregar, perfil, ordenar, preferencias, vincular, desvincular };
