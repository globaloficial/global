const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { createHash } = require('node:crypto');
const texto = (v) =>
  typeof v === 'string'
    ? v
        .replace(/[\p{Cc}\p{Cf}]/gu, '')
        .trim()
        .slice(0, 48)
    : '';
async function miniatura(url, http = fetch) {
  const r = await http(url, { redirect: 'error', signal: AbortSignal.timeout(3500) });
  if (
    !r.ok ||
    !/^image\/(png|jpeg|webp)/i.test(r.headers.get('content-type') || '') ||
    Number(r.headers.get('content-length')) > 1024 * 1024
  )
    return null;
  const partes = [];
  let tamanho = 0;
  for await (const chunk of r.body) {
    tamanho += chunk.length;
    if (tamanho > 1024 * 1024) return null;
    partes.push(chunk);
  }
  const imagem = await loadImage(Buffer.concat(partes));
  const w = imagem.width,
    h = imagem.height,
    l = Math.min(w, h);
  const ctx = createCanvas(64, 64).getContext('2d');
  ctx.drawImage(imagem, (w - l) / 2, (h - l) / 2, l, l, 0, 0, 64, 64);
  const pixels = Buffer.from(ctx.getImageData(0, 0, 64, 64).data);
  return {
    foto: pixels.toString('base64'),
    versao: createHash('sha256').update(pixels).digest('hex').slice(0, 16)
  };
}
async function perfil(r, m) {
  const id = r.c.minhaConta;
  let u, membro, url;
  if (r.s) {
    const dados = require('../../plataformas/stoat/dados');
    [u, membro] = await Promise.all([
      dados.obterUsuario(id),
      dados.obterMembro(r.guild, id).catch(() => null)
    ]);
    url = dados.urlAvatar(u, membro);
  } else {
    u = m.author;
    membro = m.member || (await r.req('/guilds/' + r.guild + '/members/' + id).catch(() => null));
    const host = r.nome === 'Discord' ? 'cdn.discordapp.com' : 'fluxerusercontent.com';
    const hash = membro?.avatar || u.avatar;
    if (hash && /^[a-zA-Z0-9_-]+$/.test(hash)) {
      const path = membro?.avatar
        ? 'guilds/' + r.guild + '/users/' + id + '/avatars/'
        : 'avatars/' + id + '/';
      url = 'https://' + host + '/' + path + hash + '.png?size=128';
    } else if (r.nome === 'Discord')
      url = 'https://cdn.discordapp.com/embed/avatars/' + Number((BigInt(id) >> 22n) % 6n) + '.png';
  }
  const username = texto(u?.username);
  const nome =
    texto(membro?.nick || membro?.nickname || u?.display_name || u?.global_name) || username || r.nome;
  const foto = url ? await miniatura(url).catch(() => null) : null;
  return { nome, username, ...foto };
}
function identidade(args) {
  const [nick, user, imagem] = args;
  if (!nick || !user || !/^[-.\w]{1,24}$/.test(user) || !/^[\p{L}\p{N}_.-]{1,24}$/u.test(nick)) return null;
  if (imagem) {
    try {
      const u = new URL(imagem);
      if (u.protocol !== 'https:' || u.username || u.password || u.port || imagem.length > 1500) return null;
    } catch {
      return null;
    }
  }
  return { nome: nick + ' (@' + user + ')', imagem };
}
module.exports = { perfil, miniatura, identidade };
