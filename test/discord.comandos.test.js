const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness/falsos');

H.instalarApi(H.criarApi());
H.instalarApiDiscord(H.criarApiDiscord());

const Guild = require('../src/models/Guild');
const { criarInteracaoCompat, criarMensagemCompat } = require('../src/plataformas/discord/compat');
const { definicoes } = require('../src/plataformas/discord/slash');
const { carregarComandos, tratarComando } = require('../src/handlers/commandHandler');

function interacaoFalsa({ permissoes = true, usuario = 'u-adm' } = {}) {
  const respostas = [];
  return {
    respostas,
    id: 'i1',
    channelId: 'c3',
    guildId: 'g3',
    guild: { id: 'g3', name: 'Discord g3' },
    user: { id: usuario, username: 'adm', discriminator: '0', bot: false, displayAvatarURL: () => null },
    member: null,
    memberPermissions: { has: () => permissoes },
    channel: { id: 'c3', nsfw: false, send: async () => ({ id: 'x' }) },
    deferred: true,
    replied: false,
    editReply: async (o) => { respostas.push(o); return { id: 'painel-1' }; },
    followUp: async (o) => { respostas.push(o); return { id: 'extra' }; },
    reply: async (o) => { respostas.push(o); return { id: 'painel-1' }; }
  };
}

test('/conectar no Discord grava a plataforma e envia a imagem com o link da dashboard', async () => {
  H.popularDestinos(0);
  carregarComandos();
  const interacao = interacaoFalsa();
  const compat = criarInteracaoCompat(interacao, '');

  assert.equal(await tratarComando(compat, 'g.conectar', ['conexao', 'geral']), true);

  const row = H.dados.get('Guild').find((g) => g.guildId === 'g3');
  assert.equal(row.plataforma, 'discord');
  assert.equal(row.canalId, 'c3');
  const { content, files } = interacao.respostas[0];
  assert.ok(!content);
  assert.equal(interacao.respostas[1].content, '-# **Dica:** Acesse a [dashboard](<https://globalbot.site/dashboard>) para ter opções de configurações mais amplas.');
  assert.equal(files[0].name, 'conectado.png');
  assert.ok(Buffer.isBuffer(files[0].attachment));
});

test('sem Gerenciar Canais o comando é negado', async () => {
  H.popularDestinos(0);
  carregarComandos();
  const interacao = interacaoFalsa({ permissoes: false });
  await tratarComando(criarInteracaoCompat(interacao, ''), 'g.conectar', ['conexao', 'geral']);

  assert.equal(H.dados.get('Guild').length, 0);
  assert.match(interacao.respostas[0].content, /^<:closecirclefill:\d+> Sem permissão\.\n-# .*Gerenciar canais/);
});

test('comandos de staff e dono não passam pelo Discord', async () => {
  carregarComandos();
  const interacao = interacaoFalsa();
  assert.equal(await tratarComando(criarInteracaoCompat(interacao, ''), 'g.ban 1', ['conexao', 'geral']), false);
});

test('/config no Discord abre o painel com botões e reflete o modo de envio', async () => {
  H.popularDestinos(0);
  carregarComandos();
  await Guild.findOneAndUpdate({ guildId: 'g3' }, { canalId: 'c3', plataforma: 'discord', modoEnvio: 'webhook' }, { upsert: true });

  const interacao = interacaoFalsa();
  await tratarComando(criarInteracaoCompat(interacao, ''), 'g.config', ['conexao', 'geral']);
  const resposta = interacao.respostas[0];
  assert.equal(resposta.files[0].name, 'configuracoes.png');
  assert.ok(Buffer.isBuffer(resposta.files[0].attachment));
  const ids = JSON.stringify(resposta.components).match(/painel\|config\|\w+\|u-adm/g);
  assert.equal(ids.length, 4);
});

test('slash registra só comandos permitidos e a mensagem compat mantém permissão e conteúdo limpo', async () => {
  carregarComandos();
  for (const nome of ['config', 'automod']) assert.deepEqual(definicoes().find(d => d.name === nome).options, []);
  const nomes = definicoes().map((d) => d.name).sort();
  assert.deepEqual(nomes, ['ajuda', 'atualizar', 'automod', 'botinfo', 'call', 'conectar', 'config', 'desconectar', 'painel', 'pausar', 'perfil', 'ping', 'ponte', 'retomar']);

  const bruta = {
    id: 'm1', content: 'oi <@1>', cleanContent: 'oi @fulano', channelId: 'c3', guildId: 'g3',
    guild: { id: 'g3', name: 'G' }, webhookId: null, type: 0, attachments: new Map(), stickers: new Map(),
    reference: { messageId: 'm0' }, mentions: { users: new Map() },
    member: { displayName: 'Fulano', permissions: { has: () => true }, displayAvatarURL: () => 'av' },
    author: { id: 'u1', username: 'fulano', discriminator: '0', bot: false, globalName: 'F', displayAvatarURL: () => 'av' },
    channel: { nsfw: false, send: async () => ({}) }
  };
  const compat = criarMensagemCompat(bruta);
  assert.equal(compat.content, 'oi @fulano');
  assert.equal(compat.messageReference.messageId, 'm0');
  assert.equal(compat.author.displayName, 'Fulano');
  assert.equal(`${compat.author}`, '<@u1>');
  assert.equal(await compat.podeGerenciarCanais(), true);
});

test('botões do Discord atualizam a imagem do painel e respeitam o autor', async () => {
  const { tratarComponente } = require('../src/plataformas/discord/botoes');
  carregarComandos();
  for (const [tipo, arquivo, campo] of [['config', 'configuracoes.png', 'ocultarInfoRecebida'], ['automod', 'filtros.png', 'filtrarLinks']]) {
    await Guild.findOneAndUpdate({ guildId: 'g3' }, { canalId: 'c3', plataforma: 'discord', modoEnvio: 'webhook', [campo]: false }, { upsert: true });
    const i = interacaoFalsa();
    await tratarComando(criarInteracaoCompat(i, ''), 'g.' + tipo, ['conexao', 'geral']);
    const inicial = i.respostas[0];
    const botoes = inicial.components[0].components;
    if (tipo === 'config') {
      assert.equal(botoes[1].emoji.id, '1583659896048455730');
      assert.equal(botoes[3].emoji.id, '1583660020749574214');
    } else {
      assert.equal(botoes[1].emoji.id, '1583659982707236945');
    }
    i.customId = botoes.at(-1).custom_id;
    i.message = { flags: { has: () => false } };
    i.deferUpdate = async () => {};
    const outro = interacaoFalsa({ usuario: 'outro' });
    await tratarComponente({ ...outro, customId: i.customId });
    assert.equal((await Guild.findOne({ guildId: 'g3' }).lean())[campo], false);
    assert.equal(await tratarComponente(i), true);
    assert.equal((await Guild.findOne({ guildId: 'g3' }).lean())[campo], true);
    const editada = i.respostas[1];
    assert.deepEqual(editada.attachments, []);
    assert.equal(editada.files[0].name, arquivo);
    assert.ok(!inicial.files[0].attachment.equals(editada.files[0].attachment));
  }
});

test('Discord mantém a dica e o emoji das respostas curtas sem criar um painel', () => {
  const { normalizarResposta } = require('../src/plataformas/discord/compat');
  const { EMOJI } = require('../src/util/respostas');
  const resposta = normalizarResposta(EMOJI.sucesso + ' Pronto!\n-# Use g.config');
  assert.equal(resposta.content, '<:checkboxcirclefill:1571357853590229042> Pronto!\n-# Use /config');
  assert.equal(resposta.components, undefined);
});

test('/ajuda envia a dica como segunda mensagem sem cartão', async () => {
  const interacao = interacaoFalsa();
  await require('../src/commands/geral/ajuda').execute(criarInteracaoCompat(interacao, ''));
  assert.equal(interacao.respostas.length, 2);
  assert.equal(interacao.respostas[0].files[0].name, 'ajuda.png');
  assert.equal(interacao.respostas[1].components, undefined);
  assert.match(interacao.respostas[1].content, /^-# \*\*Dica:\*\* .*globalbot\.site/);
});
