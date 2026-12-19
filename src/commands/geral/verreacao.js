const { imagem } = require('../../services/imagens');
const { gerarReacoes } = require('../../util/render/reacoes');
const { PREFIXO } = require('../../config');
const MensagemGlobal = require('../../models/MensagemGlobal');
const ReacaoGlobal = require('../../models/ReacaoGlobal');
const { obterPlataforma } = require('../../plataformas');
const { previaDaMensagem } = require('../../services/chat/retransmissao');
const { urlDoPerfil } = require('../../services/chat/mensagem');
const { erroSimples, erro } = require('../../util/respostas');
const { linkDaMensagem } = require('../../util/linkMensagem');

const POR_PAGINA = 8;
const BARRA = '<:reply_l:1573758153441419265><:reply_r:1573758251432935424>';
const ROTULO_PLATAFORMA = { fluxer: 'Fluxer', discord: 'Discord', stoat: 'Stoat' };

function etiqueta(plataforma, daPlataforma) {
  return plataforma === daPlataforma ? '' : `[${ROTULO_PLATAFORMA[plataforma] || plataforma}] `;
}

function agrupar(reacoes) {
  const grupos = new Map();
  for (const { plataforma, usuarioId, emoji } of reacoes) {
    const chave = `${plataforma}:${usuarioId}`;
    if (!grupos.has(chave)) grupos.set(chave, { plataforma, usuarioId, emojis: [] });
    grupos.get(chave).emojis.push(emoji);
  }
  const linhas = [];
  for (const pessoa of grupos.values()) {
    for (let i = 0; i < pessoa.emojis.length; i += 4) {
      linhas.push({ ...pessoa, emojis: pessoa.emojis.slice(i, i + 4) });
    }
  }
  return linhas;
}

async function perfil(pessoa) {
  const { plataforma, usuarioId } = pessoa;
  let usuario;
  try {
    usuario = await obterPlataforma(plataforma).buscarUsuario(usuarioId);
  } catch {
    usuario = null;
  }
  return {
    ...pessoa,
    nome: usuario?.globalName || usuario?.displayName || usuario?.username || 'Usuário desconhecido',
    avatar: usuario?.displayAvatarURL?.({ size: 128, extension: 'png', forceStatic: true }),
    rede: ROTULO_PLATAFORMA[plataforma] || plataforma
  };
}

function nomeComLink(nome, plataforma, usuarioId) {
  const limpo = String(nome).replace(/[[\]]/g, '');
  const url = urlDoPerfil(plataforma, usuarioId);
  return url ? `[${limpo}](${url})` : limpo;
}

module.exports = {
  name: 'verreacao',
  aliases: ['verreação', 'reacao', 'reação', 'inforeacao', 'inforeação'],
  description: 'Mostra quem reagiu à mensagem do Global que você respondeu.',

  async execute(message, args = []) {
    const plataforma = message.plataforma || 'fluxer';
    const refId = message.messageReference && message.messageReference.messageId;

    if (!refId) {
      await message.reply(erroSimples(
        'Faltou selecionar a mensagem.',
        `Responda à mensagem do Global com \`${PREFIXO}verreação\`.`
      ));
      return;
    }

    const linha = await MensagemGlobal.findOne({ msgId: String(refId) }).lean();
    if (!linha) {
      await message.reply(erro(
        'Mensagem inválida',
        'Responda a uma mensagem enviada pelo Global.'
      ));
      return;
    }

    const reacoes = await ReacaoGlobal.find({ grupoId: linha.grupoId }).sort({ criadoEm: 1, _id: 1 }).lean();
    if (reacoes.length === 0) {
      await message.reply(erroSimples(
        'Nenhuma reação registrada.',
        'Reaja à mensagem e tente de novo.'
      ));
      return;
    }

    const origem = linha.msgId === linha.grupoId
      ? linha
      : (await MensagemGlobal.findOne({ msgId: linha.grupoId }).lean()) || linha;
    const previa = await previaDaMensagem(message, refId, origem);
    const nomeOrigem = previa.nome || 'Usuário desconhecido';
    const texto = previa.texto || 'mensagem';
    const trecho = `[${texto.replace(/[[\]]/g, '')}](${linkDaMensagem(plataforma, message, refId)})`;
    const autorOrigem = nomeComLink(nomeOrigem, origem.plataforma, origem.autorId);
    const cabecalho = `-# ${BARRA}${etiqueta(origem.plataforma, plataforma)}${autorOrigem}: ${trecho}`;

    const linhas = agrupar(reacoes);
    const paginas = Math.ceil(linhas.length / POR_PAGINA);
    const pagina = Math.max(1, Math.min(paginas, parseInt(args[0], 10) || 1));
    const inicio = (pagina - 1) * POR_PAGINA;
    const selecionados = linhas.slice(inicio, inicio + POR_PAGINA);
    const chave = [plataforma, refId, nomeOrigem, texto, selecionados, reacoes.length, pagina, paginas];
    const comando = `${PREFIXO}verreacao`;
    const opcoes = { allowedMentions: { parse: [] } };
    try {
      const data = await imagem('reacoes', chave, 10000, async () => {
        const pessoas = await Promise.all(selecionados.map(perfil));
        return gerarReacoes({
          pessoas, previa: { nome: nomeOrigem, texto }, total: reacoes.length, pagina, paginas, comando
        });
      });
      await message.reply({ ...opcoes, files: [{ name: 'reacoes.png', data }] });
    } catch {
      const pessoas = await Promise.all(selecionados.map(perfil));
      const lista = pessoas.map((p) =>
        `${etiqueta(p.plataforma, plataforma)}${nomeComLink(p.nome, p.plataforma, p.usuarioId)}: ${p.emojis.join(' ')}`
      );
      if (pagina < paginas) lista.push(`-# Próxima página: ${comando} ${pagina + 1}`);
      await message.reply({ ...opcoes, content: [cabecalho, ...lista].join('\n') });
    }
  }
};
