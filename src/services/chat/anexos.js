const { nomeArquivo, tipoArquivo, linksDeMidia, removerLink } = require('./midia');
const { ANEXO_LIMITE_BYTES, ANEXO_TOTAL_BYTES, ANEXO_MAX_ARQUIVOS, ANEXO_TIMEOUT_MS } = require('../../config');
const { log, errMsg } = require('../../util/logger');
const { emojisDasPontas, removerDoTexto } = require('../../util/emojisMensagem');

function listar(itens) {
  if (!itens) return [];
  if (Array.isArray(itens)) return itens;
  if (typeof itens.values === 'function') return [...itens.values()];
  return [];
}

function nomeDaUrl(url) {
  try {
    const nome = new URL(url).pathname.split('/').pop();
    return nome && /\.[a-z0-9]{2,5}$/i.test(nome) ? decodeURIComponent(nome) : null;
  } catch (_) {
    return null;
  }
}

const TAMANHO_FIGURINHA = 160;
const TAMANHO_EMOJI = 64;

function urlDaFigurinha(url) {
  try {
    const alvo = new URL(url);
    if (!/(^|\.)(discordapp\.(com|net)|discord\.com)$/i.test(alvo.hostname)) return String(url);
    alvo.searchParams.set('size', String(TAMANHO_FIGURINHA));
    return alvo.toString();
  } catch (_) {
    return String(url);
  }
}

function urlDoEmoji(plataforma, id, animado) {
  if (plataforma === 'stoat') return require('../../plataformas/stoat/api').urlDosArquivos() + '/emojis/' + id;
  const extensao = animado ? 'gif' : 'png';
  const base = plataforma === 'discord' ? 'https://cdn.discordapp.com' : 'https://fluxerusercontent.com';
  return `${base}/emojis/${id}.${extensao}?size=${TAMANHO_EMOJI}`;
}

function coletarItens(message) {
  const anexos = listar(message.attachments)
    .filter(a => a && (a.url || a.proxyURL || a.proxyUrl))
    .map((a, i) => ({
      url: String(a.url || a.proxyURL || a.proxyUrl),
      proxy: a.proxyURL || a.proxyUrl,
      direto: null,
      nome: nomeArquivo(a, nomeDaUrl(a.url) || `anexo-${i + 1}`),
      tamanho: Number.isFinite(a.size) ? a.size : null
    }));

  const figurinhas = listar(message.stickers)
    .filter((s) => s && s.url && !/\.json(\?|$)/i.test(s.url))
    .map((s, i) => ({
      url: urlDaFigurinha(s.url),
      direto: null, proxy: null,
      nome: nomeDaUrl(s.url) || `${s.name || 'figurinha'}-${i + 1}.png`,
      tamanho: null
    }));

  return [...anexos, ...figurinhas];
}

async function baixar(url, direto = false) {
  try {
    const resposta = await fetch(url, { redirect: direto ? 'error' : 'follow', signal: AbortSignal.timeout(ANEXO_TIMEOUT_MS) });
    if (!resposta.ok) return null;

    const declarado = Number(resposta.headers.get('content-length'));
    if (Number.isFinite(declarado) && declarado > ANEXO_LIMITE_BYTES) return null;

    if (resposta.body) {
      const partes = [];
      let tamanho = 0;
      for await (const parte of resposta.body) {
        tamanho += parte.length;
        if (tamanho > ANEXO_LIMITE_BYTES) return null;
        partes.push(parte);
      }
      return Buffer.concat(partes);
    }
    const dados = Buffer.from(await resposta.arrayBuffer());
    return dados.byteLength > ANEXO_LIMITE_BYTES ? null : dados;
  } catch (e) {
    log.warn('ANEXO', `Falha ao baixar anexo: ${errMsg(e)}`);
    return null;
  }
}

async function baixarEmojis(lista, plataforma, falhas) {
  const arquivos = [];
  for (const emoji of lista) {
    const dados = await baixar(urlDoEmoji(plataforma, emoji.id, emoji.animado));
    if (!dados) {
      falhas.push(emoji.nome);
      continue;
    }
    const tipo = dados.toString('ascii', 0, 4);
    const extensao = emoji.animado || tipo?.startsWith('GIF') ? 'gif' : tipo === 'RIFF' ? 'webp' : 'png';
    arquivos.push({ name: `${emoji.nome}.${extensao}`, filename: `${emoji.nome}.${extensao}`, data: dados });
  }
  return arquivos;
}

async function prepararEmojis(message, temArquivos) {
  const plataforma = message.plataforma || 'fluxer';
  const vazio = { antes: [], depois: [], somente: false };
  if (!['fluxer', 'discord', 'stoat'].includes(plataforma)) return vazio;

  const pontas = emojisDasPontas(message);
  if (pontas.antes.length + pontas.depois.length === 0) return vazio;

  const falhas = [];
  const [antes, depois] = await Promise.all([
    baixarEmojis(pontas.antes, plataforma, falhas),
    baixarEmojis(pontas.depois, plataforma, falhas)
  ]);
  const semTexto = removerDoTexto(message.content, pontas) === '';
  const somente = semTexto && !temArquivos && antes.length > 0;
  return { antes, depois, somente, falhas };
}

async function linksDeGif(message, midias) {
  const links = midias.filter(m => m.gif);
  if (links.some(m => !m.direto && /^https:\/\/(?:www\.)?klipy\.com\//i.test(m.texto)) &&
      (!message.plataforma || message.plataforma === 'fluxer') && typeof message.fetch === 'function') {
    const original = message.content;
    const atual = await message.fetch().catch(() => null);
    if (atual && atual.content === original) {
      for (const m of linksDeMidia(atual)) {
        const link = links.find(l => l.texto === m.texto);
        if (link && m.direto) link.direto = m.direto;
      }
    }
  }
  return links.map(m => m.direto || m.texto);
}

async function prepararAnexos(message) {
  const arquivos = [];
  const links = [];
  let total = 0;

  const itens = coletarItens(message);
  const midias = linksDeMidia(message);
  const gifs = await linksDeGif(message, midias);
  const gifSo = itens.length === 1 && tipoArquivo(itens[0].nome) === 'image/gif';
  const removidos = [];
  for (const link of midias.filter(m => !m.gif).slice(0, ANEXO_MAX_ARQUIVOS)) {
    const url = link.texto;
    if (itens.some(item => item.url === url)) {
      removidos.push(link.texto);
    } else if (url) {
      itens.push({ url, proxy: null, nome: link.nome, direto: link.texto, tamanho: null });
    }
  }
  for (const item of itens) {
    const cabe = arquivos.length < ANEXO_MAX_ARQUIVOS
      && (item.tamanho === null || item.tamanho <= ANEXO_LIMITE_BYTES)
      && total + (item.tamanho || 0) <= ANEXO_TOTAL_BYTES;

    let dados = cabe ? await baixar(item.url, Boolean(item.direto)) : null;
    if (!dados && cabe && item.proxy && item.proxy !== item.url) dados = await baixar(item.proxy);
    if (dados && total + dados.byteLength <= ANEXO_TOTAL_BYTES) {
      if (item.direto) removidos.push(item.direto);
      arquivos.push({ name: item.nome, filename: item.nome, data: dados, contentType: tipoArquivo(item.nome), url: item.url });
      total += dados.byteLength;
    } else if (tipoArquivo(item.nome) === 'image/gif') {
      if (!gifs.includes(item.url)) gifs.push(item.url);
    } else if (!item.direto) {
      links.push(item.url);
    }
  }

  const emojis = await prepararEmojis(message, arquivos.length > 0 || links.length > 0);

  const linksEmbed = [...links, ...midias.filter(m => !m.gif && !removidos.includes(m.texto)).map(m => m.texto)];
  return { arquivos, links, emojis, gifSo, gifs, removidos, linksEmbed };
}

function textoWebhook(conteudo, anexos) {
  let texto = conteudo || '';
  for (const url of anexos.removidos || []) texto = texto.replace(url, '');
  return texto.trim();
}

function separarGif(message, conteudo, anexos, rodape) {
  const gifs = [...(anexos.gifs || [])];
  if (!gifs.length && !anexos.gifSo) return { conteudo, rodape, gifs, principalGif: false };
  const original = String(message.content || '').trim();
  let texto = String(conteudo ?? original).trim();
  if (original && texto.includes(original)) {
    rodape = texto.replace(original, '').trim() || rodape;
    texto = original;
  } else if (!original) {
    rodape = texto || rodape;
    texto = '';
  }
  for (const link of linksDeMidia(message)) {
    if (link.gif) texto = removerLink(texto, link.texto);
  }
  const legenda = textoWebhook(texto, anexos);
  const principalGif = !legenda && !anexos.arquivos.length && !anexos.links.length && gifs.length > 0;
  return { conteudo: principalGif ? gifs.shift() : texto.trim(), rodape, gifs, principalGif };
}

function partesEmbed(anexos) {
  const arquivos = anexos.arquivos;
  const links = anexos.linksEmbed || anexos.links;
  return { arquivos, links, gifs: anexos.gifs || [] };
}

async function enviarComplemento(anexos, enviar, desfazer) {
  const ids = [];
  async function publicar(arquivos, texto) {
    const enviada = await enviar(arquivos, texto);
    if (!enviada?.id) throw new Error('Complemento sem ID');
    ids.push(String(enviada.id));
  }
  try {
    const { arquivos, links, gifs } = partesEmbed(await anexos());
    if (arquivos.length || links.length) await publicar(arquivos, links.join('\n'));
    for (const gif of gifs) await publicar([], gif);
    return ids.length ? { anexosExtras: ids } : {};
  } catch (e) {
    for (const id of [...ids, undefined]) {
      await desfazer(id).catch(erro => log.error('ANEXO', 'Falha ao desfazer entrega incompleta', erro));
    }
    throw e;
  }
}

async function apagarPartes(copia, apagar) {
  const ids = [...(copia.anexosExtras || []), copia.msgId];
  const resultados = await Promise.allSettled(ids.map(msgId => apagar({ ...copia, msgId })));
  const erro = resultados.find(r => r.status === 'rejected');
  if (erro) throw erro.reason;
  const principal = resultados.at(-1);
  return principal.status === 'fulfilled' ? principal.value : 'ausente';
}
module.exports = { urlDoEmoji, prepararAnexos, urlDaFigurinha, partesEmbed, separarGif, textoWebhook, enviarComplemento, apagarPartes };
