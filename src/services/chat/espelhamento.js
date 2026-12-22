const Topico = require('../../models/Topico');
const Guild = require('../../models/Guild');
const Bloqueio = require('../../models/Bloqueio');
const { client } = require('../../lib/client');
const { log, errMsg } = require('../../util/logger');
const { canalAdulto, servidorAdulto } = require('../filtros/adulto');
const { analisarConteudo, motivoFiltroGuild } = require('../filtros/moderacao');
const { listarDestinosAtivos } = require('../destinos');
const { pontePorCanal, destinosDaPonte } = require('../pontes');

const redes = { fluxer: 'Fluxer', discord: 'Discord', stoat: 'Stoat' };
const tarefas = new Map();

function cliente(plataforma) {
  return plataforma === 'discord' ? require('../../lib/discordClient').discordClient : client;
}

function buscarCanal(plataforma, id) {
  if (plataforma === 'stoat') return require('../../plataformas/stoat/dados').obterCanal(id);
  return canalPorId(cliente(plataforma).channels, id);
}

function canalPorId(canais, id) {
  return canais.cache?.get(id) || canais.get?.(id) || canais.fetch(id);
}

async function nomeDoAutor(plataforma, topico) {
  const bot = cliente(plataforma);
  const guild = topico.guild || (plataforma === 'discord'
    ? require('../../lib/discordClient').discordClient.guilds.cache.get(topico.guildId)
    : client.guilds.get(topico.guildId));
  const id = topico.ownerId;
  const membro = plataforma === 'discord'
    ? guild?.members.cache.get(id) || await guild?.members.fetch(id).catch(() => null)
    : guild?.members?.get(id) || await guild?.fetchMember?.(id).catch(() => null);
  const autor = membro?.user || await bot.users.fetch(id);
  if (autor.bot) return null;
  return membro?.nick || membro?.nickname || membro?.displayName || autor.globalName || autor.displayName || autor.username;
}

function nomeDoTopico(nome, origem, destino, apelido) {
  const prefixo = origem === destino ? '' : '[' + redes[origem] + '] ';
  const sufixo = ' | ' + prefixo + apelido.trim().slice(0, 48).replace(/[\uD800-\uDBFF]$/, '');
  const titulo = nome.trim().slice(0, 100 - sufixo.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
  return titulo + sufixo;
}

async function criarCopia(destino, nome, grupoId, ponteId) {
  const { plataforma, guildId, canalId: canalPaiId } = destino;
  if (plataforma === 'stoat') return require('../../plataformas/stoat/topicos').criar(destino, nome, grupoId, ponteId);
  const pai = await buscarCanal(plataforma, canalPaiId);
  if (!pai || ![0, 5].includes(pai.type) || canalAdulto(pai)) return;
  if (servidorAdulto(pai.guild || client.guilds.get(guildId))) return;
  const copia = await pai.threads.create({ name: nome, type: pai.type === 5 ? 10 : 11 });
  await Topico.updateOne({ plataforma, canalId: copia.id }, {
    $setOnInsert: { grupoId, guildId, canalPaiId, ponteId }
  }, { upsert: true });
}

async function criarGrupo(plataforma, topico) {
  const { id: canalId, guildId, parentId: canalPaiId, ownerId } = topico;
  if (!ownerId || ownerId === cliente(plataforma).user?.id || !canalPaiId || topico.archived || topico.locked) return;
  if (await Topico.exists({ plataforma, canalId })) return;
  const ponte = await pontePorCanal(canalPaiId);
  const ponteId = ponte?.codigo || null;
  const canais = ponte ? destinosDaPonte(ponte, null) : await listarDestinosAtivos();
  const origem = canais.find(d => d.guildId === guildId && d.plataforma === plataforma && d.canalId === canalPaiId);
  if (!origem || origem.canalPaiId || await Bloqueio.exists({ tipo: 'usuario', id: ownerId })) return;
  const bloqueados = new Set(await Bloqueio.find({ tipo: 'servidor' }).distinct('id'));
  if (bloqueados.has(guildId) || await pontePorCanal(canalId) || await Guild.exists({ canalId })) return;
  const pai = await buscarCanal(plataforma, canalPaiId);
  if (!pai || canalAdulto(pai) || servidorAdulto(topico.guild || client.guilds.get(guildId))) return;
  const autor = await nomeDoAutor(plataforma, topico);
  if (!autor) return;
  const nome = topico.name;
  const analise = analisarConteudo(nome + ' | ' + autor);
  if (!ponte && motivoFiltroGuild(analise, origem)) return;
  const grupoId = plataforma + ':' + canalId;
  const salvo = await Topico.updateOne({ plataforma, canalId }, {
    $setOnInsert: { grupoId, guildId, canalPaiId, ponteId, nome, apelido: autor, arquivado: false, bloqueado: false }
  }, { upsert: true });
  if (salvo.matchedCount) return;

  const destinos = canais.filter(d => d.guildId !== guildId && redes[d.plataforma] && !d.canalPaiId &&
    !bloqueados.has(d.guildId) && (ponte || !motivoFiltroGuild(analise, d)));
  await emLotes(destinos, 'criar', d => criarCopia(d, nomeDoTopico(nome, plataforma, d.plataforma, autor), grupoId, ponteId));
}

async function emLotes(destinos, acao, executar) {
  for (let i = 0; i < destinos.length; i += 5) {
    await Promise.all(destinos.slice(i, i + 5).map(async destino => {
      try {
        await executar(destino);
      } catch (e) {
        log.warn('TOPICO', 'Falha ao ' + acao + ' em ' + destino.canalId + ': ' + errMsg(e));
      }
    }));
  }
}

function aguardarTopico(grupoId) {
  return tarefas.get(grupoId);
}

function enfileirar(grupoId, executar) {
  const anterior = tarefas.get(grupoId) || Promise.resolve();
  const tarefa = anterior.then(executar, executar).finally(() => {
    if (tarefas.get(grupoId) === tarefa) tarefas.delete(grupoId);
  });
  tarefas.set(grupoId, tarefa);
  return tarefa;
}

function espelharTopico(plataforma, topico) {
  if (!redes[plataforma] || ![10, 11].includes(topico.type) || canalAdulto(topico)) return;
  const grupoId = plataforma + ':' + topico.id;
  return tarefas.get(grupoId) || enfileirar(grupoId, () => criarGrupo(plataforma, topico));
}

async function copiasDaOrigem(origem) {
  const { grupoId, ponteId } = origem;
  const grupo = await Topico.find({ grupoId, ponteId }).lean();
  return grupo.filter(c => c.plataforma !== origem.plataforma || c.canalId !== origem.canalId);
}

async function abrirCopia(copia) {
  const { plataforma, grupoId, canalId, canalPaiId, guildId } = copia;
  if (plataforma === 'stoat') return require('../../plataformas/stoat/topicos').abrir(copia);
  const canal = await buscarCanal(plataforma, canalId);
  if (!canal || ![10, 11].includes(canal.type) || canal.guildId !== guildId ||
      canal.parentId !== canalPaiId || !canal.ownerId || canal.ownerId !== cliente(plataforma).user?.id) return null;
  if (!await Topico.exists({ plataforma, canalId, grupoId })) return null;
  return canal;
}

async function prepararNomes(origem, copias, nome, apelido) {
  const nomes = new Map();
  if (!apelido) return nomes;
  const analise = analisarConteudo(nome + ' | ' + apelido);
  const bloqueados = new Set(await Bloqueio.find({ tipo: 'servidor' }).distinct('id'));
  if (bloqueados.has(origem.guildId)) return nomes;
  const filtros = new Map();
  if (!origem.ponteId) {
    const ids = [origem.guildId, ...copias.map(c => c.guildId)];
    const configs = await Guild.find({ guildId: { $in: ids } }).select('guildId filtrarPalavroes filtrarLinks').lean();
    for (const cfg of configs) filtros.set(cfg.guildId, cfg);
    if (motivoFiltroGuild(analise, filtros.get(origem.guildId) || {})) return nomes;
  }
  for (const c of copias) {
    if (bloqueados.has(c.guildId) || motivoFiltroGuild(analise, filtros.get(c.guildId) || {})) continue;
    nomes.set(c.canalId, nomeDoTopico(nome, origem.plataforma, c.plataforma, apelido));
  }
  return nomes;
}

function atualizarTopico(plataforma, topico) {
  const { id: canalId, name, archived, locked, ownerId } = topico;
  if (ownerId && ownerId === cliente(plataforma).user?.id) return;
  const grupoId = plataforma + ':' + canalId;
  const filtro = { grupoId, plataforma, canalId };
  return enfileirar(grupoId, async () => {
    const origem = await Topico.findOne(filtro).lean();
    if (!origem) return;
    const alteracoes = {};
    if (typeof archived === 'boolean' && archived !== origem.arquivado) alteracoes.arquivado = archived;
    if (typeof locked === 'boolean' && locked !== origem.bloqueado) alteracoes.bloqueado = locked;
    const renomear = name && name !== origem.nome && !canalAdulto(topico);
    if (!renomear && !Object.keys(alteracoes).length) return;

    const copias = await copiasDaOrigem(origem);
    let nomes = new Map();
    if (renomear && (!ownerId || !await Bloqueio.exists({ tipo: 'usuario', id: ownerId }))) {
      const apelido = origem.apelido || await nomeDoAutor(plataforma, topico).catch(() => null);
      nomes = await prepararNomes(origem, copias, name, apelido);
      if (apelido) Object.assign(alteracoes, { nome: name, apelido });
    }
    if (!Object.keys(alteracoes).length) return;
    const salvo = await Topico.updateOne(filtro, { $set: alteracoes });
    if (!salvo.matchedCount) return;
    await emLotes(copias, 'atualizar', async copia => {
      const dados = {};
      if (nomes.has(copia.canalId)) dados.name = nomes.get(copia.canalId);
      if ('arquivado' in alteracoes) dados.archived = alteracoes.arquivado;
      if ('bloqueado' in alteracoes) dados.locked = alteracoes.bloqueado;
      if (!Object.keys(dados).length) return;
      const canal = await abrirCopia(copia);
      if (canal) await canal.edit(dados);
    });
  });
}

function apagarTopico(plataforma, canalId) {
  const grupoId = plataforma + ':' + canalId;
  return enfileirar(grupoId, async () => {
    const origem = await Topico.findOne({ grupoId, plataforma, canalId }).lean();
    if (!origem) return;
    const copias = await copiasDaOrigem(origem);
    await emLotes(copias, 'apagar', async copia => {
      const canal = await abrirCopia(copia);
      if (canal) await canal.delete();
    });
    await Topico.deleteMany({ grupoId });
  });
}

module.exports = { espelharTopico, atualizarTopico, apagarTopico, aguardarTopico, buscarCanal };
