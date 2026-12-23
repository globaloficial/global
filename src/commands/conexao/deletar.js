const { DONO_ID, MUBI_ID, PREFIXO } = require('../../config');
const Ponte = require('../../models/Ponte');
const { paiDoTopico } = require('../../services/chat/topicos');
const MensagemGlobal = require('../../models/MensagemGlobal');
const { plataformaDaMensagem } = require('../../plataformas');
const { aguardarRegistro } = require('../../services/chat/retransmissao');
const { apagarCopiasDoGrupo } = require('../../services/chat/sincronizacao');
const { info, erro, sucesso } = require('../../util/respostas');

async function donoDaPonte(message, alvo) {
  if (!alvo.ponteId) return false;
  const ponte = await Ponte.findOne({ codigo: alvo.ponteId, donoId: String(message.author.id) }).lean();
  if (!ponte || alvo.criadoEm < ponte.criadoEm) return false;
  const origem = ponte.participantes.find(p => p.guildId === ponte.donoGuildId);
  if (!origem || (origem.plataforma || 'fluxer') !== alvo.plataforma) return false;
  const pai = paiDoTopico(message);
  return ponte.participantes.some(p => p.guildId === alvo.guildId &&
    (p.plataforma || 'fluxer') === alvo.plataforma && (p.canalId === alvo.canalId || p.canalId === pai));
}

module.exports = {
  name: 'deletar',
  aliases: ['delete'],
  description: 'Remove as cópias da mensagem respondida.',

  async execute(message) {
    const plataforma = plataformaDaMensagem(message);
    const acessoGlobal = plataforma === 'fluxer' && [DONO_ID, MUBI_ID].includes(String(message.author.id));
    const ref = message.messageReference?.messageId;
    if (!ref) return message.reply(info('Responda à mensagem que deseja remover.', 'Use `' + PREFIXO + 'deletar` na resposta.'));

    await aguardarRegistro(ref);
    const alvo = await MensagemGlobal.findOne({
      $or: [{ msgId: String(ref) }, { anexosExtras: String(ref) }],
      plataforma, guildId: String(message.guildId || message.guild?.id), canalId: String(message.channel.id)
    }).lean();
    if (!acessoGlobal && (!alvo || !await donoDaPonte(message, alvo))) return;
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
