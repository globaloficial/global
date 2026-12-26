const redes = require('../../plataformas');
const { PROVEDORES } = require('../suporte/config');

function avatarDoUsuario(plataforma, usuario) {
  if (!usuario) return null;
  try {
    const url = usuario.displayAvatarURL?.({ size: 128 }) || usuario.avatarURL?.({ size: 128 });
    if (url) return url;
  } catch {}
  const foto = usuario.avatar || usuario.avatarUrl;
  if (typeof foto !== 'string') return null;
  if (foto.startsWith('https://')) return foto;
  if (!/^[\w-]+$/.test(foto)) return null;
  return PROVEDORES[plataforma]?.avatar?.(usuario.id, foto) || null;
}

async function contaComAvatar(conta) {
  if (conta.avatar && conta.username && (conta.plataforma === 'discord' || conta.discriminator)) return conta;
  try {
    const usuario = await redes.obterPlataforma(conta.plataforma)?.buscarUsuario(conta.id);
    return {
      ...conta,
      username: usuario?.username || conta.username,
      discriminator: String(usuario?.discriminator || conta.discriminator || ''),
      avatar: conta.avatar || avatarDoUsuario(conta.plataforma, usuario)
    };
  } catch {
    return conta;
  }
}

module.exports = { avatarDoUsuario, contaComAvatar };
