const { log, descreverContexto } = require('../../util/logger');
const { obterConexao } = require('./_conexao');
const { desligar } = require('../../services/conexoes');
const { PREFIXO } = require('../../config');
const { EMOJI } = require('../../util/respostas');

module.exports = {
  name: 'desconectar',
  aliases: [],
  description: 'Desconecta a conexão deste canal.',

  async execute(message) {
    const conexao = await obterConexao(message);
    if (!conexao) return;

    await desligar(conexao);
    log.ok('DESCONECTAR', `${conexao.nome} desconectada | ${descreverContexto(message)}`);
    const dica = conexao.tipo === 'ponte'
      ? `Use \`${PREFIXO}ponte\` para criar ou entrar em outra ponte.`
      : `Use \`${PREFIXO}conectar\` para conectar este canal de novo.`;
    await message.reply(`${EMOJI.sucesso} Desconectei este canal da **${conexao.nome}**.\n-# ${dica}`);
  }
};
