const { PREFIXO } = require('../../config');
const { temPermissaoConfig } = require('../../services/permissoes');
const { conexaoDoCanal } = require('../../services/conexoes');
const { EMOJI } = require('../../util/respostas');

async function obterConexao(message) {
  if (!message.channel) return null;

  if (!(await temPermissaoConfig(message))) {
    await message.reply(`${EMOJI.erro} Você precisa da permissão **Gerenciar canais**.\n-# Peça a um administrador para executar o comando.`);
    return null;
  }

  const conexao = await conexaoDoCanal(message);
  if (!conexao) {
    await message.reply(`${EMOJI.erro} Este canal não tem uma conexão.\n-# Use \`${PREFIXO}conectar\` para o chat global ou \`${PREFIXO}ponte\` para uma ponte privada.`);
  }
  return conexao;
}

module.exports = { obterConexao };
