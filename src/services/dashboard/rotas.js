const { DASH_SITE, LIMITES, suporteAtivo } = require('../suporte/config');
const sessao = require('../suporte/sessao');
const login = require('../suporte/login');
const contas = require('./contas');
const { contaComAvatar } = require('./avatar');
const aoVivo = require('./aoVivo');
const { criarLimitador } = require('../../util/limiteRequisicoes');
const { log } = require('../../util/logger');
const { ErroPainel } = require('./erros');
const servidores = require('./servidores');
const equipe = require('./equipe');
const pontes = require('./pontes');
const atualizacoes = require('../atualizacoes');

const limiteExcedido = criarLimitador({ maximo: 90 });
const limiteEscrita = criarLimitador({ maximo: 20 });

async function lerImagem(bytes, tipo, badge) {
  try {
    const form = await new Response(bytes, { headers: { 'Content-Type': tipo } }).formData();
    const imagem = form.get('imagem');
    const texto = form.get('dados');
    if (typeof texto !== 'string' || !imagem || typeof imagem === 'string' || imagem.type !== 'image/png') throw new Error();
    const dados = JSON.parse(texto);
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) throw new Error();
    return { ...dados, imagem: Buffer.from(await imagem.arrayBuffer()) };
  } catch {
    throw new ErroPainel(400, badge ? 'Confira o ícone da badge.' : 'Envie uma capa PNG e os dados da atualização.');
  }
}

function lerCorpo(req, limite = LIMITES.corpoBytes, capa = false, badge = false) {
  return new Promise((resolve, reject) => {
    let tamanho = 0;
    const partes = [];

    req.on('data', (parte) => {
      tamanho += parte.length;
      if (tamanho > limite) {
        reject(new ErroPainel(413, 'Requisição grande demais'));
        req.destroy();
        return;
      }
      partes.push(parte);
    });

    req.on('end', () => {
      if (!partes.length) return resolve({});
      try {
        const bytes = Buffer.concat(partes);
        if (capa) return resolve(lerImagem(bytes, req.headers['content-type'], badge));
        resolve(JSON.parse(bytes.toString('utf8')));
      } catch {
        reject(new ErroPainel(400, 'JSON inválido'));
      }
    });

    req.on('error', reject);
  });
}

function cabecalhos(extra = {}) {
  return {
    'Access-Control-Allow-Origin': DASH_SITE,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    ...extra
  };
}

function json(res, status, corpo, extra) {
  res.writeHead(status, cabecalhos(extra));
  res.end(JSON.stringify(corpo));
}

async function rotaDeServidor(req, res, usuario, partes, corpo) {
  const [, , plataforma, id, extra, codigo, subrecurso, alvo] = partes;

  if (plataforma && id && extra === 'pontes') {
    if (!codigo && req.method === 'GET') return json(res, 200, await pontes.listar(usuario, plataforma, id));
    if (!codigo && req.method === 'POST') return json(res, 201, await pontes.criar(usuario, plataforma, id, corpo));
    if (codigo === 'entrar' && req.method === 'POST') return json(res, 200, await pontes.entrar(usuario, plataforma, id, corpo));
    if (codigo && !subrecurso && req.method === 'PATCH') return json(res, 200, await pontes.alterar(usuario, plataforma, id, codigo, corpo));
    if (codigo && !subrecurso && req.method === 'DELETE') return json(res, 200, await pontes.encerrar(usuario, plataforma, id, codigo));
    if (codigo && subrecurso === 'participantes' && alvo && req.method === 'DELETE') {
      return json(res, 200, await pontes.removerParticipante(usuario, plataforma, id, codigo, alvo));
    }
    return json(res, 404, { erro: 'Não encontrado' });
  }

  if (!plataforma && req.method === 'GET') {
    return json(res, 200, { servidores: await servidores.listarServidores(usuario) });
  }
  if (plataforma && id && !extra && req.method === 'GET') {
    return json(res, 200, await servidores.detalhesDoServidor(usuario, plataforma, id));
  }
  if (plataforma && id && !extra && req.method === 'PATCH') {
    return json(res, 200, await servidores.alterarServidor(usuario, plataforma, id, corpo));
  }
  if (plataforma && id && extra === 'permissoes' && !codigo && req.method === 'GET') {
    const { guild } = await servidores.abrirServidor(usuario, plataforma, id);
    return json(res, 200, await require('./permissoes').verificar(plataforma, guild));
  }
  if (plataforma && id && extra === 'metricas' && req.method === 'GET') {
    await servidores.abrirServidor(usuario, plataforma, id);
    return json(res, 200, await require('./metricas').metricas(plataforma, id));
  }
  if (plataforma && id && extra === 'logs' && req.method === 'GET') {
    return json(res, 200, { logs: await servidores.logsDoServidor(usuario, plataforma, id) });
  }

  return json(res, 404, { erro: 'Não encontrado' });
}

async function rotaDaEquipe(req, res, usuario, partes, corpo, url) {
  const [, , recurso, tipo, id] = partes;

  if (!usuario.equipe) throw new ErroPainel(403, 'Área restrita à equipe');
  if (recurso === 'logos' && ((partes.length === 3 && req.method === 'GET') || (partes.length === 4 && req.method === 'PATCH'))) {
    return json(res, 200, await require('./logos').gerenciar(usuario, req.method, tipo, corpo));
  }
  if (recurso === 'cores' && partes.length === 5 && ['GET', 'PATCH'].includes(req.method)) {
    return json(res, 200, await require('./cores').corUsuario(usuario, req.method, tipo, id, corpo));
  }
  if (recurso === 'anuncios' && partes.length === 3) {
    if (!usuario.administrador) throw new ErroPainel(403, 'Apenas administradores podem enviar anúncios.');
    const anuncios = require('./anuncios');
    if (req.method === 'GET') return json(res, 200, anuncios.statusAtual());
    if (req.method === 'POST') return json(res, 202, await anuncios.iniciar(usuario, corpo));
  }
  if (recurso === 'badges') return json(res, 200, await require('./badges').gerenciar(usuario, req.method, partes.slice(3), corpo));
  if (recurso === 'chat' && !tipo && req.method === 'GET') {
    return json(res, 200, await aoVivo.listar(url.searchParams.get('antes')));
  }
  if (recurso === 'chat' && tipo && id && req.method === 'POST') {
    return json(res, 200, await aoVivo.moderar(usuario, tipo, id, corpo));
  }
  if (recurso === 'servidores' && req.method === 'GET') {
    return json(res, 200, { servidores: await equipe.todosOsServidores(usuario) });
  }
  if (recurso === 'filtro' && req.method === 'GET') {
    return json(res, 200, await equipe.listarFiltro(usuario));
  }
  if (recurso === 'filtro' && req.method === 'POST') {
    return json(res, 200, await equipe.alterarFiltro(usuario, corpo));
  }
  if (recurso === 'bloqueios' && tipo === 'usuario' && id && req.method === 'GET') {
    return json(res, 200, await equipe.perfilBloqueado(usuario, id));
  }
  if (recurso === 'bloqueios' && !tipo && req.method === 'GET') {
    return json(res, 200, { bloqueios: await equipe.listarBloqueios(usuario) });
  }
  if (recurso === 'bloqueios' && !tipo && req.method === 'POST') {
    return json(res, 200, { bloqueios: await equipe.bloquear(usuario, corpo) });
  }
  if (recurso === 'bloqueios' && tipo && id && req.method === 'DELETE') {
    return json(res, 200, { bloqueios: await equipe.desbloquear(usuario, tipo, id) });
  }

  return json(res, 404, { erro: 'Não encontrado' });
}

async function rotaDeAtualizacoes(req, res, usuario, partes, corpo) {
  const numero = Number(partes[2]);

  if (!partes[2] && req.method === 'GET') return json(res, 200, await atualizacoes.listarTodas(usuario));
  if (!partes[2] && req.method === 'POST') return json(res, 201, await atualizacoes.criar(usuario, corpo));
  if (Number.isInteger(numero) && numero > 0 && req.method === 'PATCH') return json(res, 200, await atualizacoes.alterar(usuario, numero, corpo));
  if (Number.isInteger(numero) && numero > 0 && req.method === 'DELETE') return json(res, 200, await atualizacoes.remover(usuario, numero));

  return json(res, 404, { erro: 'Não encontrado' });
}

async function tratarRotaDash(req, res, url) {
  if (!suporteAtivo()) return json(res, 503, { erro: 'Painel indisponível' });

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cabecalhos());
    return res.end();
  }

  if ((req.headers.origin || req.method !== 'GET') && req.headers.origin !== DASH_SITE) {
    return json(res, 403, { erro: 'Origem não permitida' });
  }

  const partes = url.pathname.split('/').filter(Boolean);
  const identidade = sessao.usuarioDaRequisicao(req);
  try {
    if (!identidade && partes[1] === 'eu' && req.method === 'GET') return json(res, 200, { logado: false });
    if (partes[1] === 'sair' && req.method === 'POST') {
      login.limparConvites(sessao.idSessao(req));
      login.pendente(sessao.idSessao(req), true);
      return json(res, 200, { ok: true }, { 'Set-Cookie': sessao.limparCookie(sessao.COOKIE_SESSAO) });
    }
    if (!identidade) return json(res, 401, { erro: 'Faça login para continuar' });
    const chave = `${identidade.plataforma}:${identidade.id}`;
    if (limiteExcedido(chave) || (req.method !== 'GET' && limiteEscrita(chave))) {
      return json(res, 429, { erro: 'Muitas requisições. Aguarde um instante.' });
    }
    const usuario = await contas.carregar(identidade);
    if (partes[1] === 'eu' && req.method === 'GET') {
      const [perfil, calls] = await Promise.all([
        contaComAvatar(identidade),
        usuario.administrador || require('../call/global').permitido({ codigo: 'GLOBAL' }, usuario, 'gerenciar')
      ]);
      return json(res, 200, { logado: true, usuario: {
        ...perfil, calls, equipe: usuario.equipe, administrador: usuario.administrador,
        atualizacoes: atualizacoes.ehAutor(usuario)
      } });
    }
    const capa = /^multipart\/form-data;/i.test(req.headers['content-type'] || '');
    if (req.method === 'GET' && partes[1] === 'icones' && partes.length === 3) {
      const imagem = await require('../catalogoBadges').imagemBadge(partes[2]);
      if (!imagem) throw new ErroPainel(404, 'Ícone não encontrado.');
      res.writeHead(200, cabecalhos({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' }));
      return res.end(imagem);
    }
    const badge = partes[1] === 'equipe' && partes[2] === 'badges' && usuario.equipe &&
      ((req.method === 'POST' && partes.length === 3) || (req.method === 'PATCH' && partes.length === 4));
    if (capa && !badge && (partes[1] !== 'atualizacoes' || !atualizacoes.ehAutor(usuario))) throw new ErroPainel(403, 'Sem permissão para enviar capas');
    const limiteCorpo = partes[1] === 'atualizacoes' ? 4 * 1024 * 1024 : badge && capa ? 300 * 1024 : LIMITES.corpoBytes;
    const corpo = req.method === 'GET' || req.method === 'DELETE' ? {} : await lerCorpo(req, limiteCorpo, capa, badge);

    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) throw new ErroPainel(400, 'Dados inválidos');
    if (partes[1] === 'convites') {
      const sid = sessao.idSessao(req);
      const redes = ['discord', 'fluxer'].filter(rede => usuario.ids[rede]);
      if (req.method === 'GET') {
        const { todasAsGuilds } = require('./plataformas');
        const resultados = await Promise.all(redes.map(async rede => {
          const lista = login.consultarConvites(sid, rede, usuario.ids[rede]);
          if (!lista) return [rede, null];
          const presentes = new Set((await todasAsGuilds(rede)).map(g => String(g.id)));
          return [rede, lista.filter(g => !presentes.has(g.id))];
        }));
        return json(res, 200, { redes: Object.fromEntries(resultados) });
      }
      if (req.method !== 'POST' || !redes.includes(partes[2])) throw new ErroPainel(403, 'Vincule a conta primeiro.');
      const inicio = login.iniciarLogin(partes[2], 'convites', sid);
      if (!inicio) throw new ErroPainel(503, 'Provedor indisponível.');
      return json(res, 200, { url: inicio.url }, { 'Set-Cookie': inicio.cookie });
    }
    if (partes[1] === 'perfil') {
      const sid = sessao.idSessao(req);
      const outra = usuario.plataforma === 'discord' ? 'fluxer' : 'discord';
      if (req.method === 'GET') {
        const visual = await contas.perfil(usuario.plataforma, usuario.id, usuario.conta, usuario.vinculo);
        const vinculadas = await Promise.all(contas.redes.filter(rede => rede !== usuario.plataforma && usuario.ids[rede])
          .map(rede => contaComAvatar({ ...usuario.vinculo[rede], plataforma: rede })));
        const { totalMensagens, servidorMaisAtivo } = require('../perfilDados');
        const { guildDe } = require('./plataformas');
        const resumos = Object.fromEntries(await Promise.all(Object.entries(usuario.ids).map(async ([rede, id]) => {
          const [mensagens, topo] = await Promise.all([totalMensagens(id, rede).catch(() => null), servidorMaisAtivo(id, rede).catch(() => null)]);
          const servidor = topo && await guildDe(rede, topo.guildId).catch(() => null);
          const contaCriada = rede==='discord' && /^\d{16,20}$/.test(id) ? Number(BigInt(id)>>22n)+1420070400000 : undefined;
          return [rede, { contaCriada, mensagens, servidor: servidor?.name, servidorMensagens: topo?.total }];
        })));
        return json(res, 200, { ...visual, resumos, outra, conta: usuario.vinculo?.[outra] || null, vinculadas, confirmar: login.pendente(sid) });
      }
      if (req.method === 'PATCH') return json(res, 200, await contas.preferencias(usuario, corpo));
      if (req.method === 'POST' && partes[2] === 'iniciar') {
        const destino = corpo.plataforma || outra;
        if (!contas.redes.includes(destino) || usuario.ids[destino]) throw new ErroPainel(409, 'Conta já vinculada.');
        login.pendente(sid, true);
        let inicio;
        if (destino === 'stoat' || usuario.plataforma === 'stoat') {
          const prova = require('../suporte/stoat').consumir(corpo.codigo);
          if (!prova || (usuario.plataforma === 'stoat' && prova.id !== usuario.id)) {
            throw new ErroPainel(400, 'Código inválido ou expirado. Peça outro na DM do Global.');
          }
          inicio = destino === 'stoat' ? login.confirmarStoat(sid, usuario, prova) : login.iniciarLogin(destino, 'vincular', sid);
        } else inicio = login.iniciarLogin(usuario.plataforma, 'confirmar', sid);
        if (!inicio) throw new ErroPainel(503, 'Login indisponível');
        return json(res, 200, { url: inicio.url }, { 'Set-Cookie': inicio.cookie });
      }
      if (req.method === 'POST' && partes[2] === 'vincular') {
        const conta = login.pendente(sid, true);
        if (!conta || corpo.id !== conta.id) throw new ErroPainel(409, 'Confirmação expirada');
        await contas.vincular(usuario, conta);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'DELETE') {
        login.pendente(sid, true);
        if (partes[2] !== 'cancelar') await contas.desvincular(usuario, partes[2]);
        return json(res, 200, { ok: true });
      }
    }
    if (partes[1] === 'calls') return json(res, 200, await require('./calls').acessar(usuario, req.method, partes, corpo));
    if (partes[1] === 'servidores' && partes[4] === 'moderacao') return json(res, 200, await require('./moderacao').executar(usuario, req.method, partes, corpo, url));
    if (partes[1] === 'servidores') return await rotaDeServidor(req, res, usuario, partes, corpo);
    if (partes[1] === 'equipe') return await rotaDaEquipe(req, res, usuario, partes, corpo, url);
    if (partes[1] === 'atualizacoes') return await rotaDeAtualizacoes(req, res, usuario, partes, corpo);

    return json(res, 404, { erro: 'Não encontrado' });
  } catch (e) {
    if (e instanceof ErroPainel) return json(res, e.status, { erro: e.message });
    log.error('PAINEL', 'Falha ao tratar a requisição', e);
    return json(res, 500, { erro: 'Erro interno' });
  }
}

const ehRotaDash = (pathname) => pathname.startsWith('/dash/');

module.exports = { tratarRotaDash, ehRotaDash };
