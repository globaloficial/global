const User = require('../../models/User');
const { PREFIXO, ehDev } = require('../../config');
const { sucesso, info, erro, usoIncorreto } = require('../../util/respostas');
const { badgesDoUsuario, resolverBadge, concederBadge, removerBadge, esquecerConversador } = require('../../services/badges');
const { badges: emojisBadges } = require('../../util/emojis');
const { extrairId } = require('../../util/ids');
const { log } = require('../../util/logger');
const { negarSeNaoStaff } = require('./_comum');
const { catalogo, azuis } = require('../../services/catalogoBadges');

function acaoDe(token) {
  const t = (token || '').toLowerCase();
  if (['add', 'adicionar', 'dar'].includes(t)) return 'add';
  if (['remove', 'remover', 'rm'].includes(t)) return 'remove';
  if (['list', 'listar', 'ver'].includes(t)) return 'list';
  return null;
}

module.exports = {
  name: 'badge',
  aliases: ['badges'],
  description: 'Concede, remove ou lista as badges de um usuário.',

  async execute(message, args) {
    if (await negarSeNaoStaff(message)) return;

    const acao = acaoDe(args[0]);
    const alvoId = extrairId(args[1]);
    if (!acao || !alvoId) {
      await message.reply(usoIncorreto(message, PREFIXO, 'Vou me acalmar pra não disparar uma badge à toa.', `${PREFIXO}badge dar/remover/listar @usuario (nome da badge)`));
      return;
    }

    const listaBadges = await catalogo();
    const nomes = new Map(listaBadges.map(b => [b.id, b.nome]));
    const formatar = b => `${emojisBadges[b] ?? ''} ${nomes.get(b) || b}`.trim();
    const plataforma = message.plataforma || 'fluxer';
    if (acao === 'list') {
      const usuario = await User.findOne({ userId: alvoId }).lean();
      const lista = badgesDoUsuario(usuario, plataforma);
      const faltam = [...nomes.keys()].filter((b) => !lista.includes(b));
      await message.reply(info(
        `Badges de ${usuario ? `<@${alvoId}>` : `<@${alvoId}>`}`,
        `**Obtidas:** ${lista.length ? lista.map(formatar).join(', ') : 'nenhuma'}\n**Ainda não obtidas:** ${faltam.length ? faltam.map(formatar).join(', ') : 'nenhuma, tem todas!'}`
      ));
      return;
    }

    const nome = args.slice(2).join(' ').toLowerCase();
    const badge = listaBadges.find(b => b.nome.toLowerCase() === nome)?.id || resolverBadge(nome);
    if (!badge) {
      await message.reply(erro('Essa badge não existe', `Não conheço essa badge, as que existem são: ${[...nomes.values()].join(', ')}.`));
      return;
    }
    if (azuis.includes(badge) && (plataforma !== 'fluxer' || !ehDev(message.author.id))) {
      await message.reply(erro('Apenas administradores podem gerenciar badges azuis.'));
      return;
    }
    if (badge === 'staff') {
      await message.reply(erro('Essa é controlada', `A badge **Staff** é controlada por \`${PREFIXO}up\` e \`${PREFIXO}down\`.`));
      return;
    }

    if (acao === 'add') {
      await concederBadge(alvoId, badge, plataforma);
      log.ok('BADGE', `${badge} concedida a ${alvoId} por ${message.author.id}`);
      await message.reply(sucesso('Badge entregue', `<@${alvoId}> agora tem a badge **${formatar(badge)}**, o perfil só melhorou.`));
      return;
    }

    const usuario = await User.findOne({ userId: alvoId }).lean();
    if (!badgesDoUsuario(usuario, plataforma).includes(badge)) {
      await message.reply(erro('Nada pra remover', `<@${alvoId}> não possui a badge **${formatar(badge)}**, use \`${PREFIXO}badge listar @usuario\` para ver as dele.`));
      return;
    }

    await removerBadge(alvoId, badge, plataforma);
    if (badge === 'active') esquecerConversador(alvoId);
    log.ok('BADGE', `${badge} removida de ${alvoId} por ${message.author.id}`);
    await message.reply(sucesso('Badge removida', `Tirei a badge **${formatar(badge)}** de <@${alvoId}>.`));
  }
};
