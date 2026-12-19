const Painel = require('../models/Painel');
const { lerConfig, gravarConfig } = require('./configAlvo');
const { nomeDoServidor } = require('../plataformas');
const { gerarPainelConfig } = require('../util/render/painelConfig');
const { emojiParaAPI, mesmoEmoji, nomeDoCanal, urlDoIcone, guildDoPainel } = require('./painelImagem');
const { EMOJI } = require('../util/respostas');
const { PREFIXO } = require('../config');
const { log, errMsg } = require('../util/logger');

const ROTULO_PLATAFORMA = { fluxer: 'Fluxer', discord: 'Discord', stoat: 'Stoat' };

const OPCOES = [
  {
    chave: 'palavroes',
    emoji: EMOJI.privado,
    alteracao: (config) => ({ filtrarPalavroes: config.filtrarPalavroes !== true })
  },
  {
    chave: 'links',
    emoji: '<:linkm:1583498974118027267>',
    alteracao: (config) => ({ filtrarLinks: !config.filtrarLinks })
  }
];

function emojisDoPainel() {
  return OPCOES.map((opcao) => opcao.emoji);
}

function montarDados(config, { guildId, plataforma = 'fluxer', servidor = null, canal = null }) {
  const palavroes = config.filtrarPalavroes === true;
  const links = Boolean(config.filtrarLinks);
  const conectado = Boolean(config.canalId);
  const guild = guildDoPainel(guildId, servidor);

  return {
    servidor: {
      nome: (guild && guild.name) || nomeDoServidor(guildId, plataforma) || 'Servidor',
      plataforma: ROTULO_PLATAFORMA[plataforma] || plataforma,
      iconeUrl: urlDoIcone(guild)
    },
    titulo: 'Filtros',
    compacto: true,
    subtitulo: config.ponteId ? `Ponte ${config.ponteId}` : 'Conexão global',
    tiles: [
      { valor: palavroes ? 'Ativo' : 'Liberado', rotulo: 'Palavrões', tom: palavroes ? 'ok' : 'mudo' },
      { valor: links ? 'Ativo' : 'Liberado', rotulo: 'Links', tom: links ? 'ok' : 'mudo' },
      { valor: `${(palavroes ? 1 : 0) + (links ? 1 : 0)} / 2`, rotulo: 'Filtros ligados', tom: 'ok' },
      {
        valor: !conectado ? 'Desconectada' : config.pausado ? 'Pausada' : 'Ativa',
        rotulo: 'Conexão',
        tom: !conectado ? 'erro' : config.pausado ? 'aviso' : 'ok'
      }
    ],
    rotuloCanal: config.ponteId ? `Canal da ponte ${config.ponteId}` : 'Canal da conexão global',
    canal: nomeDoCanal(config, canal),
    itens: [
      { icone: 'privado', titulo: 'Filtro de palavrões', descricao: 'Bloqueia palavrões e linguagem inapropriada.', tipo: 'interruptor', ligado: palavroes },
      { icone: 'link', titulo: 'Filtro de links', descricao: 'Bloqueia links de outros servidores.', tipo: 'interruptor', ligado: links }
    ],
    aviso: `O filtro falhou? Responda à mensagem com ${PREFIXO}report.`,
    rodape: plataforma === 'discord' ? 'Use os botões para alterar.' : 'Reaja com os ícones para alterar.'
  };
}

async function gerarImagem(guildId, ponteId, contexto = {}) {
  const config = { ...(await lerConfig(guildId, ponteId)), guildId, ponteId };
  return gerarPainelConfig(montarDados(config, { guildId, ...contexto }));
}

async function publicar(canal, guildId, ponteId, contexto) {
  const imagem = await gerarImagem(guildId, ponteId, contexto);
  return canal.send({ files: [{ name: 'filtros.png', data: imagem }], allowedMentions: { parse: [] } });
}

async function reagirTodas(mensagem) {
  for (const emoji of emojisDoPainel()) await mensagem.react(emojiParaAPI(emoji));
}

async function abrirPainelAutomodImagem(message, guildId, ponteId = null) {
  let enviada = null;
  try {
    enviada = await publicar(message.channel, guildId, ponteId, {
      plataforma: message.plataforma || 'fluxer',
      servidor: message.guild,
      canal: message.channel
    });
    await Painel.updateOne(
      { messageId: String(enviada.id) },
      { $set: { guildId: String(guildId), ponteId, userId: String(message.author.id), tipo: 'automodimagem' } },
      { upsert: true }
    );
    await reagirTodas(enviada);
    return true;
  } catch (e) {
    if (enviada && typeof enviada.delete === 'function') await enviada.delete().catch(() => {});
    log.error('PAINEL', `Falha ao publicar o painel de filtros em imagem: ${errMsg(e)}`, e);
    return false;
  }
}

async function tratarReacaoAutomodImagem({ message, canal, painel, emoji }) {
  const opcao = OPCOES.find((o) => mesmoEmoji(emoji, o.emoji));
  if (!opcao) return false;

  const config = await lerConfig(painel.guildId, painel.ponteId);
  await gravarConfig(painel.guildId, painel.ponteId, opcao.alteracao(config));

  const destino = canal || message.channel;
  try {
    const nova = await publicar(destino, painel.guildId, painel.ponteId, { plataforma: 'fluxer', servidor: message.guild || destino.guild, canal: destino });
    await Painel.updateOne({ messageId: String(message.id) }, { $set: { messageId: String(nova.id) } });
    if (typeof message.delete === 'function') await message.delete().catch(() => {});
    await reagirTodas(nova);
  } catch (e) {
    log.error('PAINEL', `Filtro salvo, mas o painel em imagem ${message.id} não pôde ser atualizado`, e);
  }
  log.ok('PAINEL', `automodimagem ${opcao.chave} alterado por ${painel.userId} no servidor ${painel.guildId}`);
  return true;
}

module.exports = { abrirPainelAutomodImagem, tratarReacaoAutomodImagem, montarDados, emojisDoPainel };
