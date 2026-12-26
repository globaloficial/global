const { descricaoEmbed, nomeServidor: limparServidor } = require('../../services/chat/midia');
const { separarGif, textoWebhook, partesEmbed } = require('../../services/chat/anexos');
const { reagir: reagirEnquete } = require('../../services/controlePainel');
const { nomeAutor, tituloEmbed } = require('../../services/dashboard/layout');
const { MODO_ENVIO } = require('../../config');
const { log, errMsg } = require('../../util/logger');
const { ehRateLimit, marcarEnvio } = require('../../util/ratelimit');
const api = require('./api');
const { imagemDoEmoji } = require('./emojis');
const webhooks = require('./webhooks');
const dados = require('./dados');
const fila = require('./fila');
const { criarMensagemCompat, criarUsuarioCompat, enviarComArquivos, emojiDaReacao } = require('./compat');
const { CONTEUDO_MAX, limitar, limparTexto, corHex, embedParaStoat } = require('./texto');

const NOME_MASCARA_MAX = 32;
const TITULO_EMBED_MAX = 100;
const MAX_ANEXOS = 5;
const MARCADOR_MASCARA = 'masquerade';

function escaparItalico(texto) {
  return String(texto).replace(/[\\*_]/g, '\\$&');
}

function rodapeDe(info) {
  const partes = [];
  const servidor = limparServidor(info.nomeServidor);
  if (!info.ocultarServidor && servidor) partes.push(escaparItalico(servidor));
  if (!info.ocultarPerfil && info.perfilUrl) partes.push(`[Ver perfil](<${info.perfilUrl}>)`);
  return partes.length ? `*${partes.join(' · ')}*` : '';
}

function citacao(previaReply, nomeReply) {
  if (!previaReply) return '';
  return `> **${nomeReply || 'Alguém'}**: ${previaReply}`;
}

function textoComRodape(info, conteudo, links, extras = []) {
  const rodape = rodapeDe(info);
  const miolo = [...extras, conteudo || '', ...links].filter(Boolean).join('\n');
  const limite = CONTEUDO_MAX - rodape.length - 1;
  const corpo = miolo.length > limite ? `${miolo.slice(0, limite - 1)}…` : miolo;
  return [corpo, rodape].filter(Boolean).join('\n');
}

function embedDe(info, conteudo, links, rotulo, extras = []) {
  const titulo = tituloEmbed({ ...info, rotuloOrigem: info.rotuloOrigem || rotulo }, TITULO_EMBED_MAX);
  const rodape = info.ocultarServidor ? '' : `*${escaparItalico(limparServidor(info.nomeServidor))}*`;
  const descricao = [...extras, conteudo || '', ...links, rodape].filter(Boolean).join('\n');
  const embed = { title: limitar(titulo, TITULO_EMBED_MAX) };
  if (descricao) embed.description = limitar(descricao, CONTEUDO_MAX);
  if (info.avatarUrl) embed.icon_url = info.avatarUrl;
  if (!info.ocultarPerfil && info.perfilUrl) embed.url = info.perfilUrl;
  const cor = corHex(info.corEmbed);
  if (cor) embed.colour = cor;
  return embed;
}

function criarPreparo({ message, info, obterAnexos, conteudo, rotulo }) {
  return { message, info, anexos: obterAnexos, conteudo, rotulo };
}

async function subirAnexos(anexos, emojis) {
  const ids = [];
  const links = [...anexos.links];
  async function enviar(arquivos, emoji = false) {
    for (const arquivo of arquivos) {
      const nome = arquivo.name || arquivo.filename || 'arquivo';
      const base = nome.replace(/\.[^.]+$/, '');
      try {
        const dados = emoji ? await imagemDoEmoji(arquivo) : arquivo.data;
        ids.push(await api.enviarArquivo(dados, emoji ? base + '.png' : nome));
      } catch (e) {
        if (emoji) links.push(':' + base + ':');
        else if (arquivo.url) links.push(arquivo.url);
        log.warn('STOAT', 'Não consegui enviar o anexo ' + nome + ': ' + errMsg(e));
      }
    }
  }
  if (emojis) await enviar(emojis.antes, true);
  await enviar(anexos.arquivos);
  if (emojis) {
    await enviar(emojis.depois, true);
    for (const nome of emojis.falhas || []) links.push(':' + nome + ':');
  }
  return { ids, links };
}

function variacoes({ modo, gifIsolado, info, conteudo, rotulo, links, ids, separarRodape, mencao, alvoReply, previaReply, nomeReply }) {
  const lista = [];
  const comAnexos = (corpo) => (ids.length ? { ...corpo, attachments: ids } : corpo);
  const replies = alvoReply ? [{ id: alvoReply.msgId, mention: false }] : null;
  const cabecalhoMencao = mencao ? [mencao] : [];
  const citar = citacao(previaReply, nomeReply);
  const extrasNativo = cabecalhoMencao;
  const extrasCitado = [...cabecalhoMencao, ...(citar ? [citar] : [])];

  const corpoMascara = (extras, comResposta) => comAnexos({
    content: textoComRodape(separarRodape ? { ...info, ocultarPerfil: true, ocultarServidor: true } : info, conteudo, links, extras),
    masquerade: { name: nomeAutor({ ...info, rotuloOrigem: info.rotuloOrigem || rotulo }, NOME_MASCARA_MAX), ...(info.avatarUrl ? { avatar: info.avatarUrl } : {}) },
    ...(comResposta && replies ? { replies } : {})
  });

  const corpoEmbed = (extras, comResposta) => comAnexos({
    ...(mencao ? { content: mencao } : {}),
    embeds: [embedDe(info, conteudo, links, rotulo, extras.filter((e) => e !== mencao))],
    ...(comResposta && replies ? { replies } : {})
  });

  const corpoSimples = () => comAnexos({
    content: limitar(
      limparTexto([...extrasCitado, `**${info.authorText}**`, conteudo || '', ...links].filter(Boolean).join('\n')),
      CONTEUDO_MAX
    )
  });

  const principal = modo === 'webhook' ? corpoMascara : corpoEmbed;
  const marca = modo === 'webhook';

  lista.push({ corpo: principal(replies ? extrasNativo : extrasCitado, true), comReply: Boolean(replies), mascara: marca });
  if (replies) lista.push({ corpo: principal(extrasCitado, false), comReply: false, mascara: marca });
  if (gifIsolado) {
    lista.push({ corpo: { content: conteudo }, comReply: false, mascara: false });
    return lista;
  }
  if (modo === 'webhook') {
    lista.push({ corpo: corpoEmbed(extrasCitado, false), comReply: false, mascara: false });
  }
  lista.push({ corpo: corpoSimples(), comReply: false, mascara: false });
  return lista;
}

async function enviarComFallbacks(canalId, lista) {
  let ultimo;
  for (const variacao of lista) {
    try {
      const enviada = await api.enviarMensagem(canalId, variacao.corpo);
      return { enviada, variacao };
    } catch (e) {
      if (ehRateLimit(e)) throw e;
      ultimo = e;
      log.warn('STOAT', `Envio no canal ${canalId} falhou, tentando formato mais simples: ${errMsg(e)}`);
    }
  }
  throw ultimo;
}

async function entregar(destino, entrega) {
  const { preparo, mencao, alvoReply, previaReply, nomeReply } = entrega;
  const modo = (destino.modoEnvio || MODO_ENVIO) === 'webhook' ? 'webhook' : 'embed';
  marcarEnvio(destino.canalId);

  const anexos = await preparo.anexos();
  const emojis = preparo.rotulo && anexos.emojis;
  const embed = modo === 'embed';
  const { ids, links } = await subirAnexos(embed ? partesEmbed(anexos) : anexos, emojis);
  const extras = ids.splice(embed ? 0 : MAX_ANEXOS);
  const linksExtras = embed ? links.filter(l => /^https?:/.test(l)) : [];
  const separarRodape = !embed && (anexos.gifSo || anexos.gifs?.length > 0);
  const webhook = separarGif(preparo.message || {}, preparo.conteudo, anexos, rodapeDe(preparo.info));
  const conteudo = embed
    ? descricaoEmbed(preparo.message || {}, preparo.conteudo)
    : textoWebhook(webhook.conteudo, anexos);
  const gifIsolado = !embed && webhook.principalGif;
  const lista = variacoes({
    modo, gifIsolado,
    info: preparo.info,
    conteudo,
    separarRodape,
    rotulo: preparo.rotulo,
    links: links.filter(l => !linksExtras.includes(l)),
    ids,
    mencao: gifIsolado ? null : mencao,
    alvoReply,
    previaReply: gifIsolado ? null : previaReply,
    nomeReply
  });

  const nativo = modo === 'webhook' && destino.plataforma === 'stoat'
    ? await webhooks.enviar(destino, lista[0].corpo) : null;
  const { enviada, variacao } = nativo ? { enviada: nativo.enviada, variacao: lista[0] }
    : await enviarComFallbacks(destino.canalId, lista);
  if (!enviada || !enviada._id) throw new Error('Stoat não retornou a mensagem criada');

  const anexosExtras = [];
  try {
    const textos = [linksExtras.join('\n')];
    if (extras.length > MAX_ANEXOS) textos.length = Math.ceil(extras.length / MAX_ANEXOS);
    textos.push(...(embed ? anexos.gifs || [] : webhook.gifs));
    if (separarRodape && (variacao.mascara || gifIsolado) && webhook.rodape) textos.push(webhook.rodape);
    for (const texto of textos) {
      if (!texto && !extras.length) continue;
      const corpo = {
        ...(texto && { content: texto }),
        ...(extras.length && { attachments: extras.splice(0, MAX_ANEXOS) }),
        ...(!nativo && variacao.mascara && { masquerade: variacao.corpo.masquerade })
      };
      const parte = await api.enviarMensagem(destino.canalId, corpo);
      anexosExtras.push(parte._id);
    }
  } catch (e) {
    await Promise.allSettled(anexosExtras.map(id => api.apagarMensagem(destino.canalId, id)));
    if (nativo) await nativo.excluir().catch(() => {});
    else await api.apagarMensagem(destino.canalId, enviada._id).catch(() => {});
    throw e;
  }
  return {
    ...(anexosExtras.length ? { anexosExtras } : {}),
    guildId: destino.guildId,
    canalId: destino.canalId,
    msgId: enviada._id,
    comReply: variacao.comReply,
    ...(variacao.mascara ? { webhookId: nativo?.webhookId || MARCADOR_MASCARA } : {})
  };
}

function montarEdicao(message, info, opcoes = {}) {
  const conteudo = opcoes.conteudo === undefined ? message.content : opcoes.conteudo;
  return {
    corpoTexto: textoComRodape(info, conteudo, []),
    embeds: [embedDe(info, descricaoEmbed(message, conteudo), [], opcoes.rotulo)]
  };
}

async function editarCopia(copia, edicao, credenciais) {
  const corpo = copia.webhookId ? { content: edicao.corpoTexto } : { embeds: edicao.embeds };
  const rota = webhooks.rotaCopia(copia, credenciais);
  if (rota) await api.requisitar('PATCH', rota, { corpo });
  else await api.editarMensagem(copia.canalId, copia.msgId, corpo);
  return 'editada';
}

async function apagarCopia(copia, credenciais) {
  for (const id of copia.anexosExtras || []) {
    await api.apagarMensagem(copia.canalId, id).catch(e => { if (e.status !== 404) throw e; });
  }
  try {
    const rota = webhooks.rotaCopia(copia, credenciais);
    if (rota) await api.requisitar('DELETE', rota);
    else await api.apagarMensagem(copia.canalId, copia.msgId);
    return 'apagada';
  } catch (e) {
    if (e && e.status === 404) return 'ausente';
    throw e;
  }
}

async function buscarMensagem(canalId, msgId) {
  return criarMensagemCompat(await api.obterMensagemApi(String(canalId), String(msgId)));
}

function buscarUsuario(userId) {
  return criarUsuarioCompat(String(userId));
}

function nomeServidor(guildId) {
  const servidor = dados.servidorEmCache(String(guildId));
  return servidor && servidor.name ? servidor.name : null;
}

function iconeServidor(guildId) {
  return dados.urlIconeServidor(dados.servidorEmCache(String(guildId)));
}

function enviarAnuncio(canalId, _anuncio, embed) {
  return enviarComArquivos(canalId, { embeds: [embed] });
}

async function publicarEnquete(canalId, msgId, embed, imagem, resultado = null) {
  const enviar = (corpo) => msgId ? api.editarMensagem(canalId, msgId, corpo) : api.enviarMensagem(canalId, corpo);
  if (imagem) {
    const media = await api.enviarArquivo(imagem, 'enquete.png').catch(() => null);
    if (media) {
      try {
        return await enviar(resultado ? { content: resultado.legenda, attachments: [media] } : { embeds: [{ media }] });
      } catch (e) {
        if (![400, 403, 413, 415].includes(e.status)) throw e;
      }
    }
  }
  return enviar(resultado ? { content: resultado.resumo } : { embeds: [embedParaStoat(embed)] });
}

async function enviarEnquete(canalId, embed, extras) {
  const enviada = await fila.enfileirar(canalId, () => publicarEnquete(canalId, null, embed, extras.imagem, extras.resultado));
  if (!enviada || !enviada._id) throw new Error('Stoat não retornou a mensagem criada');
  await reagirEnquete('stoat', canalId, enviada._id, extras.reacoes || [], (emoji) => api.reagirMensagem(canalId, enviada._id, emojiDaReacao(emoji)));
  return { msgId: enviada._id };
}

function editarEnquete(copia, embed, extras) {
  return fila.enfileirar(copia.canalId, async () => {
    await publicarEnquete(copia.canalId, copia.msgId, embed, extras.imagem);
    return 'editada';
  }, { prioridade: 'alta', idempotente: true, dedupe: `edit:${copia.msgId}` });
}

function enviarEmbed(canalId, embed) {
  return fila.enfileirar(canalId, () => enviarComArquivos(canalId, { embeds: [embed] }));
}

function enviarAviso(canalId, texto) {
  return enviarComArquivos(canalId, { content: texto });
}

module.exports = {
  nome: 'stoat',
  enfileirar: fila.enfileirar,
  criarPreparo,
  entregar,
  montarEdicao,
  editarCopia,
  apagarCopia,
  buscarMensagem,
  buscarUsuario,
  nomeServidor,
  iconeServidor,
  enviarAnuncio,
  enviarAviso,
  enviarEnquete,
  editarEnquete,
  enviarEmbed
};
