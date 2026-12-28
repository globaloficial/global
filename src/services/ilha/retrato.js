async function dados(http, url, opcoes = {}) {
  const res = await http(url, { ...opcoes, redirect: 'error', signal: AbortSignal.timeout(4500) });
  if (!res.ok) throw Error('Perfil indisponível');
  return JSON.parse(await res.text());
}

async function retrato(conta, http = fetch) {
  if (!/^[a-z0-9_]{3,20}$/i.test(conta)) throw Error('Conta inválida');
  const usuarios = await dados(http, 'https://users.roblox.com/v1/usernames/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usernames: [conta], excludeBannedUsers: true })
  });
  const u = usuarios.data?.find((x) => x.name?.toLowerCase() === conta.toLowerCase());
  if (!u || !Number.isSafeInteger(u.id) || u.id <= 0) throw Error('Conta inválida');
  const apelido =
    String(u.displayName || u.name)
      .replace(/[\p{Cc}\p{Cf}]/gu, '')
      .trim() || u.name;
  for (const tipo of ['avatar-bust', 'avatar-headshot']) {
    const fotos = await dados(
      http,
      'https://thumbnails.roblox.com/v1/users/' +
        tipo +
        '?userIds=' +
        u.id +
        '&size=420x420&format=Png&isCircular=false'
    ).catch(() => null);
    const foto = fotos?.data?.find((x) => x.targetId === u.id && x.state === 'Completed');
    if (foto && /^https:\/\/[a-z0-9-]+\.rbxcdn\.com\/[a-zA-Z0-9_./-]+$/i.test(foto.imageUrl)) {
      return { nome: apelido + ' (@' + u.name + ')', imagem: foto.imageUrl };
    }
  }
  throw Error('Aguardando retrato');
}
module.exports = { retrato };
