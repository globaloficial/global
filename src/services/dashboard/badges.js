const User = require('../../models/User');
const { ehDev } = require('../../config');
const { ehSnowflake, ehUlid } = require('../../util/ids');
const { obterPlataforma } = require('../../plataformas');
const { catalogo, salvar } = require('../catalogoBadges');
const { badgesDoUsuario, concederBadge, removerBadge, esquecerConversador } = require('../badges');
const { perfil } = require('./contas');
const { registrar } = require('./equipe');
const { ErroPainel } = require('./erros');

async function consultar(plataforma, id) {
  if (!['fluxer', 'discord', 'stoat'].includes(plataforma) ||
      !(plataforma === 'stoat' ? ehUlid(id) : ehSnowflake(id))) {
    throw new ErroPainel(400, 'Confira o ID e a plataforma.');
  }
  const rede = obterPlataforma(plataforma);
  if (!rede) throw new ErroPainel(503, 'Plataforma indisponível.');
  let alvo;
  try {
    alvo = await rede.buscarUsuario(id);
  } catch (e) {
    if (e.status !== 404 && e.code !== 10013) throw new ErroPainel(502, 'Não foi possível consultar essa plataforma.');
  }
  if (!alvo || String(alvo.id) !== id) throw new ErroPainel(404, 'Usuário não encontrado nessa plataforma.');
  return resumo(plataforma, id, alvo);
}

async function resumo(plataforma, id, alvo) {
  const conta = await User.findOne({ userId: id }).lean();
  const visual = await perfil(plataforma, id, conta);
  const diretas = badgesDoUsuario(conta, plataforma);
  if (plataforma === 'fluxer' && ehDev(id) && !diretas.includes('developer')) diretas.push('developer');
  return {
    id, plataforma, nome: alvo.nome || alvo.globalName || alvo.displayName || alvo.username || id,
    username: alvo.username, badges: visual.badges, diretas
  };
}

async function gerenciar(usuario, metodo, partes, corpo) {
  if (!usuario.equipe) throw new ErroPainel(403, 'Área restrita à equipe');
  const [tipo, id] = partes;
  if (!partes.length && metodo === 'GET') return { catalogo: await catalogo() };
  if ((!partes.length && metodo === 'POST') || (partes.length === 1 && metodo === 'PATCH')) {
    const chave = await salvar(tipo, corpo);
    await registrar(usuario, tipo ? 'badge:editar' : 'badge:criar', { chave, nome: corpo.nome, icone: corpo.icone });
    return { catalogo: await catalogo() };
  }
  if (partes.length === 2 && metodo === 'GET') return consultar(tipo, id);
  if (partes.length === 2 && metodo === 'PATCH') {
    const badge = (await catalogo()).find(b => b.id === corpo.badge);
    if (!badge || typeof corpo.ativa !== 'boolean') throw new ErroPainel(400, 'Confira a badge e a ação.');
    if (badge.protegida) throw new ErroPainel(403, 'Esta badge acompanha o cargo da conta.');
    const alvo = await consultar(tipo, id);
    if (!corpo.ativa && alvo.badges.includes(badge.id) && !alvo.diretas.includes(badge.id)) {
      throw new ErroPainel(409, 'Remova a badge na conta vinculada que a recebeu.');
    }
    if (corpo.ativa) await concederBadge(id, badge.id, tipo);
    else {
      await removerBadge(id, badge.id, tipo);
      if (badge.id === 'active') esquecerConversador(id);
    }
    await registrar(usuario, corpo.ativa ? 'badge:conceder' : 'badge:remover', { plataforma: tipo, id, badge: badge.id });
    return resumo(tipo, id, alvo);
  }
  throw new ErroPainel(404, 'Não encontrado');
}

module.exports = { gerenciar };
