const { EmbedBuilder } = require('@fluxerjs/core');
const { obterPlataforma } = require('../../plataformas');
const { client } = require('../../lib/client');
const { CANAL_REPORTS, COOLDOWN_REPORT, PREFIXO } = require('../../config');
const MensagemGlobal = require('../../models/MensagemGlobal');
const { log } = require('../../util/logger');
const { EMOJI } = require('../../util/respostas');

const cooldownReports = new Map();

module.exports = {
  name: 'report',
  aliases: ['denunciar'],
  description: 'Denuncia uma mensagem do chat global (responda a ela).',

  async execute(message, args = []) {
    if (!CANAL_REPORTS) {
      await message.reply(`${EMOJI.info} As denúncias estão em manutenção.\n-# Tente de novo mais tarde.`);
      return;
    }

    const refId = message.messageReference ? message.messageReference.messageId : null;
    if (!refId) {
      await message.reply(`${EMOJI.info} Responda à mensagem que deseja denunciar.\n-# Use \`${PREFIXO}report [motivo]\`. O motivo é opcional.`);
      return;
    }

    const ultimo = cooldownReports.get(message.author.id);
    if (ultimo && Date.now() - ultimo < COOLDOWN_REPORT) {
      await message.reply(`${EMOJI.espera} Aguarde um pouco antes de denunciar de novo.\n-# Sua última denúncia já foi enviada.`);
      return;
    }

    const r = await MensagemGlobal.findOne({ msgId: String(refId) }).lean();
    const origem = r ? await MensagemGlobal.findOne({ grupoId: r.grupoId, msgId: r.grupoId }).lean() : null;
    if (!r || !origem) {
      await message.reply(`${EMOJI.erro} Não encontrei essa mensagem no Global.\n-# Responda a uma mensagem recente do chat global.`);
      return;
    }
    if (origem.autorId === String(message.author.id)) {
      await message.reply(`${EMOJI.erro} Você não pode denunciar sua própria mensagem.\n-# Se enviou por engano, você pode apagá-la.`);
      return;
    }

    const motivo = args.join(' ').slice(0, 300) || 'Não informado';

    const plataforma = obterPlataforma(origem.plataforma);
    let conteudo;
    let midia;
    const alvos = origem.msgId === r.msgId ? [origem] : [origem, r];
    for (const alvo of alvos) {
      try {
        const msg = await obterPlataforma(alvo.plataforma).buscarMensagem(alvo.canalId, alvo.msgId);
        const embeds = msg.embeds || msg.raw?.embeds;
        conteudo = msg.content || embeds?.[0]?.description;
        midia = msg.attachments?.values().next().value?.url;
        if (conteudo || midia) break;
      } catch (e) {
        log.warn('REPORT', `Mensagem ${alvo.msgId} indisponível em ${alvo.plataforma || 'fluxer'}`);
      }
    }

    const guildDenunciante = message.guild;
    const nomeReportada = plataforma?.nomeServidor?.(origem.guildId) || 'Desconhecido';
    const nomeDenunciante = guildDenunciante && guildDenunciante.name ? guildDenunciante.name : 'Desconhecido';

    let trecho = conteudo ? conteudo.slice(0, 900) : '*(sem texto)*';
    if (midia && trecho.length + midia.length < 1024) trecho += `\n${midia}`;

    try {
      /** @type {any} */
      const canal = await client.channels.fetch(CANAL_REPORTS);
      if (!canal) throw new Error('canal de denúncias não encontrado');

      const embed = new EmbedBuilder()
        .setTitle('<:information2fill:1562606683371339784> Nova denúncia')
        .setColor(0xE5484D)
        .addFields(
          { name: 'Denunciado', value: `<@${origem.autorId}> (\`${origem.autorId}\`)`, inline: true },
          { name: 'Servidor de origem', value: `${nomeReportada} (\`${origem.guildId}\`)`, inline: true },
          { name: 'Denunciante', value: `<@${message.author.id}> (\`${message.author.id}\`) em ${nomeDenunciante}`, inline: false },
          { name: 'Motivo', value: motivo, inline: false },
          { name: 'Mensagem', value: trecho, inline: false }
        )
        .setFooter({ text: `g.ban usuario ${origem.autorId}  •  msg ${r.grupoId}` });

      await canal.send({ embeds: [embed], allowedMentions: { parse: [] } });
      cooldownReports.set(message.author.id, Date.now());
      log.ok('REPORT', `Denúncia de ${message.author.id} contra ${origem.autorId} (msg ${r.grupoId})`);
      await message.reply(`${EMOJI.sucesso} Denúncia enviada!\n-# A equipe do Global vai analisar a mensagem.`);
    } catch (e) {
      log.error('REPORT', 'Falha ao enviar denúncia', e);
      await message.reply(`${EMOJI.erro} Não consegui enviar a denúncia.\n-# Tente de novo mais tarde.`);
    }
  }
};
