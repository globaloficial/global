const dados = require('../plataformas/stoat/dados');
const { criarLimitador } = require('../util/limiteRequisicoes');

const excedeu = criarLimitador({ maximo: 60 });

async function consultar(req, id) {
  if (!dados.ehUlid(id) || !dados.meuId()) return null;
  if (excedeu(req.socket.remoteAddress)) return { limite: true };
  const usuario = await dados.obterUsuario(id);
  if (!usuario?.username || usuario.bot || !/^\d{4}$/.test(usuario.discriminator)) return null;
  return {
    nome: usuario.display_name || usuario.username,
    tag: usuario.username + '#' + usuario.discriminator,
    avatar: dados.urlAvatar(usuario, null)
  };
}

module.exports = { consultar };
