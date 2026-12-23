const { DONO_ID, MUBI_ID, COR_EMBED_MUBI, COR_BADGE, PRIORIDADE_BADGES, CONVERSADOR_MENSAGENS, CONVERSADOR_JANELA_MS } = require('../config');
const MensagemGlobal = require('../models/MensagemGlobal');
const User = require('../models/User');
const { log } = require('../util/logger');
const { SOMENTE_ORIGEM } = require('./perfilDados');
const { invalidarPerfil } = require('./catalogoBadges');

const conversadoresConhecidos = new Set();

const APELIDOS = {
  conversador: 'active',
  active: 'active',
  developer: 'developer',
  desenvolvedor: 'developer',
  dev: 'developer',
  parceiro: 'partner',
  partner: 'partner',
  staff: 'staff',
  verificado: 'verified',
  verified: 'verified',
  contribuidor: 'contributor',
  contributor: 'contributor',
  otobank: 'otobank'
};

function resolverBadge(texto) {
  const chave = texto?.toLowerCase();
  return Object.hasOwn(APELIDOS, chave) ? APELIDOS[chave] : null;
}

function badgesDoUsuario(usuario, plataforma) {
  const lista = new Set((usuario && usuario.badges) || []);
  for (const chave of usuario?.badgesPorPlataforma?.[plataforma] || []) lista.add(chave);
  if (usuario && usuario.staff) lista.add('staff');
  return [...lista];
}

function badgeAtiva(usuario) {
  const lista = badgesDoUsuario(usuario);
  if (usuario && lista.includes(usuario.selectedBadge)) return usuario.selectedBadge;
  return PRIORIDADE_BADGES.find((b) => lista.includes(b)) ?? lista[0] ?? null;
}

function corDaBadge(usuario) {
  const badge = badgeAtiva(usuario);
  return badge ? COR_BADGE[badge] ?? null : null;
}

function corPadraoDoUsuario(id, visual) {
  if (id === DONO_ID) return 0xC0B29D;
  if (id === MUBI_ID) return COR_EMBED_MUBI;
  return corDaBadge(visual);
}

async function concederBadge(userId, badge, plataforma) {
  const campo = plataforma ? 'badgesPorPlataforma.' + plataforma : 'badges';
  await User.updateOne({ userId: String(userId) }, { $addToSet: { [campo]: badge } }, { upsert: true });
  invalidarPerfil();
}

async function removerBadge(userId, badge, plataforma) {
  const campos = { badges: badge };
  if (plataforma) campos['badgesPorPlataforma.' + plataforma] = badge;
  await User.updateOne({ userId: String(userId) }, { $pull: campos });
  await User.updateOne({ userId: String(userId), selectedBadge: badge }, { selectedBadge: null });
  invalidarPerfil();
}

async function verificarConversador(userId) {
  const id = String(userId);
  if (conversadoresConhecidos.has(id)) return;

  if (await User.exists({ userId: id, badges: 'active' })) {
    conversadoresConhecidos.add(id);
    return;
  }

  const total = await MensagemGlobal.countDocuments({
    autorId: id,
    criadoEm: { $gte: Date.now() - CONVERSADOR_JANELA_MS },
    ...SOMENTE_ORIGEM
  });
  if (total < CONVERSADOR_MENSAGENS) return;

  await concederBadge(id, 'active');
  conversadoresConhecidos.add(id);
  log.ok('BADGE', `Usuário ${id} recebeu Conversador (${total} mensagens na janela).`);
}

function esquecerConversador(userId) {
  conversadoresConhecidos.delete(String(userId));
}

module.exports = {
  resolverBadge,
  badgesDoUsuario,
  badgeAtiva,
  corDaBadge,
  corPadraoDoUsuario,
  concederBadge,
  removerBadge,
  verificarConversador,
  esquecerConversador
};
