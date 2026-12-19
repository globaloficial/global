const { imagem } = require('../imagens');
const { emojiDiscord } = require('../../plataformas/discord/emojis');
const { gerarEnquete } = require('../../util/render/enquete');
const Enquete = require('../../models/Enquete');
const VotoEnquete = require('../../models/VotoEnquete');
const { obterPlataforma } = require('../../plataformas');
const { listarDestinosAtivos, registrarSucessoDestino, tratarFalhaDestino } = require('../destinos');
const { pontePorCanal } = require('../pontes');
const { motivoFiltroGuild, analisarConteudo } = require('../filtros/moderacao');
const { log, errMsg } = require('../../util/logger');
const { reacaoDaOpcao, reacaoDosUsuarios, indiceDoEmoji, ehUsuarios } = require('./emojis');
const {
  montarEnquete,
  montarVotantes,
  montarResultado,
  botoesDiscord,
  paraFluxer,
  paraDiscord,
  paraStoat
} = require('./visual');

const INTERVALO_VERIFICACAO_MS = 10_000;
const ATRASO_ATUALIZACAO_MS = 15_000;
const COOLDOWN_VOTANTES_MS = 60_000;
const TOLERANCIA_PLATAFORMA_MS = 5 * 60_000;
const MAX_CACHE_USUARIOS = 2000;

const atualizacoes = new Map();
const cooldownVotantes = new Map();
const usuarios = new Map();
const travas = new Map();

function especificoDaPlataforma(plataforma, spec) {
  if (plataforma === 'discord') return paraDiscord(spec);
  if (plataforma === 'stoat') return paraStoat(spec);
  return paraFluxer(spec);
}

function serializar(chave, tarefa) {
  const anterior = travas.get(chave) || Promise.resolve();
  const atual = anterior.then(tarefa);
  const marcador = atual.catch(() => {});
  travas.set(chave, marcador);
  marcador.then(() => {
    if (travas.get(chave) === marcador) travas.delete(chave);
  });
  return atual;
}

function ultimoVotoDe(votos) {
  const v = votos[votos.length - 1];
  return v ? { plataforma: v.plataforma, usuarioId: v.usuarioId, nome: v.nome, avatar: v.avatar, opcao: v.opcao } : null;
}

function contarVotos(votos, total) {
  const contagem = new Array(total).fill(0);
  for (const v of votos) if (v.opcao >= 0 && v.opcao < total) contagem[v.opcao]++;
  return contagem;
}

async function carregarVotos(enqueteId) {
  return VotoEnquete.find({ enqueteId: String(enqueteId) }).sort({ criadoEm: 1, _id: 1 }).lean();
}

function nomeDoUsuario(usuario) {
  return usuario.globalName || usuario.displayName || usuario.username || 'Usuário';
}

function avatarDoUsuario(usuario) {
  for (const metodo of ['displayAvatarURL', 'avatarURL']) {
    if (typeof usuario[metodo] !== 'function') continue;
    try {
      const url = usuario[metodo]({ size: 128, extension: 'png' });
      if (url) return String(url);
    } catch (_) {
      continue;
    }
  }
  return null;
}

async function perfilDoUsuario(plataforma, usuarioId) {
  const chave = `${plataforma}:${usuarioId}`;
  const guardado = usuarios.get(chave);
  if (guardado && Date.now() - guardado.quando < 10 * 60_000) return guardado.perfil;
  try {
    const usuario = await obterPlataforma(plataforma).buscarUsuario(usuarioId);
    const perfil = { nome: nomeDoUsuario(usuario), avatar: avatarDoUsuario(usuario) };
    if (usuarios.size > MAX_CACHE_USUARIOS) usuarios.clear();
    usuarios.set(chave, { perfil, quando: Date.now() });
    return perfil;
  } catch (e) {
    log.warn('ENQUETE', `Não consegui buscar o usuário ${usuarioId}: ${errMsg(e)}`);
    return { nome: 'Usuário', avatar: null };
  }
}

async function destinosDaEnquete(canalOrigemId) {
  const ponte = await pontePorCanal(canalOrigemId);
  if (ponte) {
    return ponte.participantes
      .filter((p) => !p.pausado)
      .map((p) => ({ guildId: p.guildId, plataforma: p.plataforma || 'fluxer', canalId: p.canalId, filtrarPalavroes: false, filtrarLinks: false }));
  }
  return listarDestinosAtivos();
}

async function enviarParaDestino(destino, enquete, specs) {
  const adaptador = obterPlataforma(destino.plataforma);
  const spec = specs[destino.plataforma];
  const reacoes = [...enquete.opcoes.map((_, i) => reacaoDaOpcao(destino.plataforma, i)), reacaoDosUsuarios(destino.plataforma)];
  const enviada = await adaptador.enviarEnquete(destino.canalId, especificoDaPlataforma(destino.plataforma, spec), {
    botoes: botoesDiscord(enquete),
    reacoes,
    imagem: specs.imagem
  });
  return { plataforma: destino.plataforma, guildId: String(destino.guildId), canalId: String(destino.canalId), msgId: String(enviada.msgId) };
}

async function imagemDaEnquete(enquete, contagem, encerrada = false) {
  try {
    const dados = [enquete._id, enquete.ultimoVoto, contagem, encerrada];
    return await imagem('enquete', dados, 0, () => gerarEnquete(enquete, contagem, encerrada));
  } catch (e) {
    log.warn('ENQUETE', `Falha ao gerar imagem: ${errMsg(e)}`);
    return null;
  }
}

async function especificacoes(enquete, votos) {
  const base = { enquete: { ...enquete, ultimoVoto: ultimoVotoDe(votos) }, contagem: contarVotos(votos, enquete.opcoes.length) };
  return {
    imagem: await imagemDaEnquete(base.enquete, base.contagem),
    fluxer: montarEnquete({ ...base, plataforma: 'fluxer' }),
    discord: montarEnquete({ ...base, plataforma: 'discord' }),
    stoat: montarEnquete({ ...base, plataforma: 'stoat' })
  };
}

async function criarEnquete({ canalOrigemId, criador, titulo, multipla, opcoes, duracaoMs, staff = false }) {
  const criada = await Enquete.create({
    titulo,
    multipla,
    opcoes,
    terminaEm: new Date(Date.now() + duracaoMs),
    criador
  });
  const enquete = criada.toObject();

  const analise = analisarConteudo([titulo, ...opcoes].join('\n'));
  const candidatos = (await destinosDaEnquete(canalOrigemId)).filter((d) => obterPlataforma(d.plataforma));
  const destinos = staff ? candidatos : candidatos.filter((d) => !motivoFiltroGuild(analise, d));
  const specs = await especificacoes(enquete, []);

  const resultados = await Promise.allSettled(destinos.map((d) => enviarParaDestino(d, enquete, specs)));
  const copias = [];
  await Promise.allSettled(resultados.map(async (r, i) => {
    const { guildId } = destinos[i];
    if (r.status === 'fulfilled') {
      copias.push(r.value);
      registrarSucessoDestino(guildId);
    } else {
      log.error('ENQUETE', `Falha ao enviar para o servidor ${guildId}`, r.reason);
      await tratarFalhaDestino(guildId, r.reason);
    }
  }));

  await Enquete.updateOne({ _id: enquete._id }, { $set: { copias } });
  log.info('ENQUETE', `Enquete ${enquete._id} enviada para ${copias.length}/${destinos.length} servidor(es).`);
  return { enquete: { ...enquete, copias }, enviados: copias.length, total: destinos.length };
}

async function buscarPorMensagem(plataforma, msgId) {
  const enquete = await Enquete.findOne({ 'copias.msgId': String(msgId), encerrada: false }).lean();
  if (!enquete) return null;
  const copia = enquete.copias.find((c) => c.msgId === String(msgId) && c.plataforma === plataforma);
  return copia ? { enquete, copia } : null;
}

function registrarVoto(dados) {
  return serializar(`${dados.enquete._id}:${dados.plataforma}:${dados.usuarioId}`, () => gravarVoto(dados));
}

async function gravarVoto({ enquete, plataforma, usuarioId, indice, alternar }) {
  const filtro = { enqueteId: String(enquete._id), plataforma, usuarioId: String(usuarioId) };
  const existente = await VotoEnquete.findOne({ ...filtro, opcao: indice }).lean();

  if (existente && alternar) {
    await VotoEnquete.deleteMany({ ...filtro, opcao: indice });
    agendarAtualizacao(enquete._id);
    return 'removido';
  }
  if (existente) return 'mantido';

  const perfil = await perfilDoUsuario(plataforma, usuarioId);
  if (!enquete.multipla) await VotoEnquete.deleteMany({ ...filtro, opcao: { $ne: indice } });
  await VotoEnquete.updateOne(
    { ...filtro, opcao: indice },
    { $setOnInsert: { nome: perfil.nome, avatar: perfil.avatar, criadoEm: new Date() } },
    { upsert: true }
  );
  agendarAtualizacao(enquete._id);
  return 'registrado';
}

function removerVoto({ enquete, plataforma, usuarioId, indice }) {
  return serializar(`${enquete._id}:${plataforma}:${usuarioId}`, async () => {
    const r = await VotoEnquete.deleteMany({ enqueteId: String(enquete._id), plataforma, usuarioId: String(usuarioId), opcao: indice });
    if (r && r.deletedCount) agendarAtualizacao(enquete._id);
  });
}

function agendarAtualizacao(enqueteId) {
  const chave = String(enqueteId);
  const pendente = atualizacoes.get(chave);
  if (pendente) {
    if (pendente.executando) pendente.repetir = true;
    return;
  }
  const lote = { executando: false, repetir: false, timer: null };
  lote.timer = setTimeout(async () => {
    lote.executando = true;
    try {
      await atualizarCopias(enqueteId);
    } catch (e) {
      log.error('ENQUETE', 'Erro ao atualizar enquete', e);
    } finally {
      if (atualizacoes.delete(chave) && lote.repetir) agendarAtualizacao(enqueteId);
    }
  }, ATRASO_ATUALIZACAO_MS);
  lote.timer.unref();
  atualizacoes.set(chave, lote);
}

function atualizarCopias(enqueteId) {
  return serializar(`painel:${enqueteId}`, () => atualizarPainel(enqueteId));
}

async function atualizarPainel(enqueteId) {
  const enquete = await Enquete.findOne({ _id: enqueteId }).lean();
  if (!enquete || enquete.encerrada) return;
  const specs = await especificacoes(enquete, await carregarVotos(enquete._id));
  await Promise.allSettled(enquete.copias.map(async (copia) => {
    const adaptador = obterPlataforma(copia.plataforma);
    if (!adaptador) return;
    try {
      await adaptador.editarEnquete(copia, especificoDaPlataforma(copia.plataforma, specs[copia.plataforma]), { botoes: botoesDiscord(enquete), imagem: specs.imagem });
    } catch (e) {
      log.warn('ENQUETE', `Falha ao atualizar a enquete em ${copia.guildId}: ${errMsg(e)}`);
    }
  }));
}

async function mostrarVotantes({ enquete, copia, usuarioId }) {
  const chave = `${enquete._id}:${copia.plataforma}:${usuarioId}`;
  const agora = Date.now();
  const ultimo = cooldownVotantes.get(chave);
  if (ultimo && agora - ultimo < COOLDOWN_VOTANTES_MS) return false;
  cooldownVotantes.set(chave, agora);
  if (cooldownVotantes.size > 5000) {
    for (const [k, quando] of cooldownVotantes) if (agora - quando > COOLDOWN_VOTANTES_MS) cooldownVotantes.delete(k);
  }

  const adaptador = obterPlataforma(copia.plataforma);
  const votos = await carregarVotos(enquete._id);
  const spec = montarVotantes({ enquete, votos, plataforma: copia.plataforma, copia });
  await adaptador.enviarEmbed(copia.canalId, especificoDaPlataforma(copia.plataforma, spec));
  return true;
}

async function tratarReacaoEnquete({ msgId, emoji, emojiId, usuarioId, plataforma = 'fluxer' }) {
  const indice = indiceDoEmoji(plataforma, emojiId || emoji);
  const usuariosEmoji = ehUsuarios(plataforma, emojiId || emoji);
  if (indice < 0 && !usuariosEmoji) return false;

  const achada = await buscarPorMensagem(plataforma, msgId);
  if (!achada) return false;
  const { enquete, copia } = achada;

  if (usuariosEmoji) {
    await mostrarVotantes({ enquete, copia, usuarioId: String(usuarioId) });
    return true;
  }
  if (indice >= enquete.opcoes.length) return true;
  await registrarVoto({ enquete, plataforma, usuarioId, indice, alternar: false });
  return true;
}

async function tratarRemocaoEnquete({ msgId, emoji, emojiId, usuarioId, plataforma = 'fluxer' }) {
  const indice = indiceDoEmoji(plataforma, emojiId || emoji);
  if (indice < 0) return false;
  const achada = await buscarPorMensagem(plataforma, msgId);
  if (!achada) return false;
  if (indice < achada.enquete.opcoes.length) {
    await removerVoto({ enquete: achada.enquete, plataforma, usuarioId, indice });
  }
  return true;
}

async function tratarBotaoEnquete(interacao, partes) {
  const [, enqueteId, acao] = partes;
  const msgId = interacao.message && interacao.message.id;
  const achada = await buscarPorMensagem('discord', msgId);
  if (!achada || String(achada.enquete._id) !== enqueteId) {
    await interacao.reply({ content: `${emojiDiscord('closecirclefill')} Esta enquete já terminou.\n-# Confira o resultado no chat.`, ephemeral: true });
    return;
  }
  const { enquete, copia } = achada;

  if (acao === 'u') {
    const enviou = await mostrarVotantes({ enquete, copia, usuarioId: interacao.user.id });
    await interacao.reply({
      content: enviou ? emojiDiscord('checkboxcirclefill') + ' Lista enviada.\n-# Confira os votos no chat.' : `${emojiDiscord('closecirclefill')} Você acabou de consultar os votos.\n-# Aguarde 1 minuto para ver a lista de novo.`,
      ephemeral: true
    });
    return;
  }

  const indice = Number(acao);
  if (!Number.isInteger(indice) || indice < 0 || indice >= enquete.opcoes.length) {
    await interacao.deferUpdate();
    return;
  }
  const resultado = await registrarVoto({ enquete, plataforma: 'discord', usuarioId: interacao.user.id, indice, alternar: true });
  const opcao = enquete.opcoes[indice];
  const texto = resultado === 'removido' ? `Voto removido de "${opcao}".` : `Você votou em "${opcao}".`;
  await interacao.reply({ content: emojiDiscord('checkboxcirclefill') + ' ' + texto + '\n-# Clique na opção para alternar seu voto.', ephemeral: true });
}

async function finalizar(enquete) {
  const votos = await carregarVotos(enquete._id);
  const contagem = contarVotos(votos, enquete.opcoes.length);
  const final = { ...enquete, ultimoVoto: ultimoVotoDe(votos) };
  const imagem = await imagemDaEnquete(final, contagem, true);

  await Promise.allSettled(enquete.copias.map(async (copia) => {
    const adaptador = obterPlataforma(copia.plataforma);
    if (!adaptador) return;
    const encerrada = especificoDaPlataforma(
      copia.plataforma,
      montarEnquete({ enquete: final, contagem, plataforma: copia.plataforma, encerrada: true })
    );
    try {
      await adaptador.editarEnquete(copia, encerrada, { botoes: [], imagem });
    } catch (e) {
      log.warn('ENQUETE', `Falha ao encerrar a enquete em ${copia.guildId}: ${errMsg(e)}`);
    }
    try {
      const resultado = montarResultado({ enquete: final, contagem, copia });
      await adaptador.enviarEnquete(copia.canalId, encerrada, { imagem, resultado });
    } catch (e) {
      log.warn('ENQUETE', `Falha ao enviar o resultado em ${copia.guildId}: ${errMsg(e)}`);
    }
  }));
  log.info('ENQUETE', `Enquete ${enquete._id} encerrada.`);
}

async function encerrarVencidas() {
  const agora = Date.now();
  const vencidas = await Enquete.find({ encerrada: false, terminaEm: { $lte: new Date(agora) } }).lean();
  for (const enquete of vencidas) {
    const prontas = enquete.copias.every((c) => obterPlataforma(c.plataforma));
    const atrasada = agora - new Date(enquete.terminaEm).getTime() > TOLERANCIA_PLATAFORMA_MS;
    if (!prontas && !atrasada) continue;
    const reivindicada = await Enquete.findOneAndUpdate({ _id: enquete._id, encerrada: false }, { $set: { encerrada: true } }, { new: true }).lean();
    if (!reivindicada) continue;
    const lote = atualizacoes.get(String(enquete._id));
    if (lote) {
      clearTimeout(lote.timer);
      atualizacoes.delete(String(enquete._id));
    }
    try {
      await serializar(`painel:${reivindicada._id}`, () => finalizar(reivindicada));
    } catch (e) {
      log.error('ENQUETE', `Erro ao encerrar a enquete ${enquete._id}`, e);
    }
  }
}

function iniciarEnquetes() {
  const timer = setInterval(() => {
    encerrarVencidas().catch((e) => log.error('ENQUETE', 'Erro ao verificar enquetes vencidas', e));
  }, INTERVALO_VERIFICACAO_MS);
  if (timer.unref) timer.unref();
  return timer;
}

module.exports = {
  criarEnquete,
  tratarReacaoEnquete,
  tratarRemocaoEnquete,
  tratarBotaoEnquete,
  atualizarCopias,
  encerrarVencidas,
  iniciarEnquetes,
  contarVotos
};
