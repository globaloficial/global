const Vinculo = require('../../models/Vinculo');
const User = require('../../models/User');
const { ehDev } = require('../../config');
const { badgesDoUsuario } = require('../badges');
const { ErroPainel } = require('./erros');
const { azuis, originais, catalogo, invalidarPerfil } = require('../catalogoBadges');

const redes = ['fluxer', 'discord', 'stoat'];

function ordenar(badges, ordem = []) {
  const lista = [...new Set([...ordem, ...originais, ...badges])].filter(b => badges.includes(b));
  return lista.sort((a, b) => Number(azuis.includes(b)) - Number(azuis.includes(a)));
}

function filtro(plataforma, id) {
  if (!redes.includes(plataforma)) throw new ErroPainel(400, 'Plataforma inválida');
  return { [plataforma + '.id']: String(id) };
}

async function carregar(usuario) {
  const [conta, vinculo] = await Promise.all([
    User.findOne({ userId: usuario.id }).lean(),
    Vinculo.findOne(filtro(usuario.plataforma, usuario.id)).lean()
  ]);
  const ids = { [usuario.plataforma]: usuario.id };
  for (const rede of redes) if (vinculo?.[rede]) ids[rede] = vinculo[rede].id;
  const administrador = usuario.plataforma === 'fluxer' && ehDev(usuario.id);
  const equipe = administrador || usuario.equipe || (usuario.plataforma === 'fluxer' && conta?.staff === true);
  return { ...usuario, equipe, administrador, ids, vinculo, conta };
}

async function perfil(plataforma, id, conta, vinculo) {
  if (vinculo === undefined) vinculo = await Vinculo.findOne(filtro(plataforma, id)).lean();
  const recebidas = badgesDoUsuario(conta, plataforma);
  for (const rede of redes) {
    if (rede === plataforma || !vinculo?.[rede]) continue;
    const par = await User.findOne({ userId: vinculo[rede].id }).lean();
    recebidas.push(...badgesDoUsuario(par, rede));
  }
  const fluxerId = plataforma === 'fluxer' ? id : vinculo?.fluxer?.id;
  if (fluxerId && ehDev(fluxerId)) recebidas.push('developer');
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
  invalidarPerfil();
  return { ok: true };
}

async function vincular(u, outra) {
  if (!outra || !redes.includes(outra.plataforma) || u.ids?.[outra.plataforma] || u.plataforma === outra.plataforma) throw new ErroPainel(409, 'Confirme as duas contas novamente.');
  const registro = {};
  for (const c of [u, outra]) registro[c.plataforma] = { id: c.id, nome: c.nome };
  try {
    await Vinculo.init();
    if (u.vinculo) {
      const campo = outra.plataforma;
      const atual = await Vinculo.updateOne({
        _id: u.vinculo._id, ...filtro(u.plataforma, u.id), [campo]: { $exists: false }
      }, { $set: { [campo]: registro[campo] } });
      if (!atual.matchedCount) throw new ErroPainel(409, 'Confirme as contas novamente.');
    } else await Vinculo.create({ ...registro, ordem: u.conta?.ordem || [], destaque: u.conta?.selectedBadge });
    invalidarPerfil();
  } catch (e) {
    if (e.code === 11000) throw new ErroPainel(409, 'Uma das contas já está vinculada.');
    throw e;
  }
}

async function desvincular(u, rede) {
  if (!u.vinculo) return;
  const alvo = { _id: u.vinculo._id, ...filtro(u.plataforma, u.id) };
  if (Object.keys(u.ids).length === 3) {
    if (!redes.includes(rede) || rede === u.plataforma) throw new ErroPainel(400, 'Escolha uma conta vinculada.');
    await Vinculo.updateOne({ ...alvo, ...filtro(rede, u.ids[rede]) }, { $unset: { [rede]: 1 } });
  } else await Vinculo.deleteOne(alvo);
  invalidarPerfil();
}

module.exports = { redes, carregar, perfil, ordenar, preferencias, vincular, desvincular };
