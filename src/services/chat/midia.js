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
  if (mime === 'image/gif' && extensao(nome) !== 'gif') return nome + '.gif';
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

const PAGINA_GIF = /^(?:www\.|m\.)?(?:tenor|giphy|klipy)\.com$/;
const MIDIA_GIF = /^(?:[\w-]+\.)*(?:tenor\.com|giphy\.com|klipy\.com|klipy\.co)$/;
const PROXY_FLUXER = /^(?:media\.)?fluxerusercontent\.com$/;

function ehGif(url) {
  const { hostname, pathname, searchParams } = url;
  const ext = extensao(pathname);
  if (ext === 'gif' || ext === 'gifv' || /^gif$/i.test(searchParams.get('format') || searchParams.get('fm'))) return true;
  if (PAGINA_GIF.test(hostname) && /\/(?:view|gifs?|stickers|embed|media)\//i.test(pathname)) return true;
  if (hostname === 'gph.is' || hostname === 'gph.is.giphy.com') return true;
  const proxy = PROXY_FLUXER.test(hostname) && pathname.startsWith('/external/');
  return (proxy || MIDIA_GIF.test(hostname)) && /^(mp4|webm|webp)$/.test(ext);
}

function midiaDireta(embed) {
  const candidatos = [embed?.image, embed?.video, embed?.thumbnail].filter(Boolean);
  const links = candidatos.flatMap(m => [m.url, m.proxyUrl || m.proxy_url]).filter(Boolean)
    .map(endereco).filter(u => u && (CDN.test(u.hostname) || MIDIA_GIF.test(u.hostname)));
  return links.find(u => extensao(u.pathname) === 'gif')?.href ||
    links.find(u => /\.(mp4|webm)$/i.test(u.pathname))?.href;
}

function linksDeMidia(message) {
  const links = [];
  const conteudo = String(message.content || '');
  const embeds = message.embeds || message.raw?.embeds || [];
  for (const match of conteudo.matchAll(/https:\/\/[^\s<>]+/gi)) {
    let texto = match[0].replace(/[.,!?;:]+$/, '');
    if (texto.endsWith(')')) {
      const excesso = texto.split(')').length - texto.split('(').length;
      if (excesso > 0) texto = texto.slice(0, -Math.min(excesso, /\)+$/.exec(texto)[0].length));
    }
    const url = endereco(texto);
    if (!url) continue;
    const cdn = CDN.test(url.hostname);
    const embed = embeds.find(e => e.url === texto);
    const gif = ehGif(url) || embed?.type === 'gifv' || embed?.special?.type === 'Gif';
    if (!gif && !(cdn && Object.hasOwn(AUDIO, extensao(url.pathname)))) continue;
    const link = { texto, gif, cdn, nome: url.pathname.split('/').pop() };
    if (gif && (PAGINA_GIF.test(url.hostname) || PROXY_FLUXER.test(url.hostname) || embed?.type === 'gifv')) {
      link.direto = midiaDireta(embed);
    }
    links.push(link);
  }
  return links;
}

function removerLink(texto, url) {
  const indice = texto.indexOf(url);
  if (indice < 0) return texto;
  let antes = texto.slice(0, indice);
  let depois = texto.slice(indice + url.length);
  if (antes.endsWith('<') && depois.startsWith('>')) {
    antes = antes.slice(0, -1);
    depois = depois.slice(1);
  }
  if (antes.endsWith('](') && depois.startsWith(')')) {
    antes = antes.replace(/!?\[([^\]\n]*)\]\($/, (_, titulo) => /^(?:gif|mídia)?$/i.test(titulo) ? '' : titulo);
    depois = depois.slice(1);
  }
  const restante = (antes + depois).trim();
  return /^[.,!?;:]+$/.test(restante) ? '' : restante;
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
    texto = removerLink(texto, link.texto);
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

module.exports = { nomeArquivo, tipoArquivo, linksDeMidia, removerLink, descricaoEmbed, nomeServidor };
