const User = require('../../models/User');
const { ehDev } = require('../../config');
const { ehSnowflake, ehUlid } = require('../../util/ids');
const redes = require('../../plataformas');
const { catalogo, salvar, azuis } = require('../catalogoBadges');
const { badgesDoUsuario, concederBadge, removerBadge, esquecerConversador } = require('../badges');
const { avatarDoUsuario } = require('./avatar');
const { perfil } = require('./contas');
const { registrar } = require('./equipe');
const { ErroPainel } = require('./erros');

async function consultar(plataforma, id) {
  if (!['fluxer', 'discord', 'stoat'].includes(plataforma) ||
      !(plataforma === 'stoat' ? ehUlid(id) : ehSnowflake(id))) {
    throw new ErroPainel(400, 'Confira o ID e a plataforma.');
  }
  const rede = redes.obterPlataforma(plataforma);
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
  const automaticas = conta?.staff ? ['staff'] : [];
  if (plataforma === 'fluxer' && ehDev(id)) automaticas.push('developer');
  for (const chave of automaticas) if (!diretas.includes(chave)) diretas.push(chave);
  return {
    id, plataforma, nome: alvo.nome || alvo.globalName || alvo.displayName || alvo.username || id,
    avatar: avatarDoUsuario(plataforma, alvo), username: alvo.username, badges: visual.badges, selectedBadge: visual.selectedBadge, diretas, automaticas
  };
}

async function gerenciar(usuario, metodo, partes, corpo) {
  if (!usuario.equipe) throw new ErroPainel(403, 'Área restrita à equipe');
  const [tipo, id] = partes;
  if (!partes.length && metodo === 'GET') return { catalogo: await catalogo() };
  if ((!partes.length && metodo === 'POST') || (partes.length === 1 && metodo === 'PATCH')) {
    if (!usuario.administrador && (!tipo || azuis.includes(tipo))) {
      throw new ErroPainel(403, 'Apenas administradores podem criar badges ou editar as azuis.');
    }
    const chave = await salvar(tipo, corpo);
    await registrar(usuario, tipo ? 'badge:editar' : 'badge:criar', { chave, nome: corpo.nome, icone: corpo.icone });
    return { catalogo: await catalogo() };
  }
  if (partes.length === 2 && metodo === 'GET') return consultar(tipo, id);
  if (partes.length === 2 && metodo === 'PATCH') {
    const badge = (await catalogo()).find(b => b.id === corpo.badge);
    if (!badge || typeof corpo.ativa !== 'boolean') throw new ErroPainel(400, 'Confira a badge e a ação.');
    if (badge.azul && !usuario.administrador) throw new ErroPainel(403, 'Apenas administradores podem gerenciar badges azuis.');
    const alvo = await consultar(tipo, id);
    if (alvo.automaticas.includes(badge.id)) throw new ErroPainel(409, 'Esta badge acompanha o cargo da conta.');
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

module.exports = { consultar, gerenciar };
