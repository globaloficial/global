const { NSFW_URL, NSFW_API_KEY, NSFW_TIMEOUT_MS, NSFW_VIDEO_TIMEOUT_MS } = require('../../config');
const { log, descreverContexto } = require('../../util/logger');

const EXT_AUDIO = /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|wma|amr|mid|midi)$/i;

const EXT_IMAGEM = /\.(png|jpe?g|gif|webp|avif|bmp|tiff?)$/i;
const EXT_VIDEO = /\.(mp4|webm|mov|mkv|avi|m4v)$/i;

const MAX_MIDIAS_VERIFICADAS = 10;

function listar(itens) {
  if (!itens) return [];
  if (Array.isArray(itens)) return itens;
  if (typeof itens.values === 'function') return [...itens.values()];
  return [];
}

function tipoMidia(item) {
  const url = item && item.url;
  if (!url) return false;

  const tipo = String(item.contentType || item.content_type || '').toLowerCase();
  const nome = String(item.filename || item.name || '');
  let caminho;
  try { caminho = new URL(url).pathname; } catch (_) { caminho = String(url); }

  if (tipo.startsWith('audio/') || EXT_AUDIO.test(caminho) || EXT_AUDIO.test(nome)) return false;
  if (tipo.startsWith('video/') || EXT_VIDEO.test(caminho) || EXT_VIDEO.test(nome)) return 'video';
  if (tipo.startsWith('image/') || EXT_IMAGEM.test(caminho) || EXT_IMAGEM.test(nome)) return 'imagem';
  return false;
}

function midiasParaVerificar(message) {
  const midias = [];
  for (const item of listar(message.attachments)) {
    const tipo = tipoMidia(item);
    if (tipo) midias.push({ url: String(item.url), tipo });
  }
  for (const item of listar(message.stickers)) {
    if (item?.url && !/\.json(\?|$)/i.test(item.url)) midias.push({ url: String(item.url), tipo: tipoMidia(item) || 'imagem' });
  }
  return midias.slice(0, MAX_MIDIAS_VERIFICADAS);
}

async function consultarServicoNsfw(url, limite) {
  const headers = { 'content-type': 'application/json' };
  if (NSFW_API_KEY) headers['x-api-key'] = NSFW_API_KEY;

  const res = await fetch(`${NSFW_URL}/check`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ url }),
    signal: AbortSignal.timeout(limite)
  });
  /** @type {any} */
  const dados = await res.json().catch(() => ({}));
  if (!res.ok) {
    /** @type {any} */
    const err = new Error(dados?.erro || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  if (typeof dados?.nsfw !== 'boolean') throw new Error('Resposta inválida do verificador');
  return dados;
}

async function checarUrl(message, { url, tipo }) {
  const limite = tipo === 'video' ? NSFW_VIDEO_TIMEOUT_MS : NSFW_TIMEOUT_MS;
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    try {
      const r = await consultarServicoNsfw(url, limite);
      log.info('NSFW', `${r.tipo} score=${r.score} ${r.nsfw ? 'BLOQUEADA' : 'ok'} em ${r.ms}ms${r.cache ? ' (cache)' : ''} | ${descreverContexto(message)}`);
      return r.nsfw ? 'mídia imprópria (NSFW) não é permitida' : null;
    } catch (e) {
      const temporaria = !e.status || e.status >= 500 || [408, 429].includes(e.status);
      if (temporaria && tentativa === 1) {
        log.warn('NSFW', `Falha ao verificar ${tipo}, tentando novamente | ${descreverContexto(message)} | ${e.message}`);
        await new Promise(resolve => setTimeout(resolve, 1000));
        continue;
      }
      log.error('NSFW', `Mídia sem verificação após ${tentativa} tentativa(s) | ${descreverContexto(message)}`, e);
      return null;
    }
  }
}

async function checarMidia(message) {
  for (const midia of midiasParaVerificar(message)) {
    const motivo = await checarUrl(message, midia);
    if (motivo) return motivo;
  }
  return null;
}

module.exports = { checarMidia };
