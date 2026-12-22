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
    .filter((a) => a && a.url)
    .map((a, i) => ({
      url: String(a.url),
      nome: a.filename || a.title || nomeDaUrl(a.url) || `anexo-${i + 1}`,
      tamanho: Number.isFinite(a.size) ? a.size : null
    }));

  const figurinhas = listar(message.stickers)
    .filter((s) => s && s.url && !/\.json(\?|$)/i.test(s.url))
    .map((s, i) => ({
      url: urlDaFigurinha(s.url),
      nome: nomeDaUrl(s.url) || `${s.name || 'figurinha'}-${i + 1}.png`,
      tamanho: null
    }));

  return [...anexos, ...figurinhas];
}

async function baixar(url) {
  try {
    const resposta = await fetch(url, { signal: AbortSignal.timeout(ANEXO_TIMEOUT_MS) });
    if (!resposta.ok) return null;

    const declarado = Number(resposta.headers.get('content-length'));
    if (Number.isFinite(declarado) && declarado > ANEXO_LIMITE_BYTES) return null;

    const dados = Buffer.from(await resposta.arrayBuffer());
    return dados.byteLength > ANEXO_LIMITE_BYTES ? null : dados;
  } catch (e) {
    log.warn('ANEXO', `Falha ao baixar ${url}: ${errMsg(e)}`);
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

async function prepararAnexos(message) {
  const arquivos = [];
  const links = [];
  let total = 0;

  for (const item of coletarItens(message)) {
    const cabe = arquivos.length < ANEXO_MAX_ARQUIVOS
      && (item.tamanho === null || item.tamanho <= ANEXO_LIMITE_BYTES)
      && total + (item.tamanho || 0) <= ANEXO_TOTAL_BYTES;

    const dados = cabe ? await baixar(item.url) : null;
    if (dados && total + dados.byteLength <= ANEXO_TOTAL_BYTES) {
      arquivos.push({ name: item.nome, filename: item.nome, data: dados });
      total += dados.byteLength;
    } else {
      links.push(item.url);
    }
  }

  const emojis = await prepararEmojis(message, arquivos.length > 0 || links.length > 0);

  return { arquivos, links, emojis };
}

module.exports = { prepararAnexos, urlDaFigurinha };
