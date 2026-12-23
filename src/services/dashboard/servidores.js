const { MODO_ENVIO } = require('../../config');
const Guild = require('../../models/Guild');
const Bloqueio = require('../../models/Bloqueio');
const AlteracaoPainel = require('../../models/AlteracaoPainel');
const { ehIdDeEntidade } = require('../../util/ids');
const { log } = require('../../util/logger');
const { canalEstaLivre } = require('../pontes');
const { limparFalhasDestino, limparTopicosGlobais } = require('../destinos');
const { ErroPainel } = require('./erros');
const plataformas = require('./plataformas');

const CACHE_LISTA_MS = 60_000;
const SIMULTANEOS = 8;
const COR_HEX = /^#?([0-9a-fA-F]{6})$/;

const cacheLista = new Map();

const BOOLEANOS = ['pausado', 'filtrarPalavroes', 'filtrarLinks', 'ocultarServidor', 'ocultarPerfil', 'ocultarInfoRecebida', 'mostrarIcone'];

function corParaHex(cor) {
  return typeof cor === 'number' ? `#${cor.toString(16).padStart(6, '0')}` : null;
}

function visaoDaConfig(config, bloqueado) {
  const c = config || {};

  return {
    layout: c.layout || null,
    conectado: Boolean(c.canalId),
    canalId: c.canalId || null,
    pausado: Boolean(c.pausado),
    filtrarPalavroes: c.filtrarPalavroes === true,
    filtrarLinks: Boolean(c.filtrarLinks),
    ocultarServidor: Boolean(c.ocultarServidor),
    ocultarPerfil: Boolean(c.ocultarPerfil),
    ocultarInfoRecebida: Boolean(c.ocultarInfoRecebida),
    mostrarIcone: Boolean(c.mostrarIcone),
    modoEnvio: c.modoEnvio || MODO_ENVIO,
    webhookAtivo: Boolean(c.webhookId) && c.webhookCanalId === (c.canalPaiId || c.canalId),
    cor: corParaHex(c.cor),
    bloqueado: Boolean(bloqueado)
  };
}

async function emLotes(itens, tarefa) {
  const resultado = [];

  for (let i = 0; i < itens.length; i += SIMULTANEOS) {
    resultado.push(...await Promise.all(itens.slice(i, i + SIMULTANEOS).map(tarefa)));
  }

  return resultado;
}

async function listarServidores(usuario, { todos = false } = {}) {
  const chave = `${JSON.stringify(usuario.ids)}:${usuario.plataforma}:${usuario.id}:${todos ? 'todos' : 'meus'}`;
  const guardado = cacheLista.get(chave);
  if (guardado && guardado.expira > Date.now()) return guardado.lista;

  const candidatos = (await Promise.all(plataformas.PLATAFORMAS.map(async (plataforma) => (
    (await plataformas.todasAsGuilds(plataforma)).map((guild) => ({ plataforma, guild }))
  )))).flat();

  const permitidos = (await emLotes(candidatos, async ({ plataforma, guild }) => {
    if (todos) return { plataforma, guild };
    const id = usuario.ids?.[plataforma] || (usuario.plataforma === plataforma ? usuario.id : null);
    if (!id) return null;
    const permissoes = await plataformas.permissoesDoUsuario(plataforma, guild, id);
    return permissoes.pode ? { plataforma, guild } : null;
  })).filter(Boolean);

  const ids = permitidos.map(({ guild }) => String(guild.id));
  const [configs, bloqueados] = await Promise.all([
    Guild.find({ guildId: { $in: ids } }).lean(),
    Bloqueio.find({ tipo: 'servidor', id: { $in: ids } }).distinct('id')
  ]);

  const porId = new Map(configs.map((c) => [c.guildId, c]));
  const bloqueadosSet = new Set(bloqueados);

  const lista = permitidos
    .map(({ plataforma, guild }) => {
      const config = porId.get(String(guild.id));
      return {
        ...plataformas.resumoDoServidor(plataforma, guild),
        conectado: Boolean(config && config.canalId),
        pausado: Boolean(config && config.pausado),
        bloqueado: bloqueadosSet.has(String(guild.id))
      };
    })
    .sort((a, b) => Number(b.conectado) - Number(a.conectado) || a.nome.localeCompare(b.nome, 'pt-BR'));

  cacheLista.set(chave, { lista, expira: Date.now() + CACHE_LISTA_MS });
  return lista;
}

async function abrirServidor(usuario, plataforma, guildId) {
  if (!plataformas.PLATAFORMAS.includes(plataforma) || !ehIdDeEntidade(String(guildId))) {
    throw new ErroPainel(400, 'Servidor inválido');
  }

  const guild = await plataformas.guildDe(plataforma, guildId);
  if (!guild) throw new ErroPainel(404, 'O Global não está neste servidor');

  const id = usuario.ids?.[plataforma] || (usuario.plataforma === plataforma ? usuario.id : null);
  const permissoes = id ? await plataformas.permissoesDoUsuario(plataforma, guild, id) : { pode: false, dono: false, administrador: false, gerenciaCanais: false };
  if (!usuario.equipe && !permissoes.pode) {
    throw new ErroPainel(403, 'Você precisa de Administrador ou Gerenciar Canais neste servidor');
  }

  return { guild, permissoes };
}

async function detalhesDoServidor(usuario, plataforma, guildId) {
  const { guild, permissoes } = await abrirServidor(usuario, plataforma, guildId);

  const [config, bloqueado, canais] = await Promise.all([
    Guild.findOne({ guildId: String(guild.id) }).lean(),
    Bloqueio.exists({ tipo: 'servidor', id: String(guild.id) }),
    plataformas.listarCanais(plataforma, guild)
  ]);

  return {
    servidor: plataformas.resumoDoServidor(plataforma, guild),
    config: visaoDaConfig(config, bloqueado),
    canais,
    permissoes: { ...permissoes, equipe: Boolean(usuario.equipe) }
  };
}

function lerBooleano(valor, campo) {
  if (typeof valor !== 'boolean') throw new ErroPainel(400, `Valor inválido para ${campo}`);
  return valor;
}

async function validarCanalDeTexto(plataforma, guild, canalId) {
  if (!ehIdDeEntidade(String(canalId))) throw new ErroPainel(400, 'Canal inválido');
  if (plataformas.servidorAdulto(guild)) throw new ErroPainel(400, 'Servidores +18 não podem usar o Global (veja a Política de Privacidade)');

  const canais = await plataformas.listarCanais(plataforma, guild);
  const canal = canais.find((c) => c.id === String(canalId));
  if (!canal) throw new ErroPainel(400, 'Esse canal não existe neste servidor');
  if (canal.nsfw) throw new ErroPainel(400, 'Não é possível conectar um canal +18 (veja a Política de Privacidade)');

  return canal;
}

async function validarCanal(plataforma, guild, canalId) {
  const canal = await validarCanalDeTexto(plataforma, guild, canalId);

  const ocupado = await Guild.exists({ canalId: String(canalId), guildId: { $ne: String(guild.id) } });
  if (ocupado || !(await canalEstaLivre(String(canalId)))) {
    throw new ErroPainel(409, 'Esse canal já tem uma conexão ativa');
  }
  return canal;
}

async function montarAlteracoes(usuario, plataforma, guild, atual, corpo) {
  const novo = {};

  for (const campo of BOOLEANOS) {
    if (campo in corpo) novo[campo] = lerBooleano(corpo[campo], campo);
  }

  if ('modoEnvio' in corpo) {
    if (!['embed', 'webhook'].includes(corpo.modoEnvio)) throw new ErroPainel(400, 'Modo de envio inválido');
    novo.modoEnvio = corpo.modoEnvio;
  }

  if (novo.ocultarInfoRecebida && (novo.modoEnvio || atual.modoEnvio) !== 'webhook') {
    throw new ErroPainel(400, 'Só é possível ocultar a origem recebida em webhooks.');
  }
  if ('cor' in corpo) {
    if (!usuario.administrador) throw new ErroPainel(403, 'Só os administradores do Global podem alterar a cor.');
    if (corpo.cor === null) {
      novo.cor = null;
    } else {
      const m = typeof corpo.cor === 'string' && COR_HEX.exec(corpo.cor);
      if (!m) throw new ErroPainel(400, 'Use uma cor no formato #RRGGBB');
      novo.cor = parseInt(m[1], 16);
    }
  }

  if ('canalId' in corpo) {
    if (corpo.canalId === null) {
      Object.assign(novo, { canalId: null, canalPaiId: null, pausado: false, filtrarPalavroes: false, filtrarLinks: false });
    } else {
      if (String(corpo.canalId) !== atual.canalId) {
        const canal = await validarCanal(plataforma, guild, corpo.canalId);
        novo.canalPaiId = canal.canalPaiId || null;
      }
      novo.canalId = String(corpo.canalId);
      novo.plataforma = plataforma;
    }
  }

  return novo;
}

async function alterarServidor(usuario, plataforma, guildId, corpo) {
  const { guild } = await abrirServidor(usuario, plataforma, guildId);
  const gId = String(guild.id);

  const existente = await Guild.findOne({ guildId: gId }).lean();
  const antes = visaoDaConfig(existente);

  if (corpo && corpo.canalId && await Bloqueio.exists({ tipo: 'servidor', id: gId })) {
    throw new ErroPainel(403, 'Este servidor está bloqueado do Global');
  }

  const novo = await montarAlteracoes(usuario, plataforma, guild, antes, corpo || {});
  if ('layout' in corpo) {
    if (String(guild.ownerId) !== usuario.ids?.[plataforma]) throw new ErroPainel(403, 'Apenas o dono pode editar o layout');
    novo.layout = require('./layout').validarLayout(corpo.layout);
  }

  if (Object.keys(novo).length === 0) throw new ErroPainel(400, 'Nenhuma alteração enviada');

  await Guild.findOneAndUpdate({ guildId: gId }, { $set: novo }, { upsert: true, setDefaultsOnInsert: true });
  if ('canalId' in novo && antes.canalId !== novo.canalId) await limparTopicosGlobais(gId, novo.canalId);
  if ('canalId' in novo) limparFalhasDestino(gId);

  const depois = visaoDaConfig({ ...(existente || {}), ...novo });
  const registros = Object.keys(novo)
    .filter((campo) => campo in depois && JSON.stringify(antes[campo]) !== JSON.stringify(depois[campo]))
    .map((campo) => ({
      guildId: gId,
      plataforma,
      privado: usuario.equipe,
      userId: usuario.id,
      userNome: usuario.nome,
      userPlataforma: usuario.plataforma,
      campo,
      de: antes[campo] ?? null,
      para: depois[campo] ?? null
    }));

  if (registros.length > 0) await AlteracaoPainel.insertMany(registros);
  cacheLista.clear();
  log.ok('PAINEL', `${usuario.nome} (${usuario.plataforma}:${usuario.id}) alterou ${Object.keys(novo).join(', ')} em ${plataforma}:${gId}`);

  return detalhesDoServidor(usuario, plataforma, guildId);
}

async function logsDoServidor(usuario, plataforma, guildId) {
  const { guild } = await abrirServidor(usuario, plataforma, guildId);

  const alteracoes = await AlteracaoPainel.find({ guildId: String(guild.id), privado: { $ne: true } })
    .sort({ criadoEm: -1 })
    .limit(100)
    .lean();

  return alteracoes.map((a) => ({
    campo: a.campo,
    de: a.de,
    para: a.para,
    autor: { id: a.userId, nome: a.userNome, plataforma: a.userPlataforma },
    em: new Date(a.criadoEm).getTime()
  }));
}

module.exports = {
  listarServidores,
  detalhesDoServidor,
  alterarServidor,
  logsDoServidor,
  abrirServidor,
  validarCanalDeTexto
};
