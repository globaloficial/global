const { randomBytes } = require('node:crypto');
const { criarLimitador } = require('../../util/limiteRequisicoes');
const { PREFIXO } = require('../../config');
const dados = require('../../plataformas/stoat/dados');
const api = require('../../plataformas/stoat/api');

const codigos = new Map();
const excedeu = criarLimitador({ maximo: 4 });

function emitir(usuario) {
  for (const [codigo, item] of codigos) {
    if (item.usuario.id === usuario.id) codigos.delete(codigo);
  }
  const codigo = randomBytes(6).toString('hex').toUpperCase();
  codigos.set(codigo, { usuario, expira: Date.now() + 180000 });
  setTimeout(() => codigos.delete(codigo), 180000).unref();
  return codigo.match(/.{4}/g).join('-');
}

function consumir(valor) {
  if (typeof valor !== 'string') return null;
  const codigo = valor.toUpperCase().replace(/[\s-]/g, '');
  const item = codigos.get(codigo);
  codigos.delete(codigo);
  if (!item || item.expira <= Date.now()) return null;
  return item.usuario;
}

async function responder(raw, canal) {
  if (canal.channel_type !== 'DirectMessage' || raw.masquerade || raw.webhook || !dados.ehUlid(raw.author)) return;
  if (raw.content?.trim().toLowerCase() !== PREFIXO + 'vincular' || excedeu(raw.author)) return;
  const user = await dados.obterUsuario(raw.author);
  if (!user || user.bot || user._id !== raw.author) return;
  const codigo = emitir({
    plataforma: 'stoat', id: user._id, nome: user.display_name || user.username,
    username: user.username, discriminator: String(user.discriminator ?? ''), avatar: dados.urlAvatar(user, null)
  });
  await api.enviarMensagem(raw.channel, {
    content: '# ' + codigo + '\nVálido por 3 minutos.\nDigite o código apenas em <https://globalbot.site/dashboard> para entrar ou vincular sua conta. Nunca envie a outra pessoa.'
  });
}

module.exports = { emitir, consumir, responder };
