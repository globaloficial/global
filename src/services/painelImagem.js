const { reagir } = require('./controlePainel');
const { editarMensagem } = require('./entrega/transporte');
const { enfileirar, statusDe } = require('./entrega/fila');
const { erro } = require('../util/respostas');
const { obterIconeServidor } = require('./chat/mensagem');
const { client } = require('../lib/client');
const { MODO_ENVIO, PREFIXO } = require('../config');
const Painel = require('../models/Painel');
const { lerConfig, gravarConfig } = require('./configAlvo');
const { nomeDoServidor } = require('../plataformas');
const { gerarPainelConfig } = require('../util/render/painelConfig');
const { log, errMsg } = require('../util/logger');

const ROTULO_PLATAFORMA = { fluxer: 'Fluxer', discord: 'Discord', stoat: 'Stoat' };
const PADRAO_CUSTOMIZADO = /^<a?:([^:]+):(\d+)>$/;

function modoDoServidor(config) {
  return config.modoEnvio || MODO_ENVIO;
}

function infoVisivel(config) {
  return !config.ocultarServidor || (modoDoServidor(config) !== 'webhook' && !config.ocultarPerfil);
}

function emojiParaAPI(emoji) {
  const m = String(emoji).match(PADRAO_CUSTOMIZADO);
  return m ? `${m[1]}:${m[2]}` : emoji;
}

function mesmoEmoji(recebido, configurado) {
  const custom = String(configurado).match(PADRAO_CUSTOMIZADO);
  if (!custom) return false;
  if (recebido && typeof recebido === 'object') return String(recebido.id) === custom[2];
  return String(recebido || '').endsWith(`:${custom[2]}`);
}

const OPCOES = [
  {
    chave: 'modo',
    emoji: '<:chat1fill:1569877160041132032>',
    alteracao: (config) => ({ modoEnvio: modoDoServidor(config) === 'webhook' ? 'embed' : 'webhook' })
  },
  {
    chave: 'icone',
    emoji: '<:imagecirclefill1:1583193120206487552>',
    alteracao: (config) => ({ mostrarIcone: !config.mostrarIcone })
  },
  {
    chave: 'info',
    emoji: '<:information2fill:1562606683371339784>',
    alteracao: (config) => {
      const esconder = infoVisivel(config);
      return { ocultarServidor: esconder, ocultarPerfil: esconder };
    }
  },
  {
    chave: 'recebidas',
    emoji: '<:infocardfill1:1583194225292349440>',
    alteracao: (config) => ({ ocultarInfoRecebida: !config.ocultarInfoRecebida })
  }
];

function opcoesDoPainel() {
  return OPCOES;
}

function emojisDoPainel() {
  return OPCOES.map((opcao) => opcao.emoji);
}

function estadoDoWebhook(config, webhook) {
  if (!webhook) return { valor: 'Desligado', tom: 'mudo' };
  if (config.webhookId && config.webhookCanalId === (config.canalPaiId || config.canalId)) return { valor: 'Ativo', tom: 'ok' };
  return { valor: 'Pendente', tom: 'mudo' };
}

function nomeDoCanal(config, canalAtual) {
  if (!config.canalId) return 'Não conectado';
  if (canalAtual && String(canalAtual.id) === String(config.canalId) && canalAtual.name) return `#${canalAtual.name}`;
  try {
    const canal = client.channels && client.channels.get ? client.channels.get(String(config.canalId)) : null;
    if (canal && canal.name) return `#${canal.name}`;
  } catch (_) {
    return 'Canal conectado';
  }
  return 'Canal conectado';
}

function urlDoIcone(guild) {
  if (guild && typeof guild.iconURL === 'function') {
    try {
      const url = guild.iconURL({ extension: 'png', forceStatic: true, size: 128 });
      if (url) return url;
    } catch (_) {}
  }
  return obterIconeServidor(guild);
}

function guildDoPainel(guildId, servidorAtual) {
  if (servidorAtual) return servidorAtual;
  try {
    return client.guilds && client.guilds.get ? client.guilds.get(String(guildId)) : null;
  } catch (_) {
    return null;
  }
}

function montarDados(config, { guildId, plataforma = 'fluxer', servidor = null, canal = null }) {
  const webhook = modoDoServidor(config) === 'webhook';
  const conectado = Boolean(config.canalId);
  const privada = Boolean(config.ponteId);
  const discord = plataforma === 'discord';
  const modo = !webhook ? 'Embed' : 'Webhook';
  const instrucao = discord ? 'Use os botões para alterar.' : 'Reaja com os ícones para alterar.';
  const descricaoIcone = plataforma === 'stoat' ? 'Exibe o ícone em outras plataformas.' : 'Aparece no rodapé dos embeds.';
  const estado = estadoDoWebhook({ ...config, plataforma }, webhook);
  const filtros = (config.filtrarPalavroes === true ? 1 : 0) + (config.filtrarLinks ? 1 : 0);
  const guild = guildDoPainel(guildId, servidor);

  const tiles = [
    {
      valor: !conectado ? 'Desconectada' : config.pausado ? 'Pausada' : 'Ativa',
      rotulo: 'Conexão',
      tom: !conectado ? 'erro' : config.pausado ? 'aviso' : 'ok'
    },
    { valor: modo, rotulo: 'Modo de envio', tom: 'ok' },
    { valor: estado.valor, rotulo: 'Estado do webhook', tom: estado.tom },
    privada
      ? { valor: infoVisivel(config) ? 'Visível' : 'Oculta', rotulo: 'Info das mensagens', tom: 'ok' }
      : { valor: `${filtros} / 2`, rotulo: 'Filtros ligados', tom: 'ok' }
  ];

  const itens = [
    { icone: 'chat', titulo: 'Modo de envio', descricao: 'Como as mensagens chegam aqui.', tipo: 'valor', valor: modo, tom: 'ok' },
    {
      icone: 'imagem',
      titulo: 'Ícone do servidor',
      descricao: webhook ? `Indisponível no modo ${modo.toLowerCase()}.` : descricaoIcone,
      tipo: 'interruptor',
      ligado: !webhook && Boolean(config.mostrarIcone),
      desativado: webhook
    },
    { icone: 'info', titulo: 'Informações', descricao: 'Servidor e perfil em cada mensagem.', tipo: 'interruptor', ligado: infoVisivel(config) },
    { icone: 'cartao', titulo: 'Outros servidores', descricao: 'Somente no modo webhook.', tipo: 'interruptor', ligado: !webhook || !config.ocultarInfoRecebida, desativado: !webhook }
  ];

  return {
    servidor: {
      nome: (guild && guild.name) || nomeDoServidor(guildId, plataforma) || 'Servidor',
      plataforma: ROTULO_PLATAFORMA[plataforma] || plataforma,
      iconeUrl: urlDoIcone(guild)
    },
    titulo: 'Configurações',
    subtitulo: privada ? `Ponte ${config.ponteId}` : 'Conexão global',
    tiles,
    rotuloCanal: privada ? `Canal da ponte ${config.ponteId}` : 'Canal da conexão global',
    canal: nomeDoCanal(config, canal),
    itens,
    rodape: privada ? instrucao : `${instrucao} Filtros em ${discord ? '/' : PREFIXO}automod.`
  };
}

function criarPainel(tipo, nome, opcoes, montar) {
  async function arquivo(guildId, ponteId, contexto) {
    const config = { ...(await lerConfig(guildId, ponteId)), guildId, ponteId };
    const dados = montar(config, { guildId, plataforma: 'fluxer', ...contexto });
    return { name: nome, data: await gerarPainelConfig(dados, guildId) };
  }

  async function publicar(canal, anexo) {
    return enfileirar(canal.id, () => canal.send({
      files: [anexo], allowedMentions: { parse: [] }
    }), { prioridade: 'baixa' });
  }

  async function controles(canal, enviada) {
    const emojis = opcoes.map((o) => emojiParaAPI(o.emoji));
    const falhas = await reagir('fluxer', canal.id, enviada.id, emojis, (emoji) => enviada.react(emoji));
    if (falhas && enviada.reply) {
      await enviada.reply(erro('Algumas reações estão indisponíveis.', 'Tente novamente em instantes.')).catch(() => {});
    }
  }

  async function abrir(message, guildId, ponteId = null) {
    let enviada;
    try {
      const anexo = await arquivo(guildId, ponteId, { servidor: message.guild, canal: message.channel });
      enviada = await publicar(message.channel, anexo);
      await Painel.updateOne(
        { messageId: String(enviada.id) },
        { $set: { guildId: String(guildId), ponteId, userId: String(message.author.id), tipo } },
        { upsert: true }
      );
    } catch (e) {
      if (enviada?.delete) await enviada.delete().catch(() => {});
      log.error('PAINEL', `Falha ao publicar ${tipo}: ${errMsg(e)}`, e);
      return false;
    }
    await controles(message.channel, enviada);
    return true;
  }

  async function alterar({ message, canal, painel, emoji }) {
    const opcao = opcoes.find((o) => mesmoEmoji(emoji, o.emoji));
    if (!opcao) return false;
    const { guildId, ponteId, userId } = painel;
    const config = await lerConfig(guildId, ponteId);
    if (opcao.chave === 'recebidas' && modoDoServidor(config) !== 'webhook') return false;
    await gravarConfig(guildId, ponteId, opcao.alteracao(config));
    const destino = canal || message.channel;
    try {
      const anexo = await arquivo(guildId, ponteId, { servidor: message.guild || destino.guild, canal: destino });
      let editada = false;
      if (typeof message.removeReaction === 'function') {
        try {
          await editarMensagem(destino.id, message.id, { embeds: [] }, [anexo]);
          editada = true;
        } catch (e) {
          if (![400, 405, 415].includes(statusDe(e))) throw e;
        }
      }
      if (editada) {
        await enfileirar(destino.id, () => message.removeReaction(emojiParaAPI(opcao.emoji), userId),
          { prioridade: 'baixa', idempotente: true });
      } else {
        const nova = await publicar(destino, anexo);
        const resultado = await Painel.updateOne({ messageId: String(message.id) }, { $set: { messageId: String(nova.id) } });
        if (!resultado.matchedCount) {
          if (nova.delete) await nova.delete().catch(() => {});
          return true;
        }
        if (message.delete) await message.delete().catch(() => {});
        await controles(destino, nova);
      }
    } catch (e) {
      log.error('PAINEL', `Alteração salva, mas o painel ${message.id} não pôde ser atualizado`, e);
      if (message.reply) await message.reply(erro('Alteração salva.', 'Abra o painel de novo para ver a mudança.')).catch(() => {});
    }
    return true;
  }

  return { abrir, alterar };
}

const { abrir: abrirPainelImagem, alterar: tratarReacaoImagem } = criarPainel('configimagem', 'configuracoes.png', OPCOES, montarDados);

module.exports = { criarPainel, abrirPainelImagem, tratarReacaoImagem, emojisDoPainel, opcoesDoPainel, montarDados, mesmoEmoji, emojiParaAPI, nomeDoCanal, urlDoIcone, guildDoPainel };
