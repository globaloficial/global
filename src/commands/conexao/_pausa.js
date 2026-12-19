const { log, descreverContexto } = require('../../util/logger');
const { definirPausa } = require('../../services/conexoes');
const { PREFIXO } = require('../../config');
const { EMOJI } = require('../../util/respostas');
const { emojis } = require('../../util/emojis');
const { obterConexao } = require('./_conexao');

async function alternarPausa(message, pausar) {
  const conexao = await obterConexao(message);
  if (!conexao) return;

  const dica = pausar
    ? `Use \`${PREFIXO}retomar\` para voltar a conversar.`
    : `Use \`${PREFIXO}pausar\` se precisar de uma pausa.`;

  if (conexao.pausado === pausar) {
    const estado = pausar ? 'pausada' : 'ativa';
    await message.reply(`${emojis.error} A **${conexao.nome}** já está ${estado}.\n-# ${dica}`);
    return;
  }

  await definirPausa(conexao, pausar);
  log.ok(pausar ? 'PAUSAR' : 'RETOMAR', descreverContexto(message));

  const acao = pausar ? 'Pausei' : 'Retomei';
  await message.reply(`${EMOJI.sucesso} ${acao} a **${conexao.nome}** neste canal.\n-# ${dica}`);
}

module.exports = { alternarPausa };
