const Guild = require('../../models/Guild');
const { limparFalhasDestino } = require('../../services/destinos');
const { idDoServidor } = require('../../util/ids');
const { log, errMsg, descreverContexto } = require('../../util/logger');
const { temPermissaoConfig } = require('../../services/permissoes');
const { origemAdulta } = require('../../services/filtros/adulto');
const { pontePorCanal } = require('../../services/pontes');
const { sucesso, erro, SEM_PERMISSAO } = require('../../util/respostas');
const { PREFIXO, MODO_ENVIO } = require('../../config');
const { gerarConexao } = require('../../util/render/conectar');

const DASHBOARD = 'https://globalbot.site/dashboard';

module.exports = {
  name: 'conectar',
  aliases: ['connect'],
  description: 'Define o canal atual como a conexão do chat global.',

  async execute(message) {
    const guildId = idDoServidor(message);
    if (!guildId) return;

    if (!(await temPermissaoConfig(message))) {
      log.warn('CONECTAR', `Permissão negada para ${descreverContexto(message)}`);
      await message.reply(SEM_PERMISSAO.canais);
      return;
    }

    const canalId = String(message.channel.id);

    if (origemAdulta(message)) {
      log.warn('CONECTAR', `Canal 18+ recusado | ${descreverContexto(message)}`);
      await message.reply(erro(
        'Erro ao conectar',
        `Não pude conectar este canal (<#${canalId}>) pois o mesmo é um canal \`+18\` e isto vai contra a nossa [Política de Privacidade](https://docs.globalbot.site/politicas).`
      ));
      return;
    }

    const gId = String(guildId);
    const atual = await Guild.findOne({ guildId: gId, canalId: { $ne: null } }).lean();
    const ponte = await pontePorCanal(canalId);
    if (ponte || (atual && atual.canalId === canalId)) {
      await message.reply(erro(
        'Erro ao conectar',
        `Não pude conectar este canal (<#${canalId}>) pois ele já tem uma conexão ativa, remova a **${ponte ? 'Conexão Privada' : 'Conexão Global'}** ou configure-a para outro canal, ou tente de novo essa mensagem em outro canal sem nenhuma conexão ativa.`
      ));
      return;
    }

    await Guild.findOneAndUpdate(
      { guildId: gId },
      { canalId, plataforma: message.plataforma || 'fluxer' },
      { upsert: true }
    );
    limparFalhasDestino(gId);
    log.ok('CONECTAR', `Canal global ${atual ? `alterado (${atual.canalId} -> ${canalId})` : `definido (${canalId})`} | ${descreverContexto(message)}`);

    const prefixo = message.plataforma === 'discord' ? '/' : PREFIXO;
    const aviso = atual?.pausado
      ? `O chat está pausado. Use ${prefixo}retomar para receber mensagens.`
      : 'Em alguns minutos, as mensagens do Global vão aparecer aqui.';
    const filtros = `Confira os filtros de links e palavrões com ${prefixo}automod.`;
    const modo = message.plataforma === 'stoat'
      ? `Use ${prefixo}config para ajustar como as mensagens aparecem.`
      : (atual?.modoEnvio || MODO_ENVIO) === 'webhook'
        ? 'Para usar o modo webhook, permita que o Global gerencie webhooks.'
        : `Ative o modo webhook com ${prefixo}config modo webhook.`;
    const content = `-# [Acessar a dashboard](<${DASHBOARD}>)`;
    try {
      const data = await gerarConexao(aviso, filtros, modo, DASHBOARD);
      await message.reply({ content, files: [{ name: 'conectado.png', data }] });
    } catch (e) {
      log.warn('CONECTAR', `Falha ao enviar a imagem de conexão: ${errMsg(e)}`);
      await message.reply(sucesso('Canal conectado com sucesso', [aviso, filtros, modo, content].join('\n')));
    }
  }
};
