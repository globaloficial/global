const Guild = require('../../models/Guild');
const { MODO_ENVIO, PREFIXO } = require('../../config');
const { log, descreverContexto } = require('../../util/logger');
const { obterConexao } = require('./_conexao');
const { participanteDoCanal } = require('../../services/pontes');
const { registrarSucessoDestino } = require('../../services/destinos');
const { EMOJI } = require('../../util/respostas');
const { emojis } = require('../../util/emojis');

const ESPERA_MS = 5000;
const ultimasTentativas = new Map();

function gerenciadorDaPlataforma(message) {
  if (message.plataforma === 'discord') return require('../../plataformas/discord/webhooks');
  return require('../../services/webhooks');
}

async function destinoDaConexao(conexao) {
  if (conexao.tipo === 'global') {
    const g = await Guild.findOne({ guildId: conexao.guildId, canalId: conexao.canalId })
      .select('+webhookToken')
      .lean();
    return {
      destino: {
        guildId: conexao.guildId,
        canalId: conexao.canalId,
        canalPaiId: g?.canalPaiId,
        webhookId: g && g.webhookId,
        webhookToken: g && g.webhookToken,
        webhookCanalId: g && g.webhookCanalId
      },
      modo: (g && g.modoEnvio) || MODO_ENVIO
    };
  }

  const participante = participanteDoCanal(conexao.ponte, conexao.canalId);
  return {
    destino: {
      guildId: conexao.guildId,
      canalId: conexao.canalId,
      ponteId: conexao.ponte.codigo,
      canalPaiId: participante?.canalPaiId,
      webhookId: participante && participante.webhookId,
      webhookToken: participante && participante.webhookToken,
      webhookCanalId: participante && participante.webhookCanalId
    },
    modo: (participante && participante.modoEnvio) || MODO_ENVIO
  };
}

module.exports = {
  name: 'atualizar',
  aliases: ['refresh', 'tentar'],
  description: 'Tenta de novo criar o webhook do canal depois de ajustar as permissões.',

  async execute(message) {
    const conexao = await obterConexao(message);
    if (!conexao) return;

    const chave = `${message.plataforma || 'fluxer'}:${conexao.canalId}`;
    const restante = ESPERA_MS - (Date.now() - (ultimasTentativas.get(chave) || 0));
    if (restante > 0) {
      await message.reply(`${EMOJI.erro} Aguarde **${Math.ceil(restante / 1000)}s** para tentar de novo.\n-# O intervalo entre tentativas é de ${ESPERA_MS / 1000} segundos por canal.`);
      return;
    }
    ultimasTentativas.set(chave, Date.now());

    if (message.plataforma === 'stoat') {
      await message.reply(`${EMOJI.info} No Stoat o Global não usa webhook.\n-# As mensagens chegam direto no canal.`);
      return;
    }

    const { destino, modo } = await destinoDaConexao(conexao);

    if (modo !== 'webhook') {
      await message.reply(`${EMOJI.info} A **${conexao.nome}** está no modo embed.\n-# Para ativar o webhook, use \`${PREFIXO}config modo webhook\`.`);
      return;
    }

    const resultado = await gerenciadorDaPlataforma(message).verificarWebhook(destino);

    if (resultado.ok) {
      if (conexao.tipo === 'global') registrarSucessoDestino(conexao.guildId);
      log.ok('ATUALIZAR', descreverContexto(message));
      await message.reply(`${EMOJI.sucesso} O webhook está configurado neste canal.\n-# Use \`${PREFIXO}config\` para conferir a **${conexao.nome}**.`);
      return;
    }

    if (resultado.limite) {
      await message.reply(`${emojis.error} Atingi o limite de requisições.\n-# Espere alguns segundos e use \`${PREFIXO}atualizar\` de novo.`);
      return;
    }

    log.warn('ATUALIZAR', `Webhook ainda indisponível | ${descreverContexto(message)}`);
    const dica = resultado.motivo?.replace(/\s+/g, ' ').trim() || 'Confira se tenho a permissão **Gerenciar Webhooks** neste canal.';
    await message.reply(`${EMOJI.erro} Não consegui criar o webhook.\n-# ${dica}`);
  }
};
