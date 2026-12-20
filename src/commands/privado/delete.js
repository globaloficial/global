const { DONO_ID, MUBI_ID, PREFIXO } = require('../../config');
const MensagemGlobal = require('../../models/MensagemGlobal');
const { plataformaDaMensagem } = require('../../plataformas');
const { aguardarRegistro } = require('../../services/chat/retransmissao');
const { apagarCopiasDoGrupo } = require('../../services/chat/sincronizacao');
const { info, erro, sucesso } = require('../../util/respostas');

module.exports = {
  name: 'delete',
  description: 'Remove as cópias da mensagem respondida.',

  async execute(message) {
    if (plataformaDaMensagem(message) !== 'fluxer' || ![DONO_ID, MUBI_ID].includes(String(message.author.id))) return;
    const ref = message.messageReference?.messageId;
    if (!ref) return message.reply(info('Responda à mensagem que deseja remover.', 'Use `' + PREFIXO + 'delete` na resposta.'));

    await aguardarRegistro(ref);
    const alvo = await MensagemGlobal.findOne({
      msgId: String(ref), plataforma: 'fluxer', canalId: String(message.channel.id)
    }).lean();
    if (!alvo) return message.reply(erro('Mensagem não encontrada.', 'Responda a uma mensagem recente do Global neste canal.'));

    const { grupoId } = alvo;
    await apagarCopiasDoGrupo(grupoId, { preservarOriginal: true });
    const pendentes = await MensagemGlobal.countDocuments({ grupoId, msgId: { $ne: grupoId } });
    if (pendentes) {
      return message.reply(erro('Não consegui apagar todas as cópias.', 'Cópias pendentes: ' + pendentes + '. Verifique as permissões do Global.'));
    }
    return message.reply(sucesso('Todas as cópias foram removidas.', 'A mensagem original foi mantida.'));
  }
};
