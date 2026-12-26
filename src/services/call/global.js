const { ehDev } = require('../../config');
const Vinculo = require('../../models/Vinculo');
const User = require('../../models/User');
const { presentes, canalPainel, guildLocal, perfil } = require('./presenca');
const { log } = require('../../util/logger');

function globalDe(dados) {
  return dados.codigo === 'GLOBAL';
}

async function equipe(autor) {
  if (!autor.id || !['fluxer', 'discord', 'stoat'].includes(autor.plataforma)) return false;
  if (autor.plataforma === 'fluxer' && ehDev(autor.id)) return true;
  const temBadge = (id, plataforma) => User.exists({ userId: String(id), $or: [
    { staff: true }, { badges: 'staff' }, { ['badgesPorPlataforma.' + plataforma]: 'staff' }
  ] });
  try {
    if (await temBadge(autor.id, autor.plataforma)) return true;
    const vinculo = await Vinculo.findOne({ [autor.plataforma + '.id']: String(autor.id) }).lean();
    if (vinculo?.fluxer?.id && ehDev(vinculo.fluxer.id)) return true;
    for (const rede of ['fluxer', 'discord', 'stoat']) {
      if (rede !== autor.plataforma && vinculo?.[rede]?.id && await temBadge(vinculo[rede].id, rede)) return true;
    }
  } catch {
    log.warn('CALL', 'Não foi possível confirmar a equipe da Call Global.');
  }
  return false;
}

async function permitido(dados, autor, acao) {
  if (!autor.id) return false;
  if (['ajuda', 'proxima'].includes(acao)) return true;
  if (!globalDe(dados)) return dados.dono.id === autor.id && dados.dono.plataforma === autor.plataforma;
  if (!['anterior', 'gerenciar', 'item', 'volume', 'musica', 'remover', 'desconectar', 'ajustes'].includes(acao)) return false;
  return equipe(autor);
}

async function desconectar(local, id) {
  const membro = presentes(local).get(id)?.membro;
  if (!membro || perfil(membro, id).bot) return false;
  if (local.plataforma === 'discord') {
    const guild = guildLocal(local);
    if (!guild || !('voiceStates' in guild)) return false;
    const voz = guild.voiceStates.cache.get(id);
    if (voz?.channelId !== local.canalId) return false;
    await voz.disconnect('Moderação de voz');
  } else if (local.plataforma === 'fluxer') {
    const guild = guildLocal(local);
    if (!guild || !('fetchMember' in guild)) return false;
    const alvo = typeof membro.move === 'function' ? membro : await guild.fetchMember(id);
    if (!presentes(local).has(id)) return false;
    await alvo.move(null);
  } else return false;
  return true;
}

async function informar(local, autor, texto) {
  log.info('CALL', 'Moderação Global | ' + autor.plataforma + '/' + autor.id + ' | ' + local.chave + ' | ' + texto);
  try {
    const canal = await canalPainel(local);
    await canal.send({ content: 'Moderação de voz · ' + texto + ' · ' + autor.plataforma + ' ' + autor.id, allowedMentions: { parse: [] } });
  } catch {
    log.warn('CALL', 'Aviso de moderação indisponível em ' + local.chave);
  }
}

module.exports = { globalDe, permitido, desconectar, informar };
