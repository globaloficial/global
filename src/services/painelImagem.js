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
  return !(config.ocultarServidor && config.ocultarPerfil);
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
  if (config.plataforma === 'stoat') return { valor: 'Não usado', tom: 'mudo' };
  if (!webhook) return { valor: 'Desligado', tom: 'mudo' };
  if (config.webhookId && config.webhookCanalId === config.canalId) return { valor: 'Ativo', tom: 'ok' };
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

function nomeDoServidorAtual(config, guildId, plataforma, servidorAtual) {
  if (servidorAtual && servidorAtual.name) return servidorAtual.name;
  try {
    const guild = client.guilds && client.guilds.get ? client.guilds.get(String(guildId)) : null;
    if (guild && guild.name) return guild.name;
  } catch (_) {
    return nomeDoServidor(guildId, plataforma) || 'Servidor';
  }
  return nomeDoServidor(guildId, plataforma) || 'Servidor';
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
  const modo = !webhook ? 'Embed' : plataforma === 'stoat' ? 'Máscara' : 'Webhook';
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
    { icone: 'cartao', titulo: 'Outros servidores', descricao: 'Mostra a info dos outros aqui.', tipo: 'interruptor', ligado: !config.ocultarInfoRecebida }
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

async function gerarImagem(guildId, ponteId, contexto = {}) {
  const config = { ...(await lerConfig(guildId, ponteId)), guildId, ponteId };
  return gerarPainelConfig(montarDados(config, { guildId, ...contexto }));
}

async function publicar(canal, guildId, ponteId, contexto) {
  const imagem = await gerarImagem(guildId, ponteId, contexto);
  const enviada = await canal.send({ files: [{ name: 'configuracoes.png', data: imagem }], allowedMentions: { parse: [] } });
  return enviada;
}

async function reagirTodas(mensagem) {
  for (const emoji of emojisDoPainel()) await mensagem.react(emojiParaAPI(emoji));
}

async function abrirPainelImagem(message, guildId, ponteId = null) {
  let enviada = null;
  try {
    enviada = await publicar(message.channel, guildId, ponteId, {
      plataforma: message.plataforma || 'fluxer',
      servidor: message.guild,
      canal: message.channel
    });
    await Painel.updateOne(
      { messageId: String(enviada.id) },
      { $set: { guildId: String(guildId), ponteId, userId: String(message.author.id), tipo: 'configimagem' } },
      { upsert: true }
    );
    await reagirTodas(enviada);
    return true;
  } catch (e) {
    if (enviada && typeof enviada.delete === 'function') await enviada.delete().catch(() => {});
    log.error('PAINEL', `Falha ao publicar o painel em imagem: ${errMsg(e)}`, e);
    return false;
  }
}

async function tratarReacaoImagem({ message, canal, painel, emoji }) {
  const opcao = opcoesDoPainel().find((o) => mesmoEmoji(emoji, o.emoji));
  if (!opcao) return false;

  const config = await lerConfig(painel.guildId, painel.ponteId);
  await gravarConfig(painel.guildId, painel.ponteId, opcao.alteracao(config));

  const destino = canal || message.channel;
  try {
    const nova = await publicar(destino, painel.guildId, painel.ponteId, { plataforma: 'fluxer', canal: destino });
    await Painel.updateOne({ messageId: String(message.id) }, { $set: { messageId: String(nova.id) } });
    if (typeof message.delete === 'function') await message.delete().catch(() => {});
    await reagirTodas(nova);
  } catch (e) {
    log.error('PAINEL', `Configuração salva, mas o painel em imagem ${message.id} não pôde ser atualizado`, e);
  }
  log.ok('PAINEL', `configimagem ${opcao.chave} alterado por ${painel.userId} no servidor ${painel.guildId}`);
  return true;
}

module.exports = { abrirPainelImagem, tratarReacaoImagem, emojisDoPainel, opcoesDoPainel, montarDados, mesmoEmoji, emojiParaAPI, nomeDoCanal, urlDoIcone, guildDoPainel };
