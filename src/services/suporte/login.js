const { API, SITE, DASH_SITE, PROVEDORES } = require('./config');
const sessao = require('./sessao');

const redirecionar = (provedor) => `${API}/auth/${provedor}/callback`;

const destinoDoRetorno = (retorno) => (retorno === 'suporte' ? SITE + '/suporte' : DASH_SITE + '/dashboard');

const pendentes = new Map();
const consultas = new Map();

function consultarConvites(sid, rede, id) {
  const item = consultas.get(sid)?.get(rede);
  return item && item.expira > Date.now() && item.id === id ? item.servidores : null;
}

function limparConvites(sid) {
  consultas.delete(sid);
}

async function buscarConvites(sid, usuario, token) {
  const { plataforma, id } = usuario;
  const servidores = [];
  const url = new URL(PROVEDORES[plataforma].usuario + '/guilds');
  url.searchParams.set('limit', '100');
  const signal = AbortSignal.timeout(12000);
  for (;;) {
    const resposta = await fetch(url.href, { headers: { Authorization: 'Bearer ' + token }, signal });
    if (!resposta.ok) throw new Error('Falha ao consultar servidores.');
    const lista = await resposta.json();
    if (!Array.isArray(lista)) throw new Error('Resposta de servidores inválida.');
    for (const guild of lista) {
      if (!/^\d+$/.test(guild.id) || !guild.name) continue;
      if (!guild.owner && guild.owner_id !== id && !(BigInt(guild.permissions || 0) & 40n)) continue;
      const host = plataforma === 'discord' ? 'cdn.discordapp.com' : 'fluxerusercontent.com';
      const ext = plataforma === 'discord' ? 'webp' : 'png';
      const icone = guild.icon && /^[\w-]+$/.test(guild.icon)
        ? 'https://' + host + '/icons/' + guild.id + '/' + guild.icon + '.' + ext + '?size=128' : null;
      servidores.push({ id: guild.id, nome: guild.name, plataforma, icone });
    }
    if (lista.length < 100) break;
    const ultimo = lista.at(-1).id;
    if (!ultimo || url.searchParams.get('after') === ultimo) throw new Error('Página de servidores repetida.');
    url.searchParams.set('after', ultimo);
  }
  if (!consultas.has(sid)) consultas.set(sid, new Map());
  consultas.get(sid).set(plataforma, { id, servidores, expira: Date.now() + 600000 });
}

const comprovantes = new Map();

function confirmarStoat(sid, usuario, destino) {
  const inicio = iniciarLogin(usuario.plataforma, 'confirmar-stoat', sid);
  if (!inicio) return null;
  const estado = new URL(inicio.url).searchParams.get('state');
  comprovantes.set(estado, { destino, exp: Date.now() + 180000 });
  setTimeout(() => comprovantes.delete(estado), 180000).unref();
  return inicio;
}
setInterval(() => {
  for (const [sid, redes] of consultas) {
    for (const [rede, item] of redes) if (item.expira <= Date.now()) redes.delete(rede);
    if (!redes.size) limparConvites(sid);
  }
  for (const sid of pendentes.keys()) pendente(sid);
}, 60000).unref();

function pendente(sid, consumir = false) {
  const item = pendentes.get(sid);
  if (consumir || item?.exp <= Date.now()) pendentes.delete(sid);
  return item?.exp > Date.now() ? item.usuario : null;
}

function iniciarLogin(provedor, retorno, sid = null) {
  const config = PROVEDORES[provedor];
  if (!config || !config.clientId) return null;

  const { estado, cookie } = sessao.criarEstado(provedor, sid ? retorno : retorno === 'dash' ? 'dash' : 'suporte', sid);
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirecionar(provedor),
    response_type: 'code',
    scope: sid && retorno === 'convites' ? 'identify guilds' : config.escopo,
    state: estado
  });

  return { url: `${config.autorizar}?${params}`, cookie };
}

async function trocarCodigo(provedor, codigo) {
  const config = PROVEDORES[provedor];
  const resposta = await fetch(config.token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: 'authorization_code',
      code: codigo,
      redirect_uri: redirecionar(provedor)
    })
  });
  if (!resposta.ok) throw new Error(`Troca do código falhou (${resposta.status})`);

  const dados = Object(await resposta.json());
  if (!dados.access_token) throw new Error('Resposta sem access_token');
  return dados.access_token;
}

async function buscarUsuario(provedor, token) {
  const config = PROVEDORES[provedor];
  const resposta = await fetch(config.usuario, { headers: { Authorization: `Bearer ${token}` } });
  if (!resposta.ok) throw new Error(`Leitura do usuário falhou (${resposta.status})`);

  const dados = Object(await resposta.json());
  if (!dados.id) throw new Error('Usuário sem id');

  return {
    plataforma: provedor,
    id: String(dados.id),
    nome: String(dados.global_name || dados.username || 'Usuário').slice(0, 64),
    username: String(dados.username || '').slice(0, 64),
    discriminator: String(dados.discriminator ?? '').slice(0, 8),
    avatar: dados.avatar ? config.avatar(dados.id, dados.avatar) : null
  };
}

async function concluirLogin(req, provedor, url) {
  const codigo = url.searchParams.get('code');
  const estado = sessao.validarEstado(req, provedor, url.searchParams.get('state'));
  const base = destinoDoRetorno(estado && estado.retorno);

  if (!codigo || !estado) {
    return { destino: `${base}?login=erro`, cookies: [sessao.limparCookie(sessao.COOKIE_ESTADO)] };
  }

  try {
    if (estado.sid && sessao.idSessao(req) !== estado.sid) throw new Error('Sessão expirada');
    const token = await trocarCodigo(provedor, codigo);
    const usuario = await buscarUsuario(provedor, token);
    if (estado.sid) {
      const atual = sessao.usuarioDaRequisicao(req);
      if (!atual) throw new Error('Sessão expirada');
      if (estado.retorno === 'convites') {
        const conta = await require('../dashboard/contas').carregar(atual);
        if (conta.ids[provedor] !== usuario.id) throw new Error('Entre na conta vinculada à dashboard.');
        await buscarConvites(estado.sid, usuario, token);
        return { destino: base + '#/convites', cookies: [sessao.limparCookie(sessao.COOKIE_ESTADO)] };
      }
      if (estado.retorno === 'confirmar-stoat') {
        const prova = comprovantes.get(estado.estado);
        comprovantes.delete(estado.estado);
        if (!prova || prova.exp <= Date.now() || atual.id !== usuario.id || atual.plataforma !== provedor) {
          throw new Error('Confirmação expirada');
        }
        pendentes.set(estado.sid, { usuario: prova.destino, exp: Date.now() + 180000 });
        return { destino: base + '#/perfil', cookies: [sessao.limparCookie(sessao.COOKIE_ESTADO)] };
      }
      if (estado.retorno === 'confirmar') {
        if (atual.id !== usuario.id || atual.plataforma !== provedor) throw new Error('Conta diferente');
        const outro = provedor === 'discord' ? 'fluxer' : 'discord';
        const inicio = iniciarLogin(outro, 'vincular', estado.sid);
        if (!inicio) throw new Error('Provedor indisponível');
        return { destino: inicio.url, cookies: [inicio.cookie] };
      }
      if (estado.retorno !== 'vincular' || atual.plataforma === provedor) throw new Error('Vínculo inválido');
      pendentes.set(estado.sid, { usuario, exp: Date.now() + 180000 });
      return { destino: base + '#/perfil', cookies: [sessao.limparCookie(sessao.COOKIE_ESTADO)] };
    }

    return {
      destino: `${base}?login=ok`,
      cookies: [sessao.criarSessao(usuario), sessao.limparCookie(sessao.COOKIE_ESTADO)]
    };
  } catch (e) {
    if (estado.retorno === 'convites') {
      return { destino: base + '#/convites/erro', cookies: [sessao.limparCookie(sessao.COOKIE_ESTADO)] };
    }
    e.destino = `${base}?login=erro`;
    throw e;
  }
}

module.exports = { consultarConvites, limparConvites, confirmarStoat, pendente, iniciarLogin, concluirLogin };
