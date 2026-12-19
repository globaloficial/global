const { imagem } = require('../../services/imagens');
const { DONO_ID, MUBI_ID, PREFIXO } = require('../../config');
const { client } = require('../../lib/client');
const { discordClient } = require('../../lib/discordClient');
const { obterResumo } = require('../../services/estatisticas');
const { gerarBotinfo } = require('../../util/render/botinfo');

const CONTRIBUIDORES = [
  { fluxer: DONO_ID, discord: '1035619333730205846', nome: 'xMqR', funcao: 'Head Dev' },
  { fluxer: MUBI_ID, discord: '1160426569156808734', nome: 'Mubi', funcao: 'Dev' },
  { fluxer: '1547741588283723777', discord: '850162520391548969', nome: 'supreminhogamer', funcao: 'Code Contributor' },
  { fluxer: '1473035366593507373', discord: '1293531630694039563', nome: 'joão', funcao: 'Financial Contributor' }
];

async function buscarPerfil(pessoa, plataforma) {
  const { nome, funcao } = pessoa;
  let limite;
  try {
    const usuario = await Promise.race([
      plataforma === 'discord'
        ? discordClient.users.fetch(pessoa.discord, { force: true })
        : client.users.fetch(pessoa.fluxer, { force: true }),
      new Promise((_, rejeitar) => { limite = setTimeout(rejeitar, 3000); })
    ]);
    return {
      nome: usuario.globalName || usuario.username || nome,
      funcao,
      avatar: usuario.displayAvatarURL?.({ size: 128, extension: 'png', forceStatic: true })
    };
  } catch {
    return { nome, funcao, avatar: null };
  } finally {
    clearTimeout(limite);
  }
}

module.exports = {
  name: 'botinfo',
  aliases: ['global'],
  description: 'Envia as informações principais do Global.',

  async execute(message) {
    const data = await imagem('botinfo', message.plataforma || 'fluxer', 60000, async () => {
      const [resumo, contribuidores] = await Promise.all([
        obterResumo(),
        Promise.all(CONTRIBUIDORES.map((pessoa) => buscarPerfil(pessoa, message.plataforma)))
      ]);
      return gerarBotinfo(resumo, contribuidores, PREFIXO);
    });
    await message.reply({ files: [{ name: 'botinfo.png', data }] });
  }
};
