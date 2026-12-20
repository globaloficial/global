const { imagem } = require('../../services/imagens');
const Guild = require('../../models/Guild');
const { limparFalhasDestino, limparTopicosGlobais } = require('../../services/destinos');
const { idDoServidor } = require('../../util/ids');
const { log, errMsg, descreverContexto } = require('../../util/logger');
const { temPermissaoConfig } = require('../../services/permissoes');
const { origemAdulta } = require('../../services/filtros/adulto');
const { validarTopico, paiDoTopico } = require('../../services/chat/topicos');
const { pontePorCanal } = require('../../services/pontes');
const { sucesso, erro, info, SEM_PERMISSAO } = require('../../util/respostas');
const { PREFIXO, MODO_ENVIO } = require('../../config');
const { gerarConexao } = require('../../util/render/conectar');

const DASHBOARD = 'https://globalbot.site/dashboard';
const confirmacoes = new Map();

function textos(plataforma, atual = null) {
  const prefixo = plataforma === 'discord' ? '/' : PREFIXO;
  const aviso = atual?.pausado
    ? `O chat está pausado. Use ${prefixo}retomar para receber mensagens.`
    : 'Em alguns minutos, as mensagens vão aparecer aqui.';
  const filtros = `Confira os filtros de links e palavrões com ${prefixo}automod.`;
  const modo = plataforma === 'stoat'
    ? `Use ${prefixo}config para ajustar como as mensagens aparecem.`
    : (atual?.modoEnvio || MODO_ENVIO) === 'webhook'
      ? 'Para usar o modo webhook, conceda a permissão Gerenciar Webhooks.'
      : `Ative o modo webhook com ${prefixo}config modo webhook.`;
  return [aviso, filtros, modo];
}

function painel(aviso, filtros, modo) {
  return imagem('conectar', [aviso, filtros, modo], Infinity, () => gerarConexao(aviso, filtros, modo, DASHBOARD));
}

module.exports = {
  preparar(plataforma) {
    const [aviso, filtros, modo] = textos(plataforma);
    return painel(aviso, filtros, modo);
  },
  name: 'conectar',
  aliases: ['connect'],
  description: 'Define o canal atual como a conexão do chat global.',

  async execute(message, args = []) {
    if (args.length) return;
    const plataforma = message.plataforma || 'fluxer';
    const guildId = idDoServidor(message);
    if (!guildId) return;

    if (!(await temPermissaoConfig(message))) {
      log.warn('CONECTAR', `Permissão negada para ${descreverContexto(message)}`);
      await message.reply(SEM_PERMISSAO.canais);
      return;
    }

    if (!await validarTopico(message)) return;
    const canalId = String(message.channel.id);

    if (origemAdulta(message)) {
      log.warn('CONECTAR', `Canal 18+ recusado | ${descreverContexto(message)}`);
      await message.reply(erro(
        'Canal adulto bloqueado.',
        'Escolha um canal sem restrição de idade. [Saiba mais](<https://globalbot.site/privacidade>).'
      ));
      return;
    }

    const gId = String(guildId);
    const atual = await Guild.findOne({ guildId: gId, canalId: { $ne: null } }).lean();
    const ponte = await pontePorCanal(canalId);
    if (ponte || (atual && atual.canalId === canalId)) {
      await message.reply(erro(
        'Este canal já tem uma conexão ativa.',
        'Desconecte o canal ou escolha outro.'
      ));
      return;
    }

    const chave = plataforma + ':' + gId;
    if (atual) {
      const pedido = confirmacoes.get(chave);
      const autor = String(message.author.id);
      if (!pedido || pedido.autor !== autor || pedido.origem !== atual.canalId ||
          pedido.destino !== canalId || pedido.fim <= Date.now()) {
        const comando = plataforma === 'discord' ? '/conectar' : PREFIXO + 'conectar';
        const novo = { autor, origem: atual.canalId, destino: canalId, fim: Date.now() + 30000 };
        confirmacoes.set(chave, novo);
        setTimeout(() => {
          if (confirmacoes.get(chave) === novo) confirmacoes.delete(chave);
        }, 30000).unref();
        await message.reply(info(
          'O Global já está conectado em <#' + atual.canalId + '>.',
          'Repita `' + comando + '` aqui em até 30 segundos para transferir a conexão.'
        ));
        return;
      }
    }
    confirmacoes.delete(chave);
    let salvo;
    try {
      salvo = await Guild.findOneAndUpdate(
        { guildId: gId, canalId: atual?.canalId ?? null },
        { canalId, plataforma, canalPaiId: paiDoTopico(message) },
        { upsert: !atual, new: true }
      );
    } catch (e) {
      if (e.code !== 11000) throw e;
    }
    if (!salvo) {
      await message.reply(erro('A conexão mudou.', 'Confira o canal atual e tente de novo.'));
      return;
    }
    await limparTopicosGlobais(gId, canalId);
    limparFalhasDestino(gId);
    log.ok('CONECTAR', `Canal global ${atual ? `alterado (${atual.canalId} -> ${canalId})` : `definido (${canalId})`} | ${descreverContexto(message)}`);

    const [aviso, filtros, modo] = textos(plataforma, atual);
    const content = `-# [Acessar a dashboard](<${DASHBOARD}>)`;
    try {
      const data = await painel(aviso, filtros, modo);
      await message.reply({ content, files: [{ name: 'conectado.png', data }] });
    } catch (e) {
      log.warn('CONECTAR', `Falha ao enviar a imagem de conexão: ${errMsg(e)}`);
      await message.reply(sucesso('Canal conectado com sucesso', `${aviso} ${filtros} ${modo}\n${content}`));
    }
  }
};
