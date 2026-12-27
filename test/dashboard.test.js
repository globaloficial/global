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
const { validarLayout, formatar, nomeAutor } = require('../src/services/dashboard/layout');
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

test('chat e pontes exibem a plataforma somente ao atravessar redes', () => {
  const redes = { fluxer: 'Fluxer', discord: 'Discord', stoat: 'Stoat' };
  for (const [plataforma, rotuloOrigem] of Object.entries(redes)) {
    const autor = { plataforma, rotuloOrigem, rotuloBadge: 'Staff', nickname: 'Lia', username: 'lia' };
    const info = Object.freeze({ ...autor, authorText: nomeAutor(autor) });
    for (const destino of Object.keys(redes)) {
      const local = plataforma === destino;
      const padrao = formatar(null, info, 'Oi', destino);
      assert.equal(padrao.info.authorText, local ? '[Staff] Lia (lia)' : info.authorText);
      assert.equal(nomeAutor(padrao.info, 32), padrao.info.authorText);
      assert.equal(padrao.info.rotuloOrigem, local ? null : rotuloOrigem);
      const layout = validarLayout({ autor: '[$badge] ($platform) $nickname', corpo: '[$plataform] · $message' });
      const editada = formatar(layout, info, 'Oi [Fluxer]', destino);
      assert.equal(editada.info.authorText, local ? '[Staff] Lia' : '[Staff] (' + rotuloOrigem + ') Lia');
      assert.equal(editada.conteudo, local ? 'Oi [Fluxer]' : '[' + rotuloOrigem + '] · Oi [Fluxer]');
    }
  }
});

test('chat pagina sete dias de mensagens públicas e isola as pontes sem salvar arquivos', async () => {
  const msg = { author: { id: '1' }, content: 'https://globalbot.site', attachments: [
    { contentType: 'image/jpeg', url: 'https://example.org/img' }, { filename: 'teste.MP4' }
  ] };
  for (let i = 100; i < 205; i++) await aoVivo.registrar({ ...msg, id: i }, { plataforma: 'fluxer' });
  await aoVivo.registrar({ ...msg, id: 'interna' }, { ponteId: 'ponte' });
  const docs = H.dados.get('MensagemPainel');
  assert.equal(docs.length, 106);
  assert.deepEqual((await aoVivo.listar(null, 'ponte')).mensagens.map(m => m.id), ['interna']);
  assert.equal((await aoVivo.listar(null, 'outra')).mensagens.length, 0);
  for (const doc of docs) doc.em = new Date(Date.now() - 86400000);
  docs[0].em = new Date(Date.now() - 7 * 86400000);
  const primeira = await aoVivo.listar();
  assert.equal(primeira.mensagens.length, 100);
  const m = primeira.mensagens[0];
  assert.equal(m.id, '204');
  assert.deepEqual(m.midias, ['[imagem]', '[video]']);
  assert.equal(m.texto, msg.content);
  assert.ok(!JSON.stringify(m).includes('example.org'));
  const segunda = await aoVivo.listar(primeira.proxima);
  assert.deepEqual(segunda.mensagens.map(x => x.id), ['104', '103', '102', '101']);
  assert.equal(segunda.proxima, null);
  await assert.rejects(aoVivo.listar('invalido'), { status: 400 });
  await assert.rejects(aoVivo.moderar(pessoa, '104', 'banir', {}), { status: 403 });
  await assert.rejects(aoVivo.moderar({ equipe: true }, '100', 'apagar', {}), { status: 404 });
  await aoVivo.atualizar('204', 'editada');
  assert.equal((await aoVivo.listar()).mensagens[0].texto, 'editada');
  await aoVivo.remover('204');
  assert.equal((await aoVivo.listar()).mensagens[0].id, '203');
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
  const sessaoAdmin = sessao.criarSessao({ ...pessoa, id: '1561676586179100672' }).split(';')[0];
  const admin = (path, metodo, dados) => solicitar(path, metodo, dados, SITE, sessaoAdmin);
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
    buscarUsuario: async alvo => alvo === id || alvo === stoat ? { id: alvo, username: rede, displayAvatarURL: () => 'https://cdn.exemplo/' + rede } : null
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
  assert.equal((await requisitar(rota, 'POST', dados)).status, 403);
  assert.equal((await requisitar(rota + '/verified', 'PATCH', dados)).status, 403);
  assert.equal((await requisitar('equipe/anuncios')).status, 403);
  assert.equal((await requisitar('equipe/anuncios', 'POST', {})).status, 403);
  assert.equal((await admin(rota, 'POST', { ...dados, nome: 'Staff' })).status, 409);
  assert.equal((await admin(rota, 'POST', { ...dados, icone: '../staff' })).status, 400);
  const criada = await admin(rota, 'POST', dados);
  assert.equal(criada.status, 200);
  const nova = criada.data.catalogo.find(b => b.nome === dados.nome);
  assert.equal(nova.azul, false);
  assert.equal((await admin(rota, 'POST', dados)).status, 409);
  const original = await requisitar(rota + '/partner', 'PATCH', { nome: 'Parceria', icone: 'active' });
  assert.equal(original.data.catalogo.find(b => b.id === 'partner').icone, 'active');
  const alvo = rota + '/discord/' + id;
  assert.equal((await requisitar(alvo, 'PATCH', { badge: 'staff', ativa: true })).status, 403);
  const mudar = ativa => requisitar(alvo, 'PATCH', { badge: nova.id, ativa });
  const adicao = await mudar(true);
  assert.deepEqual(adicao.data.badges, [nova.id]);
  assert.equal(adicao.data.avatar, 'https://cdn.exemplo/discord');
  assert.deepEqual((await requisitar(rota + '/fluxer/' + id)).data.badges, []);
  assert.equal((await requisitar(rota + '/' + nova.id, 'PATCH', { ...dados, nome: 'Fundador' })).status, 200);
  const visual = await contas.perfil('discord', id, registro, null);
  assert.equal(visual.definicoes[0].nome, 'Fundador');
  assert.equal(require('../src/services/badges').badgeAtiva(visual), nova.id);
  assert.deepEqual((await mudar(false)).data.badges, []);
  assert.equal(operacoes.length, 5);
  for (const badge of ['developer', 'staff', 'verified']) {
    assert.equal((await requisitar(alvo, 'PATCH', { badge, ativa: true })).status, 403);
    assert.deepEqual((await admin(alvo, 'PATCH', { badge, ativa: true })).data.badges, [badge]);
    assert.equal((await requisitar(alvo, 'PATCH', { badge, ativa: false })).status, 403);
    assert.deepEqual((await admin(alvo, 'PATCH', { badge, ativa: false })).data.badges, []);
  }
  usuario.staff = false;
  assert.equal((await requisitar(rota)).status, 403);
});

test('apenas os dois logins do Fluxer recebem o modo administrador', async () => {
  for (const id of ['1561676586179100672', '1561698550566363137']) {
    for (const plataforma of ['discord', 'fluxer']) {
      const session = sessao.criarSessao({ ...pessoa, id, plataforma }).split(';')[0];
      const eu = await solicitar('eu', 'GET', null, SITE, session);
      assert.equal(eu.data.usuario.administrador, plataforma === 'fluxer');
      const r = await solicitar('equipe/anuncios', 'GET', null, SITE, session);
      assert.equal(r.status, plataforma === 'fluxer' ? 200 : 403);
    }
  }
});

test('o ícone da badge pode ser enviado, preservado e substituído', async t => {
  const { createCanvas } = require('@napi-rs/canvas');
  const imagem = await createCanvas(128, 128).encode('png');
  const session = sessao.criarSessao({ ...pessoa, id: '1561698550566363137' }).split(';')[0];
  const historico = require('../src/models/AlteracaoPainel');
  historico.create = async () => {};
  t.after(() => { delete historico.create; });
  const dados = { nome: 'Arte', icone: 'personalizado' };
  async function enviar(id, conteudo) {
    const form = new FormData();
    form.set('dados', JSON.stringify(dados));
    form.set('imagem', new Blob([conteudo], { type: 'image/png' }), 'icone.png');
    const envio = new Response(form);
    const req = Readable.from([Buffer.from(await envio.arrayBuffer())]);
    req.headers = { cookie: session, origin: SITE, 'content-type': envio.headers.get('content-type') };
    req.method = id ? 'PATCH' : 'POST';
    const res = { writeHead(status) { this.status = status; }, end(data) { this.data = JSON.parse(data); } };
    await tratarRotaDash(req, res, new URL('/dash/equipe/badges/' + id, SITE));
    return res;
  }
  assert.equal((await enviar('', 'inválida')).status, 400);
  const resultado = await enviar('', imagem);
  assert.equal(resultado.status, 200);
  const badge = resultado.data.catalogo.find(b => b.nome === dados.nome);
  assert.match(badge.imagem, /^\/api\/dash\/icones\//);
  const rota = 'equipe/badges/' + badge.id;
  const edicao = await solicitar(rota, 'PATCH', dados, SITE, session);
  assert.equal(edicao.data.catalogo.find(b => b.id === badge.id).imagem, badge.imagem);
  const troca = await enviar(badge.id, imagem);
  const url = troca.data.catalogo.find(b => b.id === badge.id).imagem;
  assert.notEqual(url, badge.imagem);
  const buffer = await require('../src/services/catalogoBadges').imagemBadge(url.split('/').pop());
  assert.equal(buffer.readUInt32BE(16), 128);
});

test('anúncios priorizam webhooks, respeitam o destino e não repetem canais', async t => {
  const redes = require('../src/plataformas');
  const entregas = [];
  const destinos = require('../src/services/destinos');
  const pontes = require('../src/services/pontes');
  const global = { guildId: 'g1', canalId: 'a', plataforma: 'fluxer' };
  const discord = { guildId: 'g2', canalId: 'b', plataforma: 'discord' };
  const stoat = { guildId: 'g3', canalId: 'c', plataforma: 'stoat' };
  t.mock.method(destinos, 'listarDestinosAtivos', async () => [global, { ...global, guildId: 'g4', canalId: 'sem-webhook' }]);
  t.mock.method(pontes, 'carregarPontes', async () => new Map([['p', {
    codigo: 'p', participantes: [global, discord, stoat, { ...discord, canalId: 'd', pausado: true }, { ...discord, canalId: 'e', guildId: 'bloqueado' }]
  }]]));
  H.dados.get('Bloqueio').push({ id: 'bloqueado', tipo: 'servidor' });
  const alternativos = [];
  t.mock.method(redes, 'obterPlataforma', () => ({
    enfileirar: (_, fn) => fn(),
    enviarEmbed: async canal => alternativos.push(canal)
  }));
  const transporte = require('../src/services/entrega/transporte');
  t.mock.method(transporte, 'enviarPorWebhook', async (d, corpo) => d.canalId === 'sem-webhook' ? null : entregas.push(corpo));
  const webhooks = require('../src/plataformas/discord/webhooks');
  t.mock.method(webhooks, 'obterWebhook', async () => ({ send: async corpo => entregas.push(corpo) }));
  const api = require('../src/plataformas/stoat/api');
  const anuncios = require('../src/services/dashboard/anuncios');
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, SITE + '/assets/anuncio.png');
    return new Response('imagem', { headers: { 'Content-Type': 'image/png' } });
  });
  t.mock.method(api, 'enviarArquivo', async (_, nome, categoria) => {
    assert.equal(nome, 'anuncio.png');
    assert.equal(categoria, 'avatars');
    return 'imagem';
  });
  t.mock.method(api, 'requisitar', async (metodo, caminho, opcoes) => {
    if (caminho === '/channels/c/webhooks') {
      assert.deepEqual(opcoes.corpo, { name: 'Anúncio do Global', avatar: 'imagem' });
      return { id: 'hook', token: 'teste' };
    }
    assert.equal(caminho, '/webhooks/hook/teste');
    entregas.push(opcoes.corpo);
  });
  const historico = require('../src/models/AlteracaoPainel');
  historico.create = async () => {};
  t.after(() => { delete historico.create; });
  assert.equal((await anuncios.destinos('global')).length, 2);
  assert.equal((await anuncios.destinos('pontes')).length, 3);
  const dados = { destino: 'ambos', formato: 'embed', descricao: 'Olá', titulo: 'Aviso', rodape: 'Teste' };
  assert.throws(() => anuncios.validar({ ...dados, descricao: ' ' }), { status: 400 });
  assert.throws(() => anuncios.validar({ ...dados, destino: 'outro' }), { status: 400 });
  assert.deepEqual(anuncios.conteudo({ ...dados, formato: 'texto' }, 'fluxer'), { content: 'Olá' });
  const usuario = { administrador: true };
  const { envio } = await anuncios.iniciar(usuario, dados);
  await assert.rejects(anuncios.iniciar(usuario, dados), { status: 429 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(envio.finalizado, true);
  assert.equal(envio.total, 4);
  assert.equal(envio.enviados, 4);
  assert.equal(envio.falhas, 0);
  assert.deepEqual(alternativos, ['sem-webhook']);
  assert.equal(entregas.filter(e => e.username === 'Anúncio do Global').length, 2);
  assert.ok(entregas.some(e => e.embeds[0].colour === '#0330ef'));
  assert.ok(entregas.some(e => e.avatarURL === SITE + '/assets/anuncio.png'));
  assert.ok(entregas.some(e => e.avatarUrl === SITE + '/assets/anuncio.png'));
  await anuncios.publicar(stoat, { formato: 'texto', descricao: 'Teste' });
  assert.equal(api.enviarArquivo.mock.callCount(), 1);
  assert.deepEqual(entregas.at(-1), { content: 'Teste' });
});

test('sem webhook, a mensagem vira um embed do Global no canal ou tópico de destino', async t => {
  const anuncios = require('../src/services/dashboard/anuncios');
  const redes = require('../src/plataformas');
  const fluxer = require('../src/plataformas/fluxer');
  const discord = require('../src/plataformas/discord/adaptador');
  const { client } = require('../src/lib/client');
  const { discordClient } = require('../src/lib/discordClient');
  t.mock.method(redes, 'obterPlataforma', nome => ({ fluxer, discord })[nome]);
  t.mock.method(require('../src/services/entrega/transporte'), 'enviarPorWebhook', async () => null);
  t.mock.method(require('../src/plataformas/discord/webhooks'), 'obterWebhook', async () => null);
  const envioFluxer = t.mock.method(client.channels, 'send', async () => ({}));
  const envioDiscord = t.mock.method(discordClient.rest, 'post', async () => ({}));
  const descricao = '**Novidades**\nhttps://globalbot.site/blog';
  const anuncio = anuncios.validar({ destino: 'ambos', formato: 'texto', descricao });
  await anuncios.publicar({ plataforma: 'fluxer', canalId: 'chat' }, anuncio);
  await anuncios.publicar({ plataforma: 'discord', canalId: 'topico', canalPaiId: 'pai' }, anuncio);
  const embed = {
    description: descricao, color: 0x0330ef,
    author: { name: 'Anúncios do Global', icon_url: SITE + '/assets/anuncio.png' }
  };
  assert.deepEqual(envioFluxer.mock.calls.map(c => c.arguments), [['chat', { embeds: [embed] }]]);
  assert.deepEqual(envioDiscord.mock.calls.map(c => c.arguments), [
    ['/channels/topico/messages', { body: { embeds: [embed], allowed_mentions: { parse: [] } } }]
  ]);
});

test('Stoat usa o ícone e o título do anúncio quando o canal recusa criar o webhook', async t => {
  const anuncios = require('../src/services/dashboard/anuncios');
  const redes = require('../src/plataformas');
  const api = require('../src/plataformas/stoat/api');
  t.mock.method(redes, 'obterPlataforma', () => require('../src/plataformas/stoat/adaptador'));
  t.mock.method(globalThis, 'fetch', async () => new Response('png', { headers: { 'Content-Type': 'image/png' } }));
  t.mock.method(api, 'enviarArquivo', async () => 'icone');
  const criar = t.mock.method(api, 'requisitar', async () => { throw new api.ErroStoat(403, {}); });
  const envio = t.mock.method(api, 'enviarMensagem', async () => ({}));
  await anuncios.publicar({ plataforma: 'stoat', canalId: 'sem-hook' }, { formato: 'texto', descricao: 'Oi @everyone' });
  assert.equal(criar.mock.calls[0].arguments[1], '/channels/sem-hook/webhooks');
  assert.deepEqual(envio.mock.calls.map(c => c.arguments), [['sem-hook', { embeds: [{
    title: 'Anúncios do Global', icon_url: SITE + '/assets/anuncio.png', description: 'Oi @\u200beveryone', colour: '#0330ef'
  }] }]]);
});

test('webhook recusado preserva o embed e falha de rede não duplica o anúncio', async t => {
  const anuncios = require('../src/services/dashboard/anuncios');
  const redes = require('../src/plataformas');
  const destino = { plataforma: 'discord', canalId: 'chat' };
  const anuncio = anuncios.validar({
    destino: 'global', formato: 'embed', titulo: 'Título', descricao: 'Texto', rodape: 'Rodapé', cor: '#112233'
  });
  const enviados = [];
  const rede = { enfileirar: (_, fn) => fn(), enviarEmbed: async (_, embed) => enviados.push(embed) };
  t.mock.method(redes, 'obterPlataforma', () => rede);
  let erro = { status: 403 };
  t.mock.method(require('../src/plataformas/discord/webhooks'), 'obterWebhook', async () => ({
    send: async () => { throw erro; }
  }));
  await anuncios.publicar(destino, anuncio);
  assert.deepEqual(enviados[0], {
    title: 'Título', description: 'Texto', footer: { text: 'Rodapé' }, color: 0x112233,
    author: { name: 'Anúncios do Global', icon_url: SITE + '/assets/anuncio.png' }
  });
  for (erro of [{ status: 429 }, { status: 503 }, { name: 'TimeoutError' }]) {
    await assert.rejects(anuncios.publicar(destino, anuncio), e => e === erro);
  }
  assert.equal(enviados.length, 1);
  erro = { status: 403 };
  rede.enviarEmbed = async () => { throw new Error('Sem permissão para enviar'); };
  await assert.rejects(anuncios.publicar(destino, anuncio), /Sem permissão para enviar/);
});

test('login pelo Stoat exige origem do site, valida a sessão do suporte e impede reuso', async () => {
  const { tratarRotaSuporte } = require('../src/services/suporte/rotas');
  const { emitir } = require('../src/services/suporte/stoat');
  const usuario = { id: '01HXA00000000000000000000B', plataforma: 'stoat', nome: 'Nina', avatar: null };
  const codigo = emitir(usuario);
  async function entrar(origin) {
    const req = Readable.from([Buffer.from(JSON.stringify({ codigo }))]);
    req.method = 'POST';
    req.headers = { origin };
    const res = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end() {} };
    await tratarRotaSuporte(req, res, new URL('/auth/stoat', SITE));
    return res;
  }
  assert.equal((await entrar('https://outro.example')).status, 403);
  const r = await entrar(SITE);
  assert.equal(r.status, 200);
  const cookie = r.headers['Set-Cookie'].split(';')[0];
  assert.deepEqual(sessao.usuarioDaRequisicao({ headers: { cookie } }), { ...usuario, equipe: false });
  assert.equal((await entrar(SITE)).status, 400);
  const eu = await solicitar('eu', 'GET', null, SITE, cookie);
  assert.equal(eu.data.usuario.plataforma, 'stoat');
  assert.equal(eu.data.usuario.administrador, false);
});

test('vincular Stoat exige confirmar a identidade atual e mantém as três redes separadas', async t => {
  const { emitir } = require('../src/services/suporte/stoat');
  const stoat = { id: '01HXA00000000000000000000B', plataforma: 'stoat', nome: 'Nina' };
  const inicio = await solicitar('perfil/iniciar', 'POST', { plataforma: 'stoat', codigo: emitir(stoat) });
  assert.equal(inicio.status, 200);
  const req = { headers: { cookie: cookie + '; ' + inicio.headers['Set-Cookie'].split(';')[0] } };
  const sid = sessao.idSessao(req);
  assert.equal(login.pendente(sid), null);
  t.mock.method(global, 'fetch', async url => ({
    ok: true, json: async () => url.endsWith('/token') ? { access_token: 'teste' } : pessoa
  }));
  const url = new URL('/?code=teste&state=' + new URL(inicio.data.url).searchParams.get('state'), SITE);
  await login.concluirLogin(req, 'fluxer', url);
  assert.deepEqual(login.pendente(sid, true), stoat);
  const vinculo = { stoat, fluxer: pessoa, discord: { id: 'outro' }, ordem: [], destaque: 'partner' };
  H.dados.get('User').push({ userId: 'outro', badges: ['partner'] });
  const perfil = await contas.perfil('stoat', stoat.id, { badges: ['active'] }, vinculo);
  assert.equal(perfil.selectedBadge, 'partner');
  assert.ok(perfil.badges.includes('active'));
  assert.equal(perfil.equipe, undefined);
});

test('a cor exige uma das duas contas administrativas do Fluxer, inclusive via PATCH direto', async t => {
  const { DONO_ID, MUBI_ID } = require('../src/config');
  const id = '153456789012345678';
  const caminho = 'servidores/discord/' + id;
  t.mock.method(plataformas, 'guildDe', async () => ({ id, name: 'Teste' }));
  t.mock.method(plataformas, 'permissoesDoUsuario', async () => ({ pode: true, dono: true }));
  t.mock.method(plataformas, 'listarCanais', async () => []);
  const registros = require('../src/models/AlteracaoPainel');
  t.after(() => { delete registros.insertMany; });
  registros.insertMany = async () => {};
  const alterar = (usuario, cor) => solicitar(caminho, 'PATCH', { cor }, SITE, sessao.criarSessao(usuario).split(';')[0]);
  for (const usuario of [pessoa, { ...pessoa, equipe: true }, { ...pessoa, plataforma: 'discord', id: DONO_ID }]) {
    assert.equal((await alterar(usuario, '#0330ef')).status, 403);
  }
  for (const userId of [DONO_ID, MUBI_ID]) {
    const usuario = { ...pessoa, id: userId };
    assert.equal((await alterar(usuario, '#fff')).status, 400);
    const resposta = await alterar(usuario, '#0330ef');
    assert.equal(resposta.status, 200);
    assert.equal(resposta.data.config.cor, '#0330ef');
    assert.equal((await alterar(usuario, null)).data.config.cor, null);
  }
});

test('personalização só se aplica ao webhook, mesmo com modelo antigo', () => {
  const { layoutPorModo } = require('../src/services/dashboard/layout');
  const webhook = { autor: '[$badge] $nickname', corpo: '$message · $servername' };
  const legado = { embed: { ...webhook, avatar: false }, webhook };
  assert.equal(layoutPorModo(legado, 'embed'), null);
  assert.equal(layoutPorModo(webhook, 'embed'), null);
  assert.deepEqual(layoutPorModo(legado, 'webhook'), webhook);
  assert.deepEqual(validarLayout({ webhook }), webhook);
  assert.throws(() => validarLayout(legado), { status: 400 });
});

test('emojis das badges aceitam apenas o formato da rede', () => {
  const { validarEmojis } = require('../src/services/catalogoBadges');
  const emojis = { discord: '<:badge:1585321879877714043>', fluxer: '<:dev:1563670318453628929>', stoat: ':01M82FW4Q60SC3DXA3V3MBXVNH:' };
  assert.deepEqual(validarEmojis(emojis), emojis);
  for (const discord of ['@everyone', emojis.stoat, 'https://exemplo.com', emojis.discord + ' oi']) {
    assert.throws(() => validarEmojis({ discord }), { status: 400 });
  }
});

test('cores pessoais exigem administrador e ficam separadas por plataforma', async t => {
  const { DONO_ID, MUBI_ID } = require('../src/config');
  const { registrarPlataforma } = require('../src/plataformas');
  const User = require('../src/models/User');
  const id = '153456789012345679';
  const rota = 'equipe/cores/discord/' + id;
  const historico = require('../src/models/AlteracaoPainel');
  historico.create = async () => {};
  t.after(() => { delete historico.create; });
  registrarPlataforma({ nome: 'discord', buscarUsuario: async () => ({ id, username: 'Lia', displayAvatarURL: () => 'https://cdn.exemplo/lia.png' }) });
  const conta = { userId: id, badges: ['verified'], cores: { fluxer: 123 } };
  H.dados.get('User').push(conta);
  t.mock.method(User, 'updateOne', async (filtro, mudanca) => {
    assert.equal(filtro.userId, id);
    if (mudanca.$unset) delete conta.cores.discord;
    else conta.cores.discord = mudanca.$set['cores.discord'];
  });
  const alterar = (userId, cor) => solicitar(rota, 'PATCH', { cor }, SITE, sessao.criarSessao({ ...pessoa, id: userId, equipe: true }).split(';')[0]);
  assert.equal((await alterar(pessoa.id, '#000000')).status, 403);
  assert.equal((await alterar(DONO_ID, 'red')).status, 400);
  assert.equal((await alterar(DONO_ID, '#000000')).data.config.cor, '#000000');
  const restaurada = (await alterar(MUBI_ID, null)).data;
  assert.equal(restaurada.usuario.avatar, 'https://cdn.exemplo/lia.png');
  assert.equal(restaurada.config.cor, null);
  assert.equal(restaurada.config.corPadrao, '#3b9bf5');
  assert.deepEqual(conta.cores, { fluxer: 123 });
});

test('administrador registra o logo por origem e destino', async () => {
  const { DONO_ID } = require('../src/config');
  const sessaoAdmin = sessao.criarSessao({ ...pessoa, id: DONO_ID }).split(';')[0];
  const rota = 'equipe/logos/stoat';
  const discord = '<:stoat:1585321879877714043>';
  assert.equal((await solicitar(rota, 'PATCH', { discord })).status, 403);
  const res = await solicitar(rota, 'PATCH', { discord }, SITE, sessaoAdmin);
  assert.equal(res.status, 200);
  assert.equal(res.data.logos.stoat.discord, discord);
  assert.equal(res.data.logos.fluxer.discord, '<:fluxer:1585336528765456516>');
});

test('fotos de contas vinculadas e de perfis sem avatar explícito', async t => {
  const { contaComAvatar, avatarDoUsuario } = require('../src/services/dashboard/avatar');
  const redes = require('../src/plataformas');
  t.mock.method(redes, 'obterPlataforma', () => ({ buscarUsuario: async () => ({ displayAvatarURL: () => 'https://cdn.exemplo/avatar' }) }));
  for (const plataforma of ['discord', 'fluxer', 'stoat']) {
    assert.equal((await contaComAvatar({ ...pessoa, plataforma })).avatar, 'https://cdn.exemplo/avatar');
  }
  assert.equal(avatarDoUsuario('fluxer', { ...pessoa, avatar: 'ab12' }), 'https://fluxerusercontent.com/avatars/' + pessoa.id + '/ab12.png?size=128');
  assert.equal(avatarDoUsuario('discord', { avatar: 'javascript:teste' }), null);
});

test('somente a equipe consulta pessoas bloqueadas e mantém o perfil se a rede cair', async t => {
  const { perfilBloqueado } = require('../src/services/dashboard/equipe');
  const redes = require('../src/plataformas');
  const id = '1000000000000000123';
  const equipe = { equipe: true };
  await assert.rejects(perfilBloqueado({}, id), /restrita/);
  await assert.rejects(perfilBloqueado(equipe, id), /não encontrado/);
  const bloqueio = { tipo: 'usuario', id };
  H.dados.get('Bloqueio').push(bloqueio);
  t.mock.method(redes, 'obterPlataforma', rede => ({
    buscarUsuario: async () => rede === 'discord' ? { id, globalName: 'Lia', username: 'lia', avatar: 'https://cdn.exemplo/lia.png' } : null
  }));
  assert.deepEqual(await perfilBloqueado(equipe, id), { id, plataforma: 'discord', nome: 'Lia', username: 'lia', avatar: 'https://cdn.exemplo/lia.png' });
  Object.assign(bloqueio, { plataforma: 'fluxer', perfil: { nome: 'Lia', username: 'lia' } });
  assert.equal((await perfilBloqueado(equipe, id)).nome, 'Lia');
});

test('moderação exige acesso local e rejeita escopos de outras pontes', async t => {
  const id='123456789123456789';
  t.mock.method(plataformas,'guildDe',async()=>({id,ownerId:pessoa.id}));
  let acesso=false;
  t.mock.method(plataformas,'permissoesDoUsuario',async()=>({pode:acesso,dono:acesso}));
  const base='servidores/fluxer/'+id+'/moderacao/';
  assert.equal((await solicitar(base+'global')).status,403);
  acesso=true;
  const r=await solicitar(base+'global');
  assert.equal(r.status,200);
  assert.equal(r.data.grupos.links.nivel,1);
  assert.equal((await solicitar(base+'global','PATCH',{...r.data,versao:100})).status,409);
  assert.equal((await solicitar(base+'ponte/ZZZZ-ZZZZ')).status,404);
  assert.equal((await solicitar(base+'gestao/ZZZZ-ZZZZ/chat')).status,404);
});
test('usuário comum não pode consultar ou alterar calls pela API',async()=>{
  const conta={...pessoa,id:'123456789876543210'};
  const sessaoTeste=sessao.criarSessao(conta).split(';')[0];
  assert.equal((await solicitar('calls','GET',null,SITE,sessaoTeste)).status,403);
  assert.equal((await solicitar('calls/GLOBAL/logs','GET',null,SITE,sessaoTeste)).status,403);
  assert.equal((await solicitar('calls/GLOBAL','POST',{acao:'remover'},SITE,sessaoTeste)).status,403);
});

test('ícones estáticos e animados do Discord e URLs nativas de Fluxer e Stoat', () => {
  const { obterIconeServidor } = require('../src/services/chat/mensagem');
  const discord = icon => ({ icon, iconURL: ({ extension, size }) => icon + '.' + extension + '?size=' + size });
  assert.equal(obterIconeServidor(discord('abc')), 'abc.webp?size=128');
  assert.equal(obterIconeServidor(discord('a_abc')), 'a_abc.gif?size=128');
  assert.equal(obterIconeServidor({ iconURL: () => 'https://cdn.example/icons/123/abc.png' }), 'https://cdn.example/icons/123/abc.png');
  assert.equal(obterIconeServidor({ iconURL: () => 'https://cdn.example/icons/abc' }), 'https://cdn.example/icons/abc');
  assert.equal(obterIconeServidor({ icon: { _id: 'abc' } }), null);
});

test('dashboard recupera username de sessões antigas e mantém o discriminador da conta', async t => {
  const redes = require('../src/plataformas');
  t.mock.method(redes, 'obterPlataforma', () => ({
    buscarUsuario: async () => ({ username: 'antigo', discriminator: '0042' })
  }));
  for (const plataforma of ['fluxer', 'stoat', 'discord']) {
    const identificacao = { ...pessoa, plataforma, avatar: 'https://cdn.example/avatar.png' };
    for (const dados of [identificacao, { ...identificacao, username: 'novo', discriminator: '0123' }]) {
      const token = sessao.criarSessao(dados).split(';')[0];
      const r = await solicitar('eu', 'GET', null, SITE, token);
      assert.equal(r.status, 200);
      assert.equal(r.data.usuario.username, dados.username || 'antigo');
      assert.equal(r.data.usuario.discriminator, dados.discriminator || '0042');
    }
  }
});

test('convites exigem autorização por sessão e excluem servidores com bot e sem gestão', async t => {
  const conta = { id: '153465789012345678', nome: 'Ana', plataforma: 'discord' };
  const sessaoTeste = sessao.criarSessao(conta).split(';')[0];
  const consultar = () => solicitar('convites', 'GET', null, SITE, sessaoTeste);
  assert.equal((await consultar()).data.redes.discord, null);
  assert.equal((await solicitar('convites/fluxer', 'POST', {}, SITE, sessaoTeste)).status, 403);
  const inicio = await solicitar('convites/discord', 'POST', {}, SITE, sessaoTeste);
  const url = new URL(inicio.data.url);
  assert.equal(url.searchParams.get('scope'), 'identify guilds');
  const req = { headers: { cookie: sessaoTeste + '; ' + inicio.headers['Set-Cookie'].split(';')[0] } };
  t.mock.method(plataformas, 'todasAsGuilds', async () => [{ id: '1' }]);
  t.mock.method(global, 'fetch', async link => ({
    ok: true, json: async () => link.endsWith('/token') ? { access_token: 'teste' } :
      link.includes('/guilds?') ? [
        { id: '1', name: 'Instalado', owner: true },
        { id: '2', name: 'Membro', permissions: '16' },
        { id: '3', name: 'Gestor', permissions: '32' },
        { id: '4', name: 'Admin', permissions: '8' }
      ] : conta
  }));
  url.searchParams.set('code', 'teste');
  assert.match((await login.concluirLogin(req, 'discord', url)).destino, /#\/convites$/);
  assert.deepEqual((await consultar()).data.redes.discord.map(g => g.id), ['3', '4']);
  const outra = sessao.criarSessao(conta).split(';')[0];
  assert.equal((await solicitar('convites', 'GET', null, SITE, outra)).data.redes.discord, null);
});

test('consulta do Fluxer pagina com permissões, filtra por conta e expira ao sair', async t => {
  const conta = { id: '423456789012345679', plataforma: 'fluxer', nome: 'Ana' };
  const token = sessao.criarSessao(conta).split(';')[0];
  const inicio = await solicitar('convites/fluxer', 'POST', {}, SITE, token);
  const req = { headers: { cookie: token + '; ' + inicio.headers['Set-Cookie'].split(';')[0] } };
  const url = new URL(inicio.data.url);
  url.searchParams.set('code', 'teste');
  const paginas = [];
  t.mock.method(plataformas, 'todasAsGuilds', async () => []);
  t.mock.method(global, 'fetch', async link => ({
    ok: true, json: async () => {
      if (link.endsWith('/token')) return { access_token: 'teste' };
      if (!link.includes('/guilds?')) return conta;
      const params = new URL(link).searchParams;
      paginas.push([params.get('limit'), params.get('after')]);
      if (params.has('after')) return [{ id: '101', name: 'Meu servidor', owner_id: conta.id }];
      return Array.from({ length: 100 }, (_, i) => ({ id: String(i + 1), name: 'Outro', permissions: '0' }));
    }
  }));
  await login.concluirLogin(req, 'fluxer', url);
  assert.deepEqual(paginas, [['100', null], ['100', '100']]);
  const r = await solicitar('convites', 'GET', null, SITE, token);
  assert.deepEqual(r.data.redes.fluxer.map(g => g.id), ['101']);
  await solicitar('sair', 'POST', {}, SITE, token);
  assert.equal(login.consultarConvites(sessao.idSessao(req), 'fluxer', conta.id), null);
});

test('permissões do bot exigem sessão e acesso ao servidor', async t => {
  const rota = 'servidores/discord/153456789012345678/permissoes';
  assert.equal((await solicitar(rota, 'GET', null, SITE, '')).status, 401);
  t.mock.method(plataformas, 'guildDe', async () => ({ id: '153456789012345678' }));
  t.mock.method(plataformas, 'permissoesDoUsuario', async () => ({ pode: false }));
  assert.equal((await solicitar(rota)).status, 403);
});

test('permissões do Stoat conferem cargos, exceções da ponte e falha na nova consulta', async t => {
  const dados = require('../src/plataformas/stoat/dados');
  const api = require('../src/plataformas/stoat/api');
  const id = '01H00000000000000000000000';
  t.mock.method(servidores, 'abrirServidor', async () => ({ guild: { id } }));
  t.mock.method(dados, 'meuId', () => 'bot');
  t.mock.method(api, 'obterServidorApi', async () => ({
    _id: id, default_permissions: 2 ** 20, roles: { cargo: { rank: 1, permissions: { a: 2 ** 36 + 2 ** 22 } } }
  }));
  t.mock.method(api, 'obterMembroApi', async () => ({ roles: ['cargo'] }));
  t.mock.method(require('../src/services/pontes'), 'pontesDoServidor', async () => [
    { participantes: [{ guildId: id, canalId: 'canal' }, { guildId: 'outro', canalId: 'externo' }] }
  ]);
  let negar = 2 ** 22;
  t.mock.method(api, 'obterCanalApi', async () => {
    if (negar === null) throw new Error('Indisponível');
    return { server: id, role_permissions: { cargo: { d: negar } } };
  });
  const consultar = async () => (await solicitar('servidores/stoat/' + id + '/permissoes')).data.locais;
  const locais = await consultar();
  const estado = (local, chave) => local.itens.find(item => item.id === chave)?.estado;
  assert.equal(locais.length, 2);
  assert.equal(estado(locais[0], 'Listen'), true);
  assert.equal(estado(locais[0], 'SendMessages'), true);
  assert.equal(estado(locais[0], 'Masquerade'), false);
  assert.equal(estado(locais[1], 'SendMessages'), false);
  negar = 0;
  assert.equal(estado((await consultar())[1], 'SendMessages'), true);
  negar = null;
  assert.equal(estado((await consultar())[1], 'SendMessages'), null);
});

test('Discord e Fluxer consultam o próprio bot e respeitam as permissões do canal', async t => {
  const { verificar } = require('../src/services/dashboard/permissoes');
  const id = '153456789012345678';
  const canal = { guildId: id, permissionsFor: () => new Set() };
  const cache = new Map([['texto', canal]]);
  t.mock.method(require('../src/services/pontes'), 'pontesDoServidor', async () => [
    { participantes: [{ guildId: id, canalId: 'texto' }] }
  ]);
  for (const rede of ['discord', 'fluxer']) {
    const flags = rede === 'discord' ? require('discord.js').PermissionFlagsBits : require('@fluxerjs/core').PermissionFlags;
    const anteriores = { ...flags };
    Object.assign(flags, { Administrator: 8n, SendMessages: 2048n, Connect: 1048576n });
    try {
      const membro = { permissions: new Set([8n]), permissionsIn: () => new Set() };
      const guild = {
        id, client: { user: { id: 'bot' } }, members: { fetchMe: async () => membro },
        fetchMember: async user => user === 'bot' ? membro : null,
        channels: rede === 'discord' ? { cache } : cache
      };
      const { locais } = await verificar(rede, guild);
      const envio = local => local.itens.find(item => item.id === 'SendMessages').estado;
      assert.equal(envio(locais[0]), true);
      assert.equal(envio(locais[1]), false);
      assert.equal(locais[0].itens.some(item => item.id === 'ManageThreads'), rede === 'discord');
      assert.equal(locais[1].itens.some(item => item.id === 'Connect'), false);
    } finally {
      for (const key of Object.keys(flags)) if (!(key in anteriores)) delete flags[key];
      Object.assign(flags, anteriores);
    }
  }
});
