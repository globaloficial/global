const { ehDev, PREFIXO } = require('../../config');
const { SEM_PERMISSAO, erro, semConexao } = require('../../util/respostas');
const { idDoServidor } = require('../../util/ids');
const { abrirPainel } = require('../../services/paineis');
const { abrirPainelImagem } = require('../../services/painelImagem');
const { resolverPonte } = require('../conexao/config');

module.exports = {
  name: 'configurarglobal',
  aliases: [],
  description: 'Teste do painel de configurações em imagem (somente desenvolvedor).',

  async execute(message) {
    if (!ehDev(message.author.id)) {
      await message.reply(SEM_PERMISSAO.dono);
      return;
    }

    const guildId = idDoServidor(message);
    if (!guildId) return;

    const alvo = await resolverPonte(message, guildId);
    if (alvo.ambigua) {
      await message.reply(erro('Este servidor tem mais de uma ponte', `Use \`${PREFIXO}configurarglobal\` dentro do canal da ponte que você quer ver.`));
      return;
    }
    if (alvo.semConexao) {
      await message.reply(semConexao(PREFIXO));
      return;
    }

    const plataforma = message.plataforma || 'fluxer';
    const aberto = plataforma === 'fluxer'
      ? await abrirPainelImagem(message, guildId, alvo.ponteId)
      : await abrirPainel(message, 'config', guildId, alvo.ponteId);

    if (!aberto) {
      await message.reply(erro(
        'Não consegui abrir o painel',
        'Confira se eu tenho as permissões de **Enviar mensagens**, **Anexar arquivos**, **Adicionar reações** e **Gerenciar mensagens** neste canal.'
      ));
    }
  }
};
