const { ehDev, PREFIXO } = require('../../config');
const { SEM_PERMISSAO, erro, semConexao } = require('../../util/respostas');
const { idDoServidor } = require('../../util/ids');
const { lerConfig } = require('../../services/configAlvo');
const { abrirPainelAutomodImagem } = require('../../services/painelAutomodImagem');
const { abrirPainel } = require('../../services/paineis');

module.exports = {
  name: 'configurarautomod',
  aliases: [],
  description: 'Teste do painel de filtros em imagem (somente desenvolvedor).',

  async execute(message) {
    if (!ehDev(message.author.id)) {
      await message.reply(SEM_PERMISSAO.dono);
      return;
    }

    const guildId = idDoServidor(message);
    if (!guildId) return;
    const config = await lerConfig(guildId);
    if (!config.canalId) {
      await message.reply(semConexao(PREFIXO));
      return;
    }

    const plataforma = message.plataforma || 'fluxer';
    const aberto = plataforma === 'fluxer'
      ? await abrirPainelAutomodImagem(message, guildId)
      : await abrirPainel(message, 'automod', guildId);

    if (!aberto) {
      await message.reply(erro(
        'Não consegui abrir o painel',
        'Confira se eu tenho as permissões de **Enviar mensagens**, **Anexar arquivos**, **Adicionar reações** e **Gerenciar mensagens** neste canal.'
      ));
    }
  }
};
