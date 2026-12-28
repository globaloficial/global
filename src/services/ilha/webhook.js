async function obter(r) {
  if (r.hook) return r.hook;
  const id = r.s ? require('../../plataformas/stoat/dados').meuId() : (await r.req('/users/@me')).id;
  if (!id) throw Error('Sem bot');
  const path = r.canal + '/webhooks';
  const lista = await r.req(path);
  const nome = 'Global Ilha';
  const atual = lista.find(
    (h) => h.name === nome && (h.creator_id || h.user?.id) === id && h.token && h.channel_id === r.c.canal
  );
  const h = atual || (await r.req(path, 'POST', { name: nome }));
  const wid = h.id || h._id;
  if (!wid || !h.token || h.channel_id !== r.c.canal) throw Error('Sem webhook');
  if (r.s && Number.isSafeInteger(h.permissions) && !(h.permissions & (1 << 27))) {
    await r.req('/webhooks/' + wid, 'PATCH', { permissions: h.permissions + (1 << 27) });
  }
  r.hook = '/webhooks/' + encodeURIComponent(wid) + '/' + encodeURIComponent(h.token);
  return r.hook;
}
async function postar(r, autor, content, nonce) {
  const path = await obter(r);
  const nome = autor.nome + ' • Ilha';
  const corpo = r.s
    ? { content, masquerade: { name: nome, ...(autor.imagem && { avatar: autor.imagem }) } }
    : {
        content,
        username: nome,
        ...(autor.imagem && { avatar_url: autor.imagem }),
        allowed_mentions: { parse: [] }
      };
  const m = await r.req(path + (r.s ? '' : '?wait=true'), 'POST', corpo, nonce, true);
  const id = r.s ? m?._id : m?.id;
  if (!id) throw Error('Sem confirmação');
  r.copias.set(id, path + (r.s ? '/' : '/messages/') + id);
  return id;
}
module.exports = { postar };
