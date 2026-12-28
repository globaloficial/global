const http = require('http');
const { STATS_PORT, STATS_ORIGEM } = require('../config');
const { obterEstatisticas } = require('./estatisticas');
const atualizacoes = require('./atualizacoes');
const { tratarRotaSuporte, ehRotaSuporte } = require('./suporte/rotas');
const { tratarRotaDash, ehRotaDash } = require('./dashboard/rotas');
const { log } = require('../util/logger');

const ORIGENS = [...new Set([
  ...STATS_ORIGEM.split(',').map((origem) => origem.trim()).filter(Boolean),
  'https://globalbot.site'
])];

function cabecalhos(req) {
  const origem = req.headers.origin;

  return {
    'Access-Control-Allow-Origin': ORIGENS.includes(origem) ? origem : ORIGENS[0],
    'Vary': 'Origin',
    'Cache-Control': 'public, max-age=30',
    'Content-Type': 'application/json; charset=utf-8'
  };
}

function responder(req, res, status, corpo) {
  res.writeHead(status, cabecalhos(req));
  res.end(JSON.stringify(corpo));
}

async function rotaDeAtualizacoes(req, res, url) {
  const [, numeroTexto, recurso] = url.pathname.split('/').filter(Boolean);
  const numero = Number(numeroTexto);

  if (req.method !== 'GET') return responder(req, res, 405, { erro: 'Método não permitido' });

  if (!numeroTexto) return responder(req, res, 200, { atualizacoes: await atualizacoes.listarPublicas(), tags: atualizacoes.TAGS });

  if (!Number.isInteger(numero) || numero < 1) return responder(req, res, 404, { erro: 'Não encontrado' });

  if (recurso === 'imagem') {
    const imagem = await atualizacoes.imagemPublica(numero);
    if (!imagem) return responder(req, res, 404, { erro: 'Não encontrado' });

    res.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Type': imagem.tipo,
      'Content-Length': imagem.dados.length
    });
    return res.end(imagem.dados);
  }

  const item = await atualizacoes.obterPublica(numero);
  if (!item) return responder(req, res, 404, { erro: 'Não encontrado' });
  return responder(req, res, 200, item);
}

async function tratarRequisicao(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/ilha/v18') return require('./ilha').rota(req, res);

  if (req.method === 'GET' && url.pathname.startsWith('/perfil/stoat/')) {
    try {
      const perfil = await require('./perfilPublico').consultar(req, url.pathname.slice('/perfil/stoat/'.length));
      if (perfil?.limite) return responder(req, res, 429, { erro: 'Aguarde um minuto.' });
      return responder(req, res, perfil ? 200 : 404, perfil || { erro: 'Perfil indisponível.' });
    } catch (e) {
      return responder(req, res, e.status === 404 ? 404 : 503, { erro: 'Perfil indisponível.' });
    }
  }

  if (ehRotaDash(url.pathname)) {
    await tratarRotaDash(req, res, url);
    return;
  }

  if (ehRotaSuporte(url.pathname)) {
    await tratarRotaSuporte(req, res, url);
    return;
  }

  if (url.pathname === '/updates' || url.pathname.startsWith('/updates/')) {
    try {
      await rotaDeAtualizacoes(req, res, url);
    } catch (e) {
      log.error('API', 'Falha ao listar as atualizações', e);
      responder(req, res, 500, { erro: 'Atualizações indisponíveis' });
    }
    return;
  }

  if (req.method !== 'GET' || url.pathname !== '/stats') {
    responder(req, res, 404, { erro: 'Não encontrado' });
    return;
  }

  try {
    responder(req, res, 200, await obterEstatisticas());
  } catch (e) {
    log.error('API', 'Falha ao gerar as estatísticas', e);
    responder(req, res, 500, { erro: 'Estatísticas indisponíveis' });
  }
}

function iniciarApiPublica() {
  if (!STATS_PORT) return null;

  try { require('./ilha').iniciarConsole(); }
  catch { log.warn('ILHA', 'Console indisponível. Teste desativado.'); }
  const servidor = http.createServer(tratarRequisicao);
  servidor.listen(STATS_PORT, () => log.ok('API', `Estatísticas em http://localhost:${STATS_PORT}/stats`));
  return servidor;
}

module.exports = { iniciarApiPublica };
