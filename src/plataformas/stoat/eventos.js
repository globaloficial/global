const { APRESENTACAO } = require('../../util/respostas');
const { espelharReacao, removerReacao } = require('../../services/reacoes');
const { PREFIXO } = require('../../config');
const { removerConexaoDeGuild } = require('../../services/destinos');
const { desconectarCanalRemovido, varrerCanaisInexistentes } = require('../../services/canaisRemovidos');
const { sincronizarEdicao } = require('../../services/chat/sincronizacao');
const { retransmitirMensagemGlobal } = require('../../services/chat/retransmissao');
const { aoApagarOriginal } = require('../../services/chat/exclusao');
const { tratarComando } = require('../../handlers/commandHandler');
const { log, errMsg, descreverContexto } = require('../../util/logger');
const api = require('./api');
const dados = require('./dados');
const { criarMensagemCompat, guildCompat } = require('./compat');
const { logServidorAdicionado } = require('../../services/logsGlobal');
const { tratarRespostaEnquete } = require('../../services/enquete/fluxo');
const { tratarReacaoPainelStoat } = require('./paineis');

const CATEGORIAS = ['conexao', 'geral'];

const COMANDOS_STOAT = new Set([
  'call', 'painel',
  'conectar', 'connect',
  'desconectar',
  'atualizar', 'refresh', 'tentar',
  'pausar',
  'retomar',
  'ponte', 'bridge', 'pontes',
  'config', 'configurar', 'configurações',
  'automod', 'moderacao',
  'botinfo', 'global',
  'ping',
  'perfil', 'profile',
  'report', 'denunciar',
  'ajuda', 'help', 'comandos',
  'enquete', 'poll',
  'verreacao', 'verreação', 'reacao', 'reação', 'inforeacao', 'inforeação'
]);

function comandoDisponivel(conteudo) {
  if (!conteudo.startsWith(PREFIXO)) return false;
  const nome = conteudo.slice(PREFIXO.length).trim().split(/\s+/)[0];
  return COMANDOS_STOAT.has((nome || '').toLowerCase());
}

async function aoCriarMensagem(raw) {
  if (raw.system || raw.webhook || !raw.author || raw.author === dados.meuId()) return;

  const canal = await dados.obterCanal(raw.channel);
  if (!canal) return;
  if (!canal.server) return require('../../services/suporte/stoat').responder(raw, canal);

  const autor = await dados.obterUsuario(raw.author);
  if (!autor || autor.bot || raw.masquerade) return;

  const message = await criarMensagemCompat(raw);
  const conteudo = raw.content ? raw.content.trim() : '';

  if (conteudo.toLowerCase().split(/\s+/)[0] === PREFIXO + 'vincular') {
    await message.reply('Envie `g.vincular` na minha DM para receber seu código de acesso.');
    return;
  }

  if (conteudo === `<@${dados.meuId()}>`) {
    log.info('MENCAO', descreverContexto(message));
    await message.channel.send(APRESENTACAO);
    return;
  }

  if (await require('../../services/call/interacoes').resposta(message)) return;
  if (await tratarRespostaEnquete(message)) return;

  if (comandoDisponivel(conteudo) && await tratarComando(message, conteudo, CATEGORIAS)) return;

  message.topico = await require('./topicos').vinculo(canal);
  const rota = await require('../../services/chat/topicos').rotaDaMensagem(message);
  if (rota) await retransmitirMensagemGlobal(message, rota.ponte, { grupoTopico: rota.grupoTopico });
}

async function aoAtualizarMensagem(evento) {
  const novo = evento.data || {};
  if (novo.content === undefined) return;
  await sincronizarEdicao(
    { content: null },
    { id: evento.id, content: novo.content, channelId: evento.channel, plataforma: 'stoat' }
  );
}

function emojiDaReacao(emojiId) {
  return dados.ehUlid(emojiId) ? { id: emojiId, name: null } : { id: null, name: emojiId };
}

async function dadosDaReacao(evento) {
  const usuario = evento.user_id === dados.meuId() ? null : await dados.obterUsuario(evento.user_id).catch(() => null);
  return {
    msgId: evento.id,
    emoji: emojiDaReacao(evento.emoji_id),
    emojiId: evento.emoji_id,
    usuarioId: evento.user_id,
    plataforma: 'stoat',
    bot: evento.user_id === dados.meuId() || Boolean(usuario && usuario.bot)
  };
}

async function aoEvento(evento) {
  if (evento.type === 'Bulk') {
    for (const item of evento.v || []) await aoEvento(item);
    return;
  }
  require('./voz').evento(evento);
  switch (evento.type) {
    case 'Authenticated':
      return;
    case 'Ready':
      dados.aplicarPronto(evento);
      require('./status').iniciar();
      log.ok('STOAT', `Pronto | ${(evento.servers || []).length} servidor(es)`);
      varrerCanaisInexistentes('stoat', (id) => api.obterCanalApi(id)).catch((e) => log.warn('LIMPEZA', `Falha na varredura de canais: ${errMsg(e)}`));
      return;
    case 'Message':
      await aoCriarMensagem(evento);
      return;
    case 'MessageUpdate':
      await aoAtualizarMensagem(evento);
      return;
    case 'MessageDelete':
      require('../../services/call/sessoes').mensagemRemovida('stoat', evento.id);
      await aoApagarOriginal(evento.id);
      return;
    case 'BulkMessageDelete':
      for (const id of evento.ids || []) await aoEvento({ type: 'MessageDelete', id });
      return;
    case 'MessageReact': {
      const reacao = await dadosDaReacao(evento);
      if (await require('../../services/call/interacoes').reacao(reacao)) return;
      if (await tratarReacaoPainelStoat(evento)) return;
      await espelharReacao(reacao);
      return;
    }
    case 'MessageUnreact': {
      const reacao = await dadosDaReacao(evento);
      if (!reacao.bot) await removerReacao(reacao);
      return;
    }
    case 'ServerCreate':
      dados.guardarServidor(evento.server);
      logServidorAdicionado('stoat', guildCompat(evento.server));
      for (const canal of evento.channels || []) dados.guardarCanal(canal);
      return;
    case 'ServerUpdate':
      dados.atualizarServidor(evento.id, evento.data, evento.clear);
      return;
    case 'ServerDelete':
      require('../../services/call/sessoes').canalRemovido('stoat', '', evento.id);
      dados.removerServidor(evento.id);
      await removerConexaoDeGuild(evento.id);
      return;
    case 'ServerMemberLeave':
      dados.esquecerMembro(evento.id, evento.user);
      if (evento.user === dados.meuId()) {
        require('../../services/call/sessoes').canalRemovido('stoat', '', evento.id);
        dados.removerServidor(evento.id);
        await removerConexaoDeGuild(evento.id);
      }
      return;
    case 'ServerMemberUpdate':
      dados.esquecerMembro(evento.id.server, evento.id.user);
      return;
    case 'ChannelCreate':
      dados.guardarCanal(evento);
      return;
    case 'ChannelUpdate':
      dados.atualizarCanal(evento.id, evento.data, evento.clear);
      return;
    case 'ChannelDelete':
      require('../../services/call/sessoes').canalRemovido('stoat', evento.id);
      dados.removerCanal(evento.id);
      await desconectarCanalRemovido(evento.id, 'stoat');
      return;
    case 'UserUpdate':
      dados.atualizarUsuario(evento.id, evento.data, evento.clear);
      return;
    default:
      return;
  }
}

function protegido(evento) {
  return aoEvento(evento).catch((e) => log.error('STOAT', `Erro no evento ${evento.type}: ${errMsg(e)}`, e));
}

async function carregarIdentidade() {
  const eu = await api.euMesmo();
  dados.definirEu(eu);
  return eu;
}

module.exports = { aoEvento: protegido, carregarIdentidade, comandoDisponivel, COMANDOS_STOAT };
