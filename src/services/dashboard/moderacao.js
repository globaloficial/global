const Guild = require('../../models/Guild');
const Ponte = require('../../models/Ponte');
const Mensagem = require('../../models/MensagemPainel');
const Registro = require('../../models/RegistroFiltro');
const Alteracao = require('../../models/AlteracaoPainel');
const { ErroPainel } = require('./erros');
const { abrirServidor, validarCanalDeTexto } = require('./servidores');
const { pontePorCodigo, recarregarPontes } = require('../pontes');
const { padrao, validar } = require('../filtros/regras');
const { invalidarDestinos } = require('../../lib/cacheDestinos');
const aoVivo = require('./aoVivo');
const direitos = [
  'chat',
  'membros',
  'servidores',
  'editar',
  'excluir',
  'banir',
  'cargos',
  'filtros',
  'logs',
  'formato'
];
function acesso(p, u) {
  const ids = Object.entries(u.ids || {}).map(([rede, id]) => rede + ':' + id);
  const g = p.gestao;
  if (!g || g.banidos.some((id) => ids.includes(id))) return [];
  return [...new Set(g.cargos.filter((c) => c.membros.some((id) => ids.includes(id))).flatMap((c) => c.perms))];
}
function configuracao(corpo, permitidos) {
  const { cargos, banidos } = corpo;
  if (!Array.isArray(cargos) || cargos.length > 25 || !Array.isArray(banidos) || banidos.length > 500)
    throw new ErroPainel(400, 'Confira a lista de cargos e bloqueios.');
  const ids = (lista) => {
    if (!Array.isArray(lista) || lista.length > 500 || lista.some((id) => !permitidos.has(id)))
      throw new ErroPainel(400, 'Membro inválido.');
    return [...new Set(lista)];
  };
  return {
    banidos: ids(banidos),
    cargos: cargos.map((c) => {
      if (
        !c ||
        typeof c.nome !== 'string' ||
        !c.nome.trim() ||
        c.nome.length > 35 ||
        /[\r\n@$<>]/.test(c.nome) ||
        !Array.isArray(c.perms) ||
        c.perms.some((k) => !direitos.includes(k))
      )
        throw new ErroPainel(400, 'Cargo inválido.');
      return { nome: c.nome.trim(), perms: [...new Set(c.perms)], membros: ids(c.membros) };
    })
  };
}
async function executar(u, metodo, partes, corpo, url) {
  const [, , rede, id, , escopo, codigo, acao, msgId] = partes;
  const { guild, permissoes } = await abrirServidor(u, rede, id);
  if (!permissoes.pode && !permissoes.dono && !permissoes.administrador && !permissoes.gerenciaCanais)
    throw new ErroPainel(403, 'Acesso restrito à gestão do servidor.');
  const p = codigo ? await pontePorCodigo(codigo) : null;
  const local = p?.participantes.find((s) => s.guildId === id && (s.plataforma || 'fluxer') === rede);
  if (!['global', 'local', 'ponte', 'gestao'].includes(escopo) || (escopo === 'global' ? codigo : !local))
    throw new ErroPainel(404, 'Conexão indisponível.');
  const dono =
    p && u.ids?.[rede] && p.donoGuildId === id && [p.donoId, String(guild.ownerId)].includes(u.ids?.[rede]);
  const pode = (k) => dono || acesso(p, u).includes(k);
  const audit = (campo) =>
    Alteracao.create({
      guildId: id,
      plataforma: rede,
      userId: u.id,
      userNome: u.nome,
      userPlataforma: u.plataforma,
      campo,
      para: p?.nome || 'Chat global'
    });
  if (escopo === 'gestao') {
    if (!dono && !acesso(p, u).length) throw new ErroPainel(403, 'Sem acesso à ponte.');
    const gestao = p.gestao || { banidos: [], cargos: [], versao: 0 };
    if (acao === 'chat') {
      if (!pode('chat')) throw new ErroPainel(403, 'Acesso ao chat negado.');
      if (metodo === 'GET') return aoVivo.listar(url.searchParams.get('antes'), p.codigo);
      const tipo = partes[9];
      if (
        metodo !== 'POST' ||
        !['editar', 'apagar'].includes(tipo) ||
        !pode(tipo === 'editar' ? 'editar' : 'excluir')
      )
        throw new ErroPainel(403, 'Ação indisponível.');
      return aoVivo.moderar(u, msgId, tipo, corpo, p.codigo);
    }
    const autores = new Map();
    if (pode('membros') || pode('cargos') || pode('banir')) {
      const docs = await Mensagem.find({ ponteId: p.codigo, em: { $gt: new Date(Date.now() - 604800000) } })
        .sort({ em: -1 })
        .limit(1000)
        .lean();
      for (const m of docs)
        autores.set(m.plataforma + ':' + m.usuario.id, {
          ...m.usuario,
          plataforma: m.plataforma,
          guildId: m.servidor.id
        });
      for (const chave of [...gestao.banidos, ...gestao.cargos.flatMap((c) => c.membros)]) {
        const [plataforma, userId] = chave.split(':');
        if (!autores.has(chave)) autores.set(chave, { id: userId, nome: userId, username: userId, plataforma });
      }
    }
    if (metodo === 'GET')
      return {
        dono,
        acesso: dono ? direitos : acesso(p, u),
        gestao: pode('cargos') || pode('banir') ? gestao : null,
        pessoas: [...autores.values()]
      };
    if (metodo !== 'PATCH' || (!dono && !pode('banir') && !pode('cargos')))
      throw new ErroPainel(403, 'Sem acesso.');
    const novo = configuracao(corpo, autores);
    const origem = p.participantes.find((s) => s.guildId === p.donoGuildId);
    if (novo.banidos.includes((origem?.plataforma || 'fluxer') + ':' + p.donoId))
      throw new ErroPainel(403, 'O proprietário da ponte não pode ser banido.');
    if (!dono) {
      const meus = Object.entries(u.ids).map(([r, i]) => r + ':' + i);
      const pos = gestao.cargos.findIndex((c) => c.membros.some((i) => meus.includes(i)));
      const protegidos = new Set([
        ...meus,
        ...p.participantes
          .filter((s) => s.guildId === p.donoGuildId)
          .map((s) => (s.plataforma || 'fluxer') + ':' + p.donoId),
        ...gestao.cargos.slice(0, pos + 1).flatMap((c) => c.membros)
      ]);
      const negar = () => {
        throw new ErroPainel(403, 'Você não pode alterar esse cargo ou membro.');
      };
      if (pos < 0) negar();
      for (const id of new Set([...gestao.banidos, ...novo.banidos]))
        if (novo.banidos.includes(id) !== gestao.banidos.includes(id) && (!pode('banir') || protegidos.has(id)))
          negar();
      for (let i = 0; i < Math.max(novo.cargos.length, gestao.cargos.length); i++) {
        const a = gestao.cargos[i],
          b = novo.cargos[i];
        if (JSON.stringify(a) === JSON.stringify(b)) continue;
        if (!pode('cargos') || i <= pos) negar();
        for (const cargo of [a, b])
          if (
            cargo &&
            (cargo.perms.some((k) => k === 'cargos' || !pode(k)) || cargo.membros.some((id) => protegidos.has(id)))
          )
            negar();
      }
    }
    if (corpo.versao !== (gestao.versao || 0)) throw new ErroPainel(409, 'A ponte mudou. Reabra a página.');
    const versao = corpo.versao + 1;
    const r = await Ponte.updateOne(
      { codigo: p.codigo, 'gestao.versao': gestao.versao || { $exists: false } },
      { $set: { gestao: { ...novo, versao } } }
    );
    if (!r.matchedCount) throw new ErroPainel(409, 'Outra pessoa alterou a ponte.');
    await recarregarPontes();
    await audit('Moderação da ponte');
    return { versao };
  }
  const comum = escopo === 'ponte';
  const caminho = !p ? 'global/' + id : 'ponte/' + p.codigo + (comum ? '' : '/' + id);
  const origem = !p ? await Guild.findOne({ guildId: id }).lean() : comum ? p : local;
  const f = padrao(origem || {});
  const logs = url.searchParams.get('logs') === '1';
  if (comum && !pode(logs ? 'logs' : 'filtros')) throw new ErroPainel(403, 'Acesso restrito à ponte.');
  if (metodo === 'GET') {
    if (logs)
      return {
        canal: f.canal,
        versao: f.versao,
        logs: await Registro.find({ escopo: caminho, em: { $gt: new Date(Date.now() - 604800000) } })
          .sort({ em: -1 })
          .limit(100)
          .lean()
      };
    return f;
  }
  if (metodo !== 'PATCH' || corpo.versao !== f.versao)
    throw new ErroPainel(409, 'Os filtros mudaram. Reabra a página.');
  const novo = logs ? { ...f, canal: corpo.canal } : validar({ ...corpo, canal: f.canal });
  if (logs && typeof novo.canal !== 'string') throw new ErroPainel(400, 'Canal inválido.');
  if (logs && novo.canal) await validarCanalDeTexto(rede, guild, novo.canal);
  const destino = logs ? { plataforma: rede, guildId: id } : origem?.filtros?.destino;
  const filtros = { ...novo, destino, versao: f.versao + 1 };
  const versao = f.versao || { $exists: false };
  let r;
  if (!p) {
    try {
      r = await Guild.updateOne(
        { guildId: id, 'filtros.versao': versao },
        {
          $set: {
            plataforma: rede,
            filtros,
            filtrarLinks: novo.grupos.links.ativo,
            filtrarPalavroes: novo.grupos.palavras.ativo
          }
        },
        { upsert: !origem }
      );
    } catch (e) {
      if (e.code !== 11000) throw e;
    }
    invalidarDestinos();
  } else {
    r = comum
      ? await Ponte.updateOne({ codigo: p.codigo, 'filtros.versao': versao }, { $set: { filtros } })
      : await Ponte.updateOne(
          { codigo: p.codigo, participantes: { $elemMatch: { guildId: id, 'filtros.versao': versao } } },
          { $set: { 'participantes.$.filtros': filtros } }
        );
    await recarregarPontes();
  }
  if (!r?.matchedCount && !r?.upsertedCount) throw new ErroPainel(409, 'Configuração alterada. Reabra a página.');
  await audit(logs ? 'Canal de logs' : 'Filtros');
  return { versao: filtros.versao };
}
module.exports = { executar, acesso };
