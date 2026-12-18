process.env.MODO_ENVIO = 'webhook';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness/falsos');

H.instalarApi(H.criarApi());
H.instalarApiDiscord(H.criarApiDiscord());

const { registrarPlataforma } = require('../src/plataformas');
registrarPlataforma(require('../src/plataformas/discord/adaptador'));

const pontes = require('../src/services/pontes');
const Ponte = require('../src/models/Ponte');
const Guild = require('../src/models/Guild');
const { retransmitirMensagemGlobal } = require('../src/services/chat/retransmissao');
const { apagarCopiasDoGrupo } = require('../src/services/chat/sincronizacao');
const { removerConexaoDeGuild } = require('../src/services/destinos');
const comando = require('../src/commands/conexao/ponte');
const { resumirPonte } = require('../src/services/painelPonteImagem');
const { normalizarResposta } = require('../src/plataformas/discord/compat');

async function limpar() {
  await Ponte.deleteMany({});
  await pontes.recarregarPontes();
}

function ctx(guildId, canalId, plataforma = 'fluxer') {
  const respostas = [];
  return {
    respostas,
    plataforma,
    guildId,
    guild: { id: guildId, name: `Servidor ${guildId}` },
    channel: { id: canalId, guildId, send: async () => ({}) },
    author: { id: 'u-dono', bot: false },
    podeGerenciarCanais: async () => true,
    reply: async (t) => { respostas.push(typeof t === 'string' ? t : t.content); return { id: 'r' }; }
  };
}

test('criar, entrar, listar e sair de uma ponte', async () => {
  await limpar();
  H.popularDestinos(0);

  const a = ctx('g1', 'c1');
  await comando.execute(a, ['criar', 'Amigos']);
  const codigo = a.respostas[0].match(/`([A-Z0-9]{4}-[A-Z0-9]{4})`/)[1];

  const b = ctx('g3', 'c3', 'discord');
  await comando.execute(b, ['entrar', codigo.toLowerCase()]);
  assert.match(b.respostas[0], /2 servidor/);

  const envios = [];
  b.reply = b.channel.send = async (dados) => envios.push(dados);
  await comando.execute(b, ['listar']);
  assert.equal(envios.length, 2);
  const png = envios[0].files[0].data;
  assert.equal(png.readUInt32BE(16), 2560);
  assert.equal(png.readUInt32BE(20), 1440);
  assert.deepEqual(envios[1].content.split('\n'), [
    `-# Código da ponte · \`${codigo}\``,
    '-# 1. ID do servidor · `g1`',
    '-# 2. ID do servidor · `g3`'
  ]);

  await comando.execute(b, ['sair']);
  assert.equal((await pontes.pontePorCodigo(codigo)).participantes.length, 1);
  assert.equal(await pontes.pontePorCanal('c3'), null);
});

test('regras: canal ocupado, código inválido, servidor repetido e permissão', async () => {
  await limpar();
  H.popularDestinos(2);
  await Guild.updateOne({ guildId: 'g2' }, { $set: { canalId: 'c2' } });

  const a = ctx('g1', 'c2');
  await comando.execute(a, ['criar']);
  assert.match(a.respostas[0], /já tem uma conexão ativa/);

  const b = ctx('g1', 'cx');
  await comando.execute(b, ['entrar', 'AAAA-BBBB']);
  assert.match(b.respostas[0], /Código inválido/);

  await comando.execute(b, ['criar']);
  const codigo = b.respostas[1].match(/`([A-Z0-9]{4}-[A-Z0-9]{4})`/)[1];
  const outroCanal = ctx('g1', 'cy');
  await comando.execute(outroCanal, ['entrar', codigo]);
  assert.match(outroCanal.respostas[0], /já participa/);

  const semPermissao = ctx('g1', 'cz');
  semPermissao.podeGerenciarCanais = async () => false;
  await comando.execute(semPermissao, ['criar']);
  assert.match(semPermissao.respostas[0], /Gerenciar canais/);
});

test('mensagem na ponte vai só aos canais da ponte, entre plataformas, sem passar pelo global', async () => {
  await limpar();
  const fluxer = H.criarApi();
  const discord = H.criarApiDiscord();
  H.instalarApi(fluxer);
  H.instalarApiDiscord(discord);
  H.popularDestinos(4);

  const { ponte } = await pontes.criarPonte({ donoId: 'u', guildId: 'p1', plataforma: 'fluxer', canalId: 'pc1' });
  await pontes.entrarNaPonte(ponte.codigo, { guildId: 'p2', plataforma: 'discord', canalId: 'pc2' });
  await pontes.entrarNaPonte(ponte.codigo, { guildId: 'p3', plataforma: 'fluxer', canalId: 'pc3' });

  const original = H.mensagemDe({ guildIdx: 1, conteudo: 'segredo da ponte' });
  original.guildId = 'p1';
  original.channel = { ...original.channel, id: 'pc1' };
  await retransmitirMensagemGlobal(original, await pontes.pontePorCanal('pc1'));

  const noDiscord = discord.copiasVivas();
  assert.equal(noDiscord.length, 1);
  assert.equal(noDiscord[0].canalId, 'pc2');
  assert.ok(noDiscord[0].opcoes.content.startsWith('segredo da ponte\n-# Servidor'));

  const salva = await pontes.pontePorCodigo(ponte.codigo);
  const credenciais = salva.participantes.filter((p) => p.webhookId && p.webhookToken).map((p) => p.guildId).sort();
  assert.deepEqual(credenciais, ['p2', 'p3']);

  const noFluxer = fluxer.copiasVivas();
  assert.equal(noFluxer.length, 1);
  assert.equal(noFluxer[0].canalId, 'pc3');

  const linhas = H.dados.get('MensagemGlobal').filter((l) => l.grupoId === original.id);
  assert.equal(linhas.length, 3);
  assert.ok(linhas.every((l) => l.ponteId === ponte.codigo));

  await apagarCopiasDoGrupo(original.id);
  assert.equal(discord.copiasVivas().length, 0);
  assert.equal(fluxer.copiasVivas().length, 0);
});

test('dono pode remover e encerrar; sair do servidor limpa as pontes', async () => {
  await limpar();
  H.popularDestinos(0);

  const { ponte } = await pontes.criarPonte({ donoId: 'u', guildId: 'g1', plataforma: 'fluxer', canalId: 'c1' });
  await pontes.entrarNaPonte(ponte.codigo, { guildId: 'g2', plataforma: 'fluxer', canalId: 'c2' });
  await pontes.entrarNaPonte(ponte.codigo, { guildId: 'g3', plataforma: 'discord', canalId: 'c3' });

  const naoDono = ctx('g2', 'c2');
  await comando.execute(naoDono, ['remover', ponte.codigo, 'g3']);
  assert.match(naoDono.respostas[0], /dono/);

  const dono = ctx('g1', 'c1');
  await comando.execute(dono, ['remover', ponte.codigo, 'g3']);
  assert.equal((await pontes.pontePorCodigo(ponte.codigo)).participantes.length, 2);

  await removerConexaoDeGuild('g1');
  const restante = await pontes.pontePorCodigo(ponte.codigo);
  assert.equal(restante.participantes.length, 1);
  assert.equal(restante.donoGuildId, 'g2');

  const novoDono = ctx('g2', 'c2');
  await comando.execute(novoDono, ['encerrar', ponte.codigo]);
  assert.equal(await pontes.pontePorCodigo(ponte.codigo), null);
});

test('g.config funciona em ponte e a config do participante vale na entrega', async () => {
  await limpar();
  H.popularDestinos(0);
  const config = require('../src/commands/conexao/config');

  const a = ctx('g1', 'c1');
  await comando.execute(a, ['criar']);
  const codigo = a.respostas[0].match(/`([A-Z0-9]{4}-[A-Z0-9]{4})`/)[1];
  const b = ctx('g3', 'c3', 'discord');
  await comando.execute(b, ['entrar', codigo]);

  const c = ctx('g1', 'c1');
  c.channel.send = async () => ({ id: 'painel-1', react: async () => {}, delete: async () => {} });
  await config.execute(c, ['modo', 'embed']);
  await config.execute(c, ['perfil', 'ocultar']);
  await config.execute(c, ['recebidas', 'ocultar']);
  await config.execute(c, ['servidor', 'ocultar']);
  assert.equal(c.respostas.length, 4);
  assert.doesNotMatch(c.respostas.join('\n'), /precisa|conectar|erro/);

  const participante = (await pontes.pontePorCodigo(codigo)).participantes.find((p) => p.guildId === 'g1');
  assert.equal(participante.modoEnvio, 'embed');
  assert.equal(participante.ocultarPerfil, true);
  assert.equal(participante.ocultarInfoRecebida, true);
  assert.equal(participante.ocultarServidor, true);

  const destinos = pontes.destinosDaPonte(await pontes.pontePorCodigo(codigo), 'g3');
  assert.equal(destinos.length, 1);
  assert.equal(destinos[0].modoEnvio, 'embed');
  assert.equal(destinos[0].ocultarInfoRecebida, true);
});

test('atualizar numa ponte lê o modo da própria ponte e não usa webhook no Stoat', async () => {
  await limpar();
  H.popularDestinos(0);
  const atualizar = require('../src/commands/conexao/atualizar');

  const a = ctx('g1', 'c1');
  await comando.execute(a, ['criar']);
  const codigo = a.respostas[0].match(/`([A-Z0-9]{4}-[A-Z0-9]{4})`/)[1];

  await pontes.definirConfigDoParticipante(codigo, 'g1', { modoEnvio: 'embed' });
  const embed = ctx('g1', 'c1');
  await atualizar.execute(embed);
  assert.match(embed.respostas[0], /embed/);

  await pontes.definirConfigDoParticipante(codigo, 'g1', { modoEnvio: 'webhook' });
  const webhook = ctx('g1', 'c1');
  await atualizar.execute(webhook);
  assert.doesNotMatch(webhook.respostas[0], /por \*\*embed\*\*/);

  const stoat = ctx('g9', 'c9', 'stoat');
  await comando.execute(stoat, ['entrar', codigo]);
  await atualizar.execute(stoat);
  assert.match(stoat.respostas[stoat.respostas.length - 1], /Stoat o Global não usa webhook/);
});

test('participante com canal inexistente é removido da ponte depois de várias falhas', async () => {
  await limpar();
  H.popularDestinos(0);
  const { tratarFalhaDestinoPonte } = require('../src/services/destinos');
  const { MAX_FALHAS_CONSECUTIVAS } = require('../src/config');

  const a = ctx('g1', 'c1');
  await comando.execute(a, ['criar']);
  const codigo = a.respostas[0].match(/`([A-Z0-9]{4}-[A-Z0-9]{4})`/)[1];
  const b = ctx('g3', 'c3', 'discord');
  await comando.execute(b, ['entrar', codigo]);

  const erro = Object.assign(new Error('Unknown Channel'), { code: 10003 });
  for (let i = 0; i < MAX_FALHAS_CONSECUTIVAS; i++) await tratarFalhaDestinoPonte(codigo, 'g3', erro);
  const ponte = await pontes.pontePorCodigo(codigo);
  assert.deepEqual(ponte.participantes.map((p) => p.guildId), ['g1']);
});

test('painel de pontes respeita permissões e envia a imagem nas três plataformas', async () => {
  await limpar();
  const negado = ctx('g1', 'c1');
  negado.podeGerenciarCanais = async () => false;
  await comando.execute(negado);
  assert.match(negado.respostas[0], /Gerenciar canais/);

  for (const plataforma of ['fluxer', 'discord', 'stoat']) {
    const msg = ctx('g1', 'c1', plataforma);
    msg.reply = async (dados) => msg.respostas.push(dados);
    await comando.execute(msg);
    const resposta = msg.respostas[0];
    const png = resposta.files[0].data;
    assert.equal(png.subarray(0, 4).toString('hex'), '89504e47');
    assert.equal(png.readUInt32BE(16), 2560);
    assert.equal(png.readUInt32BE(20), 1440);
    if (plataforma === 'discord') {
      const payload = normalizarResposta(resposta);
      assert.equal(payload.files[0].attachment, png);
      assert.equal(payload.components[0].components.length, 4);
    }
  }
});

test('resumo usa o canal local, conta destinos e omite o código da ponte', () => {
  const local = { guildId: 'g1', canalId: 'c1', plataforma: 'fluxer' };
  const canal = { id: 'c1', name: 'chat' };
  const ponte = { nome: 'Amigos', codigo: 'AAAA-BBBB', participantes: [local] };
  const resumo = () => resumirPonte(ponte, 'g1', canal);
  assert.equal(resumo().status, 'Aguardando');
  assert.equal(resumo().servidorDestino, null);
  ponte.participantes.push({ guildId: 'g2', canalId: 'c2', plataforma: 'discord', pausado: true });
  assert.equal(resumo().status, 'Pausada');
  assert.equal(resumo().servidorDestino, 'Discord g2');
  ponte.participantes.push({ guildId: 'g3', canalId: 'c3', plataforma: 'stoat', nomeServidor: 'Café' });
  assert.deepEqual(resumo(), { nome: 'Amigos', origem: '#chat', servidorDestino: 'Café', destino: 'Stoat', extras: 1, status: 'Ativa' });
  local.pausado = true;
  assert.equal(resumo().status, 'Pausada');
});

test('sem permissão para anexar a imagem, ponte volta à ajuda em texto', async () => {
  await limpar();
  const msg = ctx('g1', 'c1');
  msg.reply = async (dados) => {
    if (dados.files) throw new Error('Sem anexos');
    msg.respostas.push(dados);
  };
  await comando.execute(msg);
  assert.match(msg.respostas[0], /ponte criar/);
});

test('ponte mostra o guia sem pontes e mantém a ajuda acessível após conectar', async () => {
  await limpar();
  H.popularDestinos(0);
  const msg = ctx('guia', 'canal-guia');
  msg.reply = async (dados) => msg.respostas.push(dados);
  await comando.execute(msg);
  const guia = msg.respostas[0].files[0];
  assert.equal(guia.name, 'ajuda-pontes.png');

  await comando.execute(msg, ['criar', 'Amigos']);
  await comando.execute(msg);
  const resumo = msg.respostas[2].files[0];
  assert.equal(resumo.name, 'pontes.png');
  assert.ok(!guia.data.equals(resumo.data));

  await comando.execute(msg, ['ajuda']);
  assert.ok(guia.data.equals(msg.respostas[3].files[0].data));
  await require('../src/commands/geral/ajuda').execute(msg);
  const campos = msg.respostas[4].embeds[0].toJSON().fields;
  assert.ok(campos.some((campo) => campo.value.includes('g.ponte ajuda')));
});

test('listar separa os códigos por ponte e mantém os IDs se faltar permissão de anexo', async () => {
  await limpar();
  H.popularDestinos(0);
  const msg = ctx('local', 'primeiro');
  const envios = [];
  msg.interacao = {};
  msg.reply = async (dados) => {
    if (dados.files && !envios.length) throw new Error('Sem anexos');
    envios.push(dados);
  };
  const codigos = [];
  for (const canalId of ['primeiro', 'segundo']) {
    const { ponte } = await pontes.criarPonte({ nome: canalId, donoId: 'u', guildId: 'local', plataforma: 'fluxer', canalId });
    codigos.push(ponte.codigo);
  }
  await comando.execute(msg, ['listar']);
  assert.equal(envios.length, 4);
  assert.match(envios[0].content, /primeiro/);
  assert.equal(envios[2].files[0].name, 'ponte-2.png');
  for (const [i, codigo] of codigos.entries()) {
    const texto = envios[2 * i + 1].content;
    assert.ok(texto.includes(codigo));
    assert.ok(texto.includes('`local`'));
    assert.ok(texto.split('\n').every((linha) => linha.startsWith('-# ')));
  }
});
