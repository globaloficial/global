const AUDIO = {
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/opus',
  m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', amr: 'audio/amr', wma: 'audio/x-ms-wma',
  weba: 'audio/webm', aiff: 'audio/aiff', caf: 'audio/x-caf', mid: 'audio/midi'
};
const TIPOS = { ...AUDIO, png: 'image/png', gif: 'image/gif', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', webm: 'video/webm', mp4: 'video/mp4' };
const CDN = /^(?:cdn\.discordapp\.com|media\.discordapp\.net|(?:media\.)?fluxerusercontent\.com|(?:autumn|cdn)\.(?:stoat\.chat|revolt\.chat)|media\d*\.(?:tenor|giphy)\.com|i\.giphy\.com)$/i;

function extensao(nome) {
  return /\.([a-z0-9]+)$/i.exec(nome)?.[1].toLowerCase() || '';
}

function tipoArquivo(nome) {
  const ext = extensao(nome);
  return Object.hasOwn(TIPOS, ext) ? TIPOS[ext] : 'application/octet-stream';
}

function nomeArquivo(item, padrao) {
  const nome = item.filename || item.name || item.title || padrao;
  const mime = (item.contentType || item.content_type || '').split(';')[0].toLowerCase();
  if (!mime.startsWith('audio/') || AUDIO[extensao(nome)] || extensao(nome) === 'webm') return nome;
  const ext = Object.keys(AUDIO).find(k => AUDIO[k] === mime) || { 'audio/x-wav': 'wav', 'audio/mp3': 'mp3', 'audio/x-m4a': 'm4a' }[mime];
  return ext ? nome + '.' + ext : nome;
}

function endereco(texto) {
  try {
    const url = new URL(texto);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port) return url;
  } catch {}
  return null;
}

function linksDeMidia(message) {
  const links = [];
  for (const [texto] of String(message.content || '').matchAll(/https:\/\/[^\s<>]+/gi)) {
    const url = endereco(texto);
    if (!url) continue;
    const ext = extensao(url.pathname);
    const cdn = CDN.test(url.hostname);
    const gif = ext === 'gif' || /^(?:www\.)?(?:tenor|giphy)\.com$/.test(url.hostname) && /\/(?:view|gifs|gif)\//.test(url.pathname);
    if (gif || (cdn && Object.hasOwn(AUDIO, ext))) links.push({ texto, gif, cdn, nome: url.pathname.split('/').pop() });
  }
  return links;
}

async function gifDireto(message, link) {
  if (link.cdn && extensao(link.nome) === 'gif') return link.texto;
  const cards = message.embeds || message.raw?.embeds || [];
  for (const card of cards) {
    if (card.url !== link.texto) continue;
    for (const valor of [card.image?.url, card.video?.url, card.thumbnail?.url]) {
      const url = endereco(valor);
      if (url && CDN.test(url.hostname) && extensao(url.pathname) === 'gif') return url.href;
    }
  }
  const url = endereco(link.texto);
  if (url && /^(?:www\.)?tenor\.com$/.test(url.hostname)) {
    try {
      const res = await fetch(url.href, { redirect: 'error', signal: AbortSignal.timeout(4500) });
      if (!res.ok) return null;
      let pagina = '';
      for await (const parte of res.body) {
        pagina += Buffer.from(parte).toString();
        const gif = /https:\/\/media\d*\.tenor\.com\/[\w./-]+\.gif\b/i.exec(pagina);
        if (gif) return gif[0];
        if (pagina.length > 262144) break;
      }
    } catch { return null; }
  }
  if (url && /^(?:www\.)?giphy\.com$/.test(url.hostname)) {
    const id = /(?:-|\/)([a-zA-Z0-9]+)\/?$/.exec(url.pathname)?.[1];
    if (id) return 'https://media.giphy.com/media/' + id + '/giphy.gif';
  }
  return null;
}

function descricaoEmbed(message, conteudo) {
  let texto = String(conteudo ?? message.content ?? '');
  const itens = [...(message.attachments?.values?.() || [])];
  const ehMidia = a => {
    const tipo = a.contentType || a.content_type || '';
    const nome = a.filename || a.name || a.url?.split('?')[0];
    return /^(image|video|audio)\//.test(tipo) || /^(image|video|audio)\//.test(tipoArquivo(nome));
  };
  let midias = itens.filter(ehMidia).length + [...(message.stickers?.values?.() || [])].length;
  for (const link of linksDeMidia(message)) {
    texto = texto.replace(link.texto, '');
    midias++;
  }
  if (texto.trim()) return texto.trim();
  if (midias) return midias > 1 ? '*Mídias anexadas*' : '*Mídia anexada*';
  if (itens.length) return itens.length > 1 ? '*Arquivos anexados*' : '*Arquivo anexado*';
  return '';
}

function nomeServidor(texto) {
  return String(texto || '').replace(/[\r\n\t\u2028\u2029]/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/[\\`*~|<>[\]]/g, '').replace(/(?<![\p{L}\p{N}])_+([^_]+)_+(?![\p{L}\p{N}])/gu, '$1')
    .replace(/(^|\s)-?#+(?=\s|$)/g, '$1').replace(/^\s*(?:[-+]|\d+\.)\s+/, '')
    .replace(/\s+/g, ' ').trim();
}

module.exports = { nomeArquivo, tipoArquivo, linksDeMidia, gifDireto, descricaoEmbed, nomeServidor };
