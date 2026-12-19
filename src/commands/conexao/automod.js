const Guild = require('../../models/Guild');
const { idDoServidor } = require('../../util/ids');
const { log, descreverContexto } = require('../../util/logger');
const { temPermissaoConfig } = require('../../services/permissoes');
const { abrirPainel } = require('../../services/paineis');
const { erro, semConexao, SEM_PERMISSAO } = require('../../util/respostas');
const { PREFIXO } = require('../../config');

module.exports = {
  name: 'automod',
  aliases: ['moderacao'],
  description: 'Escolhe se este servidor filtra palavrões e links.',

  async execute(message, args = []) {
    const guildId = idDoServidor(message);
    if (!guildId) return;
    const gId = String(guildId);

    const s = (args[0] || '').toLowerCase();
    const alvo = ['palavroes', 'palavrões', 'palavrao', 'palavrão'].includes(s) ? 'palavroes'
      : ['links', 'link'].includes(s) ? 'links' : null;

    const e = (args[1] || '').toLowerCase();
    const ligar = ['on', 'ligar', 'ativar', 'sim'].includes(e) ? true
      : ['off', 'desligar', 'desativar', 'nao', 'não'].includes(e) ? false : null;

    if (!alvo) {
      if (!(await temPermissaoConfig(message))) {
        await message.reply(SEM_PERMISSAO.painel);
        return;
      }
      if (!(await Guild.exists({ guildId: gId, canalId: { $ne: null } }))) {
        await message.reply(semConexao(PREFIXO));
        return;
      }
      if (!(await abrirPainel(message, 'automod', gId))) {
        await message.reply(erro(
          'Não consegui abrir o painel',
          'Tente de novo em instantes ou acesse a [dashboard](<https://globalbot.site/dashboard>).'
        ));
      }
      return;
    }

    if (!alvo || ligar === null) {
      await message.reply(erro('Filtro ou opção inválida.', 'Use `g.automod links on|off` ou `g.automod palavroes on|off`.'));
      return;
    }

    if (!(await temPermissaoConfig(message))) {
      await message.reply(SEM_PERMISSAO.canais);
      return;
    }

    if (alvo === 'palavroes') {
      await Guild.findOneAndUpdate({ guildId: gId }, { filtrarPalavroes: ligar }, { upsert: true, setDefaultsOnInsert: true });
    } else {
      await Guild.findOneAndUpdate({ guildId: gId }, { filtrarLinks: ligar }, { upsert: true, setDefaultsOnInsert: true });
    }

    log.ok('AUTOMOD', `${alvo} ${ligar ? 'filtrado' : 'liberado'} | ${descreverContexto(message)}`);
    const nome = alvo === 'palavroes' ? 'Palavrões' : 'Links';
    await message.reply(`<:checkboxcirclefill:1562606683371339777> ${nome} agora estão **${ligar ? 'sendo filtrados' : 'liberados'}** neste servidor.`);
  }
};
