const User = require('../../models/User');
const { corPadraoDoUsuario } = require('../badges');
const { consultar } = require('./badges');
const { registrar } = require('./equipe');
const { ErroPainel } = require('./erros');

async function corUsuario(usuario, metodo, plataforma, id, corpo) {
  if (!usuario.administrador) throw new ErroPainel(403, 'Apenas administradores do Global podem alterar cores.');
  const pessoa = await consultar(plataforma, id);
  if (metodo === 'PATCH') {
    const cor = corpo?.cor;
    if (cor !== null && (typeof cor !== 'string' || !/^#[a-f0-9]{6}$/i.test(cor))) {
      throw new ErroPainel(400, 'Use uma cor no formato #RRGGBB.');
    }
    const campo = 'cores.' + plataforma;
    if (cor === null) await User.updateOne({ userId: id }, { $unset: { [campo]: 1 } });
    else await User.updateOne({ userId: id }, { $set: { [campo]: parseInt(cor.slice(1), 16) } }, { upsert: true });
    await registrar(usuario, 'cor:usuario', { plataforma, id, cor });
  }
  const conta = await User.findOne({ userId: id }).select('cores').lean();
  const valor = conta?.cores?.[plataforma];
  const cor = valor == null ? null : '#' + valor.toString(16).padStart(6, '0');
  const padrao = corPadraoDoUsuario(id, pessoa);
  const corPadrao = padrao == null ? null : '#' + padrao.toString(16).padStart(6, '0');
  return { usuario: pessoa, config: { cor, corPadrao } };
}

module.exports = { corUsuario };
