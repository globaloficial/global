const { PREFIXO } = require('../../config');
const Guild = require('../../models/Guild');
const { idDoServidor } = require('../../util/ids');
const { log, descreverContexto } = require('../../util/logger');
const { temPermissaoConfig, devDoGlobal } = require('../../services/permissoes');
const { abrirPainel } = require('../../services/paineis');
const { pontePorCanal, pontesDoServidor } = require('../../services/pontes');
const { erro, semConexao, SEM_PERMISSAO } = require('../../util/respostas');

async function resolverPonte(message, guildId) {
  const canalId = String((message.channel && message.channel.id) || message.channelId || '');
  const doCanal = canalId ? await pontePorCanal(canalId) : null;
  if (doCanal) return { ponteId: doCanal.codigo };

  if (await Guild.exists({ guildId: String(guildId), canalId: { $ne: null } })) return { ponteId: null };

  const doServidor = await pontesDoServidor(guildId);
  if (doServidor.length === 1) return { ponteId: doServidor[0].codigo };
  if (doServidor.length > 1) return { ambigua: true };
  return { ponteId: null, semConexao: true };
}

module.exports = {
  resolverPonte,
  name: 'config',
  description: 'Abre o painel de configurações da conexão global ou da ponte.',

  async execute(message) {
    const guildId = idDoServidor(message);
    if (!guildId) return;

    const alvo = await resolverPonte(message, guildId);
    if (alvo.ambigua) {
      await message.reply(erro('Este servidor tem mais de uma ponte', `Use \`${PREFIXO}config\` dentro do canal da ponte que você quer configurar.`));
      return;
    }
    const { ponteId } = alvo;

    if (!devDoGlobal(message) && !(await temPermissaoConfig(message))) {
      log.warn('CONFIG', `Permissão negada para ${descreverContexto(message)}`);
      await message.reply(SEM_PERMISSAO.painel);
      return;
    }
    if (alvo.semConexao) {
      await message.reply(semConexao(PREFIXO));
      return;
    }
    const aberto = await abrirPainel(message, 'config', guildId, ponteId);
    if (!aberto) {
      await message.reply(erro(
        'Não consegui abrir o painel',
        'Tente de novo em instantes ou acesse a [dashboard](<https://globalbot.site/dashboard>).'
      ));
    }
  }
};
