const Autorizacao = require('../../models/AutorizacaoVoz');

const aviso = 'Ao permitir, você compartilha voz, nome e avatar em todas as calls do Global nesta conta, com servidores atuais e futuros do Discord e do Fluxer, até revogar.';
const contas = new Set();

async function carregar() {
  const registros = await Autorizacao.find({ aviso }, { _id: 1 }).lean();
  contas.clear();
  for (const registro of registros) contas.add(registro._id);
}

function autorizado(plataforma, id) {
  return contas.has(plataforma + ':' + id);
}

async function permitir({ plataforma, id, mensagemId }) {
  const _id = plataforma + ':' + id;
  if (contas.has(_id)) return;
  await Autorizacao.updateOne({ _id }, {
    $set: { aviso, data: new Date(), mensagemId }
  }, { upsert: true, runValidators: true });
  contas.add(_id);
}

async function revogar({ plataforma, id }) {
  const _id = plataforma + ':' + id;
  contas.delete(_id);
  await Autorizacao.deleteOne({ _id });
}

module.exports = { aviso, carregar, autorizado, permitir, revogar };
