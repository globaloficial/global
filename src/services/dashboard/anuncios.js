const { randomUUID } = require('node:crypto');
const { SITE } = require('../suporte/config');
const plataformas = require('../../plataformas');
const globais = require('../destinos');
const conexoes = require('../pontes');
const Bloqueio = require('../../models/Bloqueio');
const WebhookAnuncio = require('../../models/WebhookAnuncio');
const { registrar } = require('./equipe');
const { ErroPainel } = require('./erros');
const { log } = require('../../util/logger');
const { ehRateLimit } = require('../../util/ratelimit');
const { statusDe } = require('../entrega/fila');

const nome = 'Anúncio do Global';
const autor = 'Anúncios do Global';
const avatar = SITE + '/assets/anuncio.png';
let ultimo = null;
let preparando = false;
let arquivo;

function validar(dados) {
  const { destino, formato, cor = '#0330ef' } = dados;
  if (!['global', 'pontes', 'ambos'].includes(destino) || !['texto', 'embed'].includes(formato)) {
    throw new ErroPainel(400, 'Escolha o destino e o formato do anúncio.');
  }
  const texto = campo => typeof campo === 'string' ? campo.trim() : '';
  const descricao = texto(dados.descricao);
  const titulo = formato === 'embed' ? texto(dados.titulo) : '';
  const rodape = formato === 'embed' ? texto(dados.rodape) : '';
  if (!descricao || descricao.length > 1800 || titulo.length > 100 || rodape.length > 90 ||
      typeof cor !== 'string' || !/^#[0-9a-f]{6}$/i.test(cor)) {
    throw new ErroPainel(400, 'Confira o texto, o tamanho dos campos e a cor.');
  }
  return { destino, formato, descricao, titulo, rodape, cor };
}

async function destinos(escopo) {
  const lista = escopo === 'pontes' ? [] : [...await globais.listarDestinosAtivos()];
  if (escopo !== 'global') {
    const pontes = await conexoes.carregarPontes();
    const bloqueados = new Set(await Bloqueio.find({ tipo: 'servidor' }).distinct('id'));
    for (const ponte of pontes.values()) {
      for (const d of conexoes.destinosDaPonte(ponte, null)) {
        if (!bloqueados.has(d.guildId) && !globais.destinoSuspenso(d.guildId)) lista.push(d);
      }
    }
  }
  const canais = new Map();
  for (const d of lista) {
    if (d.canalId) canais.set(d.plataforma + ':' + d.canalId, d);
  }
  return [...canais.values()];
}

function conteudo(a, plataforma) {
  const stoat = plataforma === 'stoat';
  if (a.formato === 'texto') return { content: stoat ? a.descricao.replace(/@/g, '@\u200b') : a.descricao };
  const embed = { ...(a.titulo && { title: a.titulo }), description: a.descricao };
  if (stoat) {
    if (a.rodape) embed.description += '\n\n' + a.rodape;
    return { embeds: [{ ...embed, colour: a.cor }] };
  }
  return { embeds: [{ ...embed, color: parseInt(a.cor.slice(1), 16), ...(a.rodape && { footer: { text: a.rodape } }) }] };
}

async function criarStoat(api, canalId) {
  if (!arquivo) {
    arquivo = fetch(avatar, { signal: AbortSignal.timeout(8000) }).then(async res => {
      if (!res.ok || !res.headers.get('content-type')?.startsWith('image/png')) throw new Error('Ícone indisponível');
      return Buffer.from(await res.arrayBuffer());
    });
    arquivo.catch(() => { arquivo = null; });
  }
  const imagem = await api.enviarArquivo(await arquivo, 'anuncio.png', 'avatars');
  const criado = await api.requisitar('POST', '/channels/' + encodeURIComponent(canalId) + '/webhooks', { corpo: { name: nome, avatar: imagem } });
  if (!criado?.token || !criado.id) throw new Error('Webhook indisponível');
  const credencial = { webhookId: criado.id, token: criado.token };
  await WebhookAnuncio.updateOne({ canalId }, { $set: credencial }, { upsert: true });
  return credencial;
}

async function enviarStoat(canalId, corpo, id, renovar = false) {
  const api = require('../../plataformas/stoat/api');
  const salvo = renovar ? null : await WebhookAnuncio.findOne({ canalId }).select('+token').lean();
  const webhook = salvo || await criarStoat(api, canalId).catch(e => {
    if (ehRateLimit(e) || statusDe(e) === 429) throw e;
    return null;
  });
  if (!webhook) return false;
  try {
    await api.requisitar('POST', '/webhooks/' + encodeURIComponent(webhook.webhookId) + '/' + encodeURIComponent(webhook.token), {
      corpo, cabecalhos: { 'Idempotency-Key': id }
    });
    return true;
  } catch (e) {
    if (salvo && [401, 404].includes(e.status)) {
      await WebhookAnuncio.deleteOne({ canalId, webhookId: webhook.webhookId });
      return enviarStoat(canalId, corpo, id, true);
    }
    throw e;
  }
}

async function enviarWebhook(d, corpo, id) {
  if (d.plataforma === 'stoat') return enviarStoat(d.canalId, corpo, id);
  const comum = { ...corpo, username: nome, allowedMentions: { parse: [] } };
  if (d.plataforma === 'fluxer') {
    const { enviarPorWebhook } = require('../entrega/transporte');
    return Boolean(await enviarPorWebhook(d, { ...comum, avatarUrl: avatar }, null));
  }
  if (d.plataforma !== 'discord') throw new Error('Plataforma inválida');
  const webhooks = require('../../plataformas/discord/webhooks');
  const webhook = await webhooks.obterWebhook(d);
  if (!webhook) return false;
  await webhook.send({ ...comum, avatarURL: avatar, threadId: d.canalPaiId ? d.canalId : undefined });
  return true;
}

function webhookRecusado(erro) {
  const status = statusDe(erro);
  if (status === 429 || ehRateLimit(erro)) return false;
  if ([401, 403, 404].includes(status)) return true;
  const codigo = Number(erro?.code ?? erro?.rawError?.code);
  return [10015, 30007, 50013, 50027, 60003].includes(codigo);
}

async function publicar(d, anuncio) {
  const rede = plataformas.obterPlataforma(d.plataforma);
  if (!rede) throw new Error('Plataforma indisponível');
  const corpo = conteudo(anuncio, d.plataforma);
  const id = randomUUID();
  const prioridade = { prioridade: 'baixa' };
  try {
    const enviado = await rede.enfileirar(d.canalId, () => enviarWebhook(d, corpo, id), prioridade);
    if (enviado) return;
  } catch (e) {
    if (!webhookRecusado(e)) throw e;
  }

  const embed = corpo.embeds?.[0];
  const texto = embed?.description ?? corpo.content;
  const cor = anuncio.cor || '#0330ef';
  if (d.plataforma === 'stoat') {
    const api = require('../../plataformas/stoat/api');
    const description = embed?.title ? '**' + embed.title + '**\n\n' + texto : texto;
    const aviso = { title: autor, icon_url: avatar, description, colour: cor };
    return rede.enfileirar(d.canalId, () => api.enviarMensagem(d.canalId, { embeds: [aviso] }), prioridade);
  }
  return rede.enviarEmbed(d.canalId, {
    ...embed, description: texto, color: parseInt(cor.slice(1), 16), author: { name: autor, icon_url: avatar }
  });
}

async function distribuir(canais, anuncio, estado) {
  let proximo = 0;
  async function enviar() {
    while (proximo < canais.length) {
      const canal = canais[proximo++];
      try {
        await publicar(canal, anuncio);
        estado.enviados++;
      } catch {
        estado.falhas++;
        log.warn('ANUNCIO', 'Falha de entrega em ' + canal.plataforma + ' no canal ' + canal.canalId);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, canais.length) }, enviar));
  estado.finalizado = true;
}

function statusAtual() {
  return { envio: ultimo };
}

async function iniciar(usuario, dados) {
  if (!usuario.administrador) throw new ErroPainel(403, 'Apenas administradores podem enviar anúncios.');
  const anuncio = validar(dados);
  if (preparando || (ultimo && (!ultimo.finalizado || Date.now() - ultimo.inicio < 30000))) {
    throw new ErroPainel(429, 'Aguarde o envio anterior e o intervalo de 30 segundos.');
  }
  preparando = true;
  try {
    const canais = await destinos(anuncio.destino);
    if (!canais.length) throw new ErroPainel(409, 'Não há canais ativos nesse destino.');
    const estado = { inicio: Date.now(), total: canais.length, enviados: 0, falhas: 0, finalizado: false };
    await registrar(usuario, 'anuncio:enviar', { destino: anuncio.destino, formato: anuncio.formato, total: canais.length });
    ultimo = estado;
    distribuir(canais, anuncio, estado).catch(() => {
      estado.falhas = estado.total - estado.enviados;
      estado.finalizado = true;
    });
    return statusAtual();
  } finally {
    preparando = false;
  }
}

module.exports = { iniciar, statusAtual, destinos, validar, conteudo, publicar };
