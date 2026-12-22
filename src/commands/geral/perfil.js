const { imagem } = require('../../services/imagens');
const { client } = require('../../lib/client');
const { obterPlataforma, nomeDoServidor } = require('../../plataformas');
const { discordClient } = require('../../lib/discordClient');
const User = require('../../models/User');
const { versaoPerfil } = require('../../services/catalogoBadges');
const { totalMensagens, servidorMaisAtivo } = require('../../services/perfilDados');
const { gerarCardPerfil } = require('../../util/render/cardPerfil');
const { extrairId } = require('../../util/ids');
const { log } = require('../../util/logger');
const { erro, enviarDica } = require('../../util/respostas');

async function resolverAlvo(message, args) {
  const mencionado = message.mentions && message.mentions.users && message.mentions.users.first();
  if (mencionado && typeof mencionado.displayAvatarURL === 'function') return mencionado;

  const id = mencionado?.id || extrairId(args[0]);
  if (!id) return message.author;

  try {
    if (message.plataforma === 'stoat') return await obterPlataforma('stoat').buscarUsuario(id);
    return await (message.plataforma === 'discord' ? discordClient : client).users.fetch(id);
  } catch {
    return null;
  }
}

module.exports = {
  name: 'perfil',
  aliases: ['profile'],
  description: 'Mostra o card de perfil seu ou de outro usuário.',

  async execute(message, args) {
    const alvo = await resolverAlvo(message, args);
    if (!alvo) {
      await message.reply(erro('Usuário não encontrado.', 'Confira a menção ou o ID.'));
      return;
    }

    try {
      const avatar = alvo.displayAvatarURL({ size: 256, extension: 'png' });
      const chave = [message.plataforma || 'fluxer', alvo.id, alvo.username, alvo.globalName, avatar, versaoPerfil()];
      const card = await imagem('perfil', chave, 30000, async () => {
        const [usuario, mensagens, topo] = await Promise.all([
          User.findOne({ userId: String(alvo.id) }).lean(),
          totalMensagens(alvo.id, message.plataforma),
          servidorMaisAtivo(alvo.id, message.plataforma)
        ]);

        const servidor = topo
          ? (client.guilds.get(topo.guildId)?.name ?? discordClient.guilds.cache.get(topo.guildId)?.name ?? nomeDoServidor(topo.guildId, 'stoat') ?? 'Servidor desconhecido')
          : 'Sem atividade recente';

        const visual = await require('../../services/dashboard/contas').perfil(message.plataforma || 'fluxer', String(alvo.id), usuario);
        return gerarCardPerfil({
          username: alvo.username,
          displayName: alvo.globalName || alvo.username,
          avatar,
          badges: visual.badges,
          definicoes: visual.definicoes,
          destaque: visual?.selectedBadge,
          ordem: visual?.badges,
          mensagens,
          contaCriada: alvo.createdTimestamp,
          servidor,
          servidorMensagens: topo ? topo.total : null
        });
      });

      await message.reply({ files: [{ name: `perfil-${alvo.id}.png`, data: card }] });
    } catch (e) {
      log.error('PERFIL', `Falha ao gerar o perfil de ${alvo.id}`, e);
      await message.reply(erro('Não consegui gerar o perfil.', 'Tente novamente em instantes.'));
      return;
    }
    const link = message.plataforma === 'stoat' && !alvo.bot
      ? '[Ver perfil](<' + require('../../services/chat/mensagem').urlDoPerfil('stoat', alvo.id) + '>) · '
      : '';
    await enviarDica(message, link + 'Acesse a [dashboard](<https://globalbot.site/dashboard>) do Global para editar as suas badges e vincular suas contas do Discord, Fluxer e Stoat.');
  }
};
