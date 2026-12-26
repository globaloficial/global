const { ErroPainel } = require('./erros');
const { permitido, desconectar, informar } = require('../call/global');
const { log } = require('../../util/logger');
const { Schema, model } = require('mongoose');
const schema = new Schema({
  sala: String,
  tipo: String,
  origem: String,
  texto: String,
  em: { type: Date, expires: 604800 }
});
schema.index({ sala: 1, em: -1 });
const Evento = model('EventoCall', schema);
const presencas = new WeakMap();
function chave(d) {
  return d.codigo + '/' + d.inicio;
}
function registrar(d, tipo, texto, origem) {
  return Evento.create({ sala: chave(d), tipo, texto, origem, em: new Date() }).catch(() =>
    log.warn('CALL', 'Falha ao salvar evento da sala.')
  );
}
function atividade(sala, servidores) {
  if (Evento.db?.readyState !== 1) return;
  const antes = presencas.get(sala) || new Map(),
    agora = new Map();
  const alterar = (id, nome, tipo, origem) => {
    agora.set(id, { nome, tipo, origem });
    if (!antes.has(id))
      registrar(sala.dados, tipo, nome + (tipo === 'Fala' ? ' começou a falar' : ' entrou na call'), origem);
  };
  for (const s of servidores) {
    alterar(s.chave, s.nome, 'Servidor', s.plataforma);
    for (const p of s.participantes) {
      const id = s.chave + '/' + p.id;
      alterar(id, p.nome, 'Entrada', s.nome);
      if (p.falando) alterar(id + '/fala', p.nome, 'Fala', s.nome);
    }
  }
  for (const [id, e] of antes)
    if (!agora.has(id))
      registrar(
        sala.dados,
        e.tipo === 'Entrada' ? 'Saída' : e.tipo,
        e.nome + (e.tipo === 'Fala' ? ' parou de falar' : ' saiu da call'),
        e.origem
      );
  presencas.set(sala, agora);
}
async function acessar(usuario, metodo, partes, corpo) {
  const { salas, resumo, retirar, executar, salvar } = require('../call/sessoes');
  const admin = usuario.administrador === true;
  if (!admin && !(await permitido({ codigo: 'GLOBAL' }, usuario, 'gerenciar')))
    throw new ErroPainel(403, 'Área da equipe.');
  const [, , codigo, rota] = partes;
  const visivel = (s) => !s.finalizada && (admin || s.dados.codigo === 'GLOBAL');
  if (metodo === 'GET' && codigo === 'historico' && admin) {
    return {
      logs: await Evento.find({ em: { $gt: new Date(Date.now() - 604800000) } })
        .sort({ em: -1 })
        .limit(100)
        .lean()
    };
  }
  if (metodo === 'GET' && !codigo) {
    return {
      salas: [...salas.values()].filter(visivel).map((s) => {
        const d = resumo(s);
        return {
          codigo: d.codigo,
          inicio: d.inicio,
          status: d.status,
          duracao: d.duracao,
          volume: d.volume,
          musica: d.musica,
          servidores: d.servidores.map((l) => ({
            chave: l.chave,
            nome: l.nome,
            plataforma: l.plataforma,
            icone: l.iconeUrl,
            participantes: l.participantes
          }))
        };
      })
    };
  }
  if (metodo === 'GET' && rota === 'logs' && admin) {
    const s = salas.get(codigo);
    if (!s) throw new ErroPainel(404, 'Call encerrada.');
    return {
      logs: await Evento.find({ sala: chave(s.dados), em: { $gt: new Date(Date.now() - 604800000) } })
        .sort({ em: -1 })
        .limit(100)
        .lean()
    };
  }
  if (metodo !== 'POST' || rota) throw new ErroPainel(403, 'Sem acesso.');
  return executar(async () => {
    const s = salas.get(codigo);
    if (!s || !visivel(s) || s.dados.inicio !== corpo.inicio)
      throw new ErroPainel(409, 'A chamada mudou. Atualize a lista.');
    const alvo = s.dados.servidores.find((l) => l.chave === corpo.chave);
    const { acao, valor } = corpo;
    let texto;
    if (['volume', 'musica'].includes(acao) && Number.isInteger(valor) && valor >= 1 && valor <= 100) {
      await salvar(s, { ...s.dados, [acao]: valor });
      texto = (acao === 'volume' ? 'Volume de voz' : 'Volume de bots') + ' ajustado para ' + valor + '%';
    } else if (alvo && acao === 'remover') {
      if (
        codigo !== 'GLOBAL' &&
        alvo.chave === s.dados.dono.plataforma + ':' + s.dados.dono.guildId &&
        s.dados.servidores.length > 1
      )
        throw new ErroPainel(409, 'Transfira a sala antes de remover o servidor do proprietário.');
      await retirar(s, alvo);
      texto = 'Servidor desconectado';
    } else if (alvo && acao === 'desconectar' && typeof corpo.id === 'string') {
      if (!(await desconectar(alvo, corpo.id).catch(() => false)))
        throw new ErroPainel(409, 'Confira a presença da pessoa e as permissões de voz do Global.');
      texto = 'Participante ' + corpo.id + ' desconectado';
    } else throw new ErroPainel(400, 'Controle inválido.');
    await registrar(s.dados, 'Moderação', usuario.nome + ' · ' + texto, alvo?.nome || codigo);
    await Promise.all((alvo ? [alvo] : s.dados.servidores).map((l) => informar(l, usuario, texto)));
    return { ok: true };
  });
}
module.exports = { atividade, acessar, registrar };
