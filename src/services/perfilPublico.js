const dados = require('../plataformas/stoat/dados');
const User = require('../models/User');
const { perfil } = require('./dashboard/contas');
const { totalMensagens } = require('./perfilDados');
const { criarLimitador } = require('../util/limiteRequisicoes');

const excedeu = criarLimitador({ maximo: 60 });

async function consultar(req, id) {
  if (!dados.ehUlid(id) || !dados.meuId()) return null;
  if (excedeu(req.socket.remoteAddress)) return { limite: true };
  const usuario = await dados.obterUsuario(id);
  if (!usuario || usuario.bot) return null;
  const conta = await User.findOne({ userId: id }).lean();
  const visual = await perfil('stoat', id, conta);
  return {
    nome: usuario.display_name || usuario.username,
    username: usuario.username, avatar: dados.urlAvatar(usuario, null),
    desde: dados.tempoDoUlid(id), mensagens: await totalMensagens(id, 'stoat'),
    badges: visual.badges.map(chave => {
      const badge = visual.definicoes.find(b => b.id === chave);
      return { nome: badge.nome, azul: badge.azul, destaque: chave === visual.selectedBadge };
    })
  };
}

module.exports = { consultar };
