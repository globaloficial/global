process.env.SUPORTE_SEGREDO = require('node:crypto').randomUUID();
process.env.FLUXER_CLIENT_ID = 'teste';
process.env.FLUXER_CLIENT_SECRET = 'teste';
process.env.DISCORD_CLIENT_ID = 'teste';
process.env.DISCORD_CLIENT_SECRET = 'teste';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const H = require('./harness/falsos');
H.instalarApi(H.criarApi());
H.instalarApiDiscord(H.criarApiDiscord());
const { tratarRotaDash } = require('../src/services/dashboard/rotas');
const sessao = require('../src/services/suporte/sessao');
const login = require('../src/services/suporte/login');
const contas = require('../src/services/dashboard/contas');
const { validarLayout, formatar } = require('../src/services/dashboard/layout');
const aoVivo = require('../src/services/dashboard/aoVivo');
const servidores = require('../src/services/dashboard/servidores');
const plataformas = require('../src/services/dashboard/plataformas');
const { SITE } = require('../src/services/suporte/config');
const pessoa = { id: '123456789012345678', plataforma: 'fluxer', nome: 'Teste' };
const cookie = sessao.criarSessao(pessoa).split(';')[0];

async function solicitar(path, method = 'GET', body, origin = SITE, session = cookie) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  req.headers = { cookie: session, origin };
  req.method = method;
  const res = {
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    end(data) { this.data = JSON.parse(data); }
  };
  await tratarRotaDash(req, res, new URL('/dash/' + path, SITE));
  return res;
}

test('a área privada valida sessão, origem e cargo a cada acesso', async () => {
  assert.equal((await solicitar('equipe/chat', 'GET', null, SITE, '')).status, 401);
  assert.equal((await solicitar('equipe/chat')).status, 403);
  assert.equal((await solicitar('perfil', 'PATCH', {}, 'https://site.example')).status, 403);
  const doc = { userId: pessoa.id, staff: true };
  H.dados.get('User').push(doc);
  const r = await solicitar('equipe/chat');
  assert.equal(r.status, 200);
  assert.equal(r.headers['Cache-Control'], 'no-store');
  doc.staff = false;
  assert.equal((await solicitar('equipe/chat')).status, 403);
});

test('vínculo exige duas confirmações OAuth, a mesma sessão e confirmação final de uso único', async t => {
  const inicio = await solicitar('perfil/iniciar', 'POST', {});
  const sid = sessao.idSessao({ headers: { cookie } });
  const request = (estado, loginCookie = cookie) => ({ headers: { cookie: loginCookie + '; ' + estado.split(';')[0] } });
  const url = link => new URL('/?code=teste&state=' + new URL(link).searchParams.get('state'), SITE);
  const outra = { id: '223456789012345678', nome: 'Outra', plataforma: 'discord' };
  t.mock.method(global, 'fetch', async link => ({
    ok: true, json: async () => link.endsWith('/token') ? { access_token: 'teste' } : link.includes('discord') ? outra : pessoa
  }));
  assert.equal(inicio.status, 200);
  assert.match(inicio.headers['Set-Cookie'], /HttpOnly; Secure; SameSite=Lax/);
  assert.doesNotMatch(inicio.headers['Set-Cookie'], /Domain=/);
  const req = request(inicio.headers['Set-Cookie']);
  const segundo = await login.concluirLogin(req, 'fluxer', url(inicio.data.url));
  assert.match(segundo.destino, /^https:\/\/discord.com/);
  await assert.rejects(login.concluirLogin(request(segundo.cookies[0], sessao.criarSessao(pessoa)), 'discord', url(segundo.destino)));
  await login.concluirLogin(request(segundo.cookies[0]), 'discord', url(segundo.destino));
  assert.equal(login.pendente(sid).id, outra.id);
  const salvar = t.mock.method(contas, 'vincular', async () => {});
  assert.equal((await solicitar('perfil/vincular', 'POST', { id: outra.id })).status, 200);
  assert.equal((await solicitar('perfil/vincular', 'POST', { id: outra.id })).status, 409);
  assert.equal(salvar.mock.callCount(), 1);
});

test('badges vinculadas são visuais e a ordenação separa os grupos', async () => {
  const u = { plataforma: 'discord', id: 'u', conta: { badges: ['active'] }, vinculo: { fluxer: { id: 'b' }, ordem: [] } };
  H.dados.get('User').push({ userId: 'b', badges: ['partner'], staff: true });
  const visual = await contas.perfil('discord', 'u', u.conta, u.vinculo);
  assert.deepEqual(visual.badges, ['staff', 'partner', 'active']);
  assert.equal(visual.staff, undefined);
  for (const ordem of [['active', 'staff', 'partner'], ['developer', 'staff', 'active'], ['staff', 'active', 'active']]) {
    await assert.rejects(contas.preferencias(u, { ordem, destaque: null }), { status: 400 });
  }
});

test('confere a identidade da plataforma e restringe o layout ao dono', async t => {
  const id = '135791357913579135';
  t.mock.method(plataformas, 'guildDe', async () => ({ id, ownerId: 'dono' }));
  t.mock.method(plataformas, 'permissoesDoUsuario', async (_, guild, user) => ({ pode: user === 'discord-id' }));
  await assert.rejects(servidores.abrirServidor(pessoa, 'discord', id), { status: 403 });
  const usuario = { ...pessoa, ids: { discord: 'discord-id' } };
  await servidores.abrirServidor(usuario, 'discord', id);
  await assert.rejects(servidores.alterarServidor(usuario, 'discord', id, { layout: null }), { status: 403 });
});

test('o formato exige badge, nome de exibição e mensagem e mantém dados privados ocultos', () => {
  const autor = '[$badge] [$plataform] $nickname ($username)';
  const corpo = '$message\n$servername · $profile{Meu perfil}';
  for (const invalido of ['$nickname', '$badge', '$badge $username', '$badge $nickname $message', '[$badge $nickname', '$badge $nickname $fake', '$badge $nickname $nickname']) {
    assert.throws(() => validarLayout({ autor: invalido, corpo }), { status: 400 });
  }
  for (const invalido of ['', '@everyone', '$message $message', '$message $profile{}', '$message $profile{$badge}', '$message $profile{a', '$message https://teste.com']) {
    assert.throws(() => validarLayout({ autor, corpo: invalido }), { status: 400 });
  }
  const layout = validarLayout({ autor, corpo });
  const info = { username: 'lia', nickname: 'Lia', rotuloOrigem: 'Fluxer', rotuloBadge: 'Staff', nomeServidor: 'Café', perfilUrl: 'url' };
  const curto = validarLayout({ autor: '[$badge] $nickname', corpo });
  assert.equal(formatar(curto, info, 'Oi').info.authorText, '[Staff] Lia');
  assert.equal(formatar(curto, { ...info, nickname: '' }, 'Oi').info.authorText, '[Staff] lia');
  const antigo = { autor: '$username · $badge', corpo };
  assert.equal(formatar(antigo, info, 'Oi').info.authorText, 'Lia · Staff');
  assert.equal(antigo.autor, '$username · $badge');
  const envio = formatar(layout, info, 'Olá $username');
  assert.equal(envio.info.authorText, '[Staff] [Fluxer] Lia (lia)');
  assert.equal(envio.conteudo, 'Olá $username\nCafé · [Meu perfil](<url>)');
  const privado = formatar(layout, { ...info, rotuloBadge: null, ocultarPerfil: true, ocultarServidor: true }, 'Oi');
  assert.equal(privado.info.authorText, '[Fluxer] Lia (lia)');
  assert.equal(privado.conteudo, 'Oi');
  assert.equal(formatar({ ordem: ['usuario', 'mensagem', 'servidor'] }, info, 'Oi').conteudo, 'Oi\nCafé');
});

test('chat mantém no máximo cem mensagens e exclui pontes privadas', async () => {
  const msg = { author: { id: '1' }, content: 'Mensagem' };
  for (let i = 0; i < 105; i++) aoVivo.registrar({ ...msg, id: i }, { plataforma: 'fluxer' });
  aoVivo.registrar({ ...msg, id: 'interna' }, { ponteId: 'ponte' });
  assert.equal(aoVivo.listar().length, 100);
  assert.equal(aoVivo.listar()[0].id, '104');
  await assert.rejects(aoVivo.moderar(pessoa, '104', 'banir', {}), { status: 403 });
});

test('a capa da atualização é recebida como arquivo PNG somente de autores', async t => {
  const Atualizacao = require('../src/models/Atualizacao');
  const Contador = require('../src/models/Contador');
  const autor = { ...pessoa, id: require('../src/config').DONO_ID };
  const autenticado = sessao.criarSessao(autor).split(';')[0];
  const png = require('node:fs').readFileSync(require.resolve('../src/assets/icons/link.png'));
  const criar = Atualizacao.create;
  t.after(() => { Atualizacao.create = criar; });
  Atualizacao.create = async item => item;
  t.mock.method(Contador, 'findOneAndUpdate', async () => ({ valor: 1 }));

  async function enviar(session, dados, substituir = {}) {
    const form = new FormData();
    form.append('dados', JSON.stringify({ titulo: 'Teste', descricao: 'Post', tag: 'site', publicado: false }));
    form.append('imagem', new Blob([dados], { type: 'image/png' }), 'capa.png');
    for (const [campo, valor] of Object.entries(substituir)) form.set(campo, valor);
    const envio = new Response(form);
    const req = Readable.from([Buffer.from(await envio.arrayBuffer())]);
    req.headers = { cookie: session, origin: SITE, 'content-type': envio.headers.get('content-type') };
    req.method = 'POST';
    const res = { writeHead(status) { this.status = status; }, end() {} };
    await tratarRotaDash(req, res, new URL('/dash/atualizacoes', SITE));
    return res.status;
  }

  assert.equal(await enviar(cookie, png), 403);
  assert.equal(await enviar(autenticado, 'inválida'), 400);
  assert.equal(await enviar(autenticado, png, { imagem: 'capa.png' }), 400);
  assert.equal(await enviar(autenticado, png, { dados: new Blob(['{}']) }), 400);
  assert.equal(await enviar(autenticado, png), 201);
});

test('catálogo e entrega de badges exigem equipe e preservam a identidade de cada plataforma', async t => {
  const rota = 'equipe/badges';
  const id = '335791357913579135';
  const stoat = '01M7ZPBRQA2YZXZMYHFF1D65P6';
  const usuario = { userId: '124455667788990012', staff: false };
  const sessaoEquipe = sessao.criarSessao({ ...pessoa, id: usuario.userId }).split(';')[0];
  const requisitar = (path, metodo, dados) => solicitar(path, metodo, dados, SITE, sessaoEquipe);
  const User = require('../src/models/User');
  const historico = require('../src/models/AlteracaoPainel');
  const redes = require('../src/plataformas');
  const registro = { userId: id, badges: [], badgesPorPlataforma: { fluxer: [], discord: [] } };
  H.dados.get('User').push(usuario, registro);
  const operacoes = [];
  historico.create = async dados => operacoes.push(dados);
  t.after(() => { usuario.staff = false; delete historico.create; });
  t.mock.method(redes, 'obterPlataforma', rede => ({
    buscarUsuario: async alvo => alvo === id || alvo === stoat ? { id: alvo, username: rede } : null
  }));
  t.mock.method(User, 'updateOne', async (filtro, op) => {
    const doc = H.dados.get('User').find(u => u.userId === filtro.userId);
    for (const [chave, badge] of Object.entries(op.$addToSet || op.$pull || {})) {
      const lista = chave === 'badges' ? doc.badges : doc.badgesPorPlataforma[chave.split('.')[1]];
      if (op.$addToSet && !lista.includes(badge)) lista.push(badge);
      if (op.$pull && lista.includes(badge)) lista.splice(lista.indexOf(badge), 1);
    }
  });
  const dados = { nome: 'Pioneiro', icone: 'partner' };
  assert.equal((await requisitar(rota, 'POST', dados)).status, 403);
  usuario.staff = true;
  assert.equal((await requisitar(rota + '/stoat/' + id)).status, 400);
  assert.equal((await requisitar(rota + '/stoat/' + stoat)).data.username, 'stoat');
  assert.equal((await requisitar(rota + '/discord/123456789012345678')).status, 404);
  assert.equal((await requisitar(rota, 'POST', { ...dados, nome: 'Staff' })).status, 409);
  assert.equal((await requisitar(rota, 'POST', { ...dados, icone: '../staff' })).status, 400);
  const criada = await requisitar(rota, 'POST', dados);
  assert.equal(criada.status, 200);
  const nova = criada.data.catalogo.find(b => b.nome === dados.nome);
  assert.equal(nova.azul, false);
  assert.equal((await requisitar(rota, 'POST', dados)).status, 409);
  const original = await requisitar(rota + '/partner', 'PATCH', { nome: 'Parceria', icone: 'active' });
  assert.equal(original.data.catalogo.find(b => b.id === 'partner').icone, 'active');
  const alvo = rota + '/discord/' + id;
  assert.equal((await requisitar(alvo, 'PATCH', { badge: 'staff', ativa: true })).status, 403);
  const mudar = ativa => requisitar(alvo, 'PATCH', { badge: nova.id, ativa });
  assert.deepEqual((await mudar(true)).data.badges, [nova.id]);
  assert.deepEqual((await requisitar(rota + '/fluxer/' + id)).data.badges, []);
  assert.equal((await requisitar(rota + '/' + nova.id, 'PATCH', { ...dados, nome: 'Fundador' })).status, 200);
  const visual = await contas.perfil('discord', id, registro, null);
  assert.equal(visual.definicoes[0].nome, 'Fundador');
  assert.equal(require('../src/services/badges').badgeAtiva(visual), nova.id);
  assert.deepEqual((await mudar(false)).data.badges, []);
  assert.equal(operacoes.length, 5);
  usuario.staff = false;
  assert.equal((await requisitar(rota)).status, 403);
});
