const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness/falsos');
const fluxer = H.criarApi();
const discord = H.criarApiDiscord();
H.instalarApi(fluxer);
H.instalarApiDiscord(discord);
const { prepararAnexos, separarGif } = require('../src/services/chat/anexos');
const { montarRodape, montarPayloadWebhook } = require('../src/services/chat/mensagem');
const { descricaoEmbed, tipoArquivo } = require('../src/services/chat/midia');
const { registrarPlataforma } = require('../src/plataformas');
const { retransmitirMensagemGlobal } = require('../src/services/chat/retransmissao');
const { apagarCopiasDoGrupo } = require('../src/services/chat/sincronizacao');
const api = require('../src/plataformas/stoat/api');
const webhooks = require('../src/plataformas/stoat/webhooks');
registrarPlataforma(require('../src/plataformas/discord/adaptador'));
registrarPlataforma(require('../src/plataformas/stoat/adaptador'));

const gif = 'https://media.tenor.com/abc/ola.gif';
const info = { nomeServidor: '# **Olá** __Mundo__ #EventoPraCimaUhu', nickname: 'Lia', username: 'lia', authorText: '[Fluxer] Lia (lia)', avatarUrl: 'https://img.exemplo/lia.png' };
const arquivo = name => ({ name, url: 'https://cdn.discordapp.com/attachments/' + name });

test('nome do servidor sem título e sem marcação, preservando hashtags', () => {
  assert.equal(montarRodape({ ...info, nomeServidor: '#Evento_Pra_Cima' }), '-# #Evento_Pra_Cima');
  assert.equal(montarRodape(info), '-# Olá Mundo #EventoPraCimaUhu');
  assert.equal(montarRodape({ ...info, nomeServidor: '## [Oi](https://exemplo.com)\n> ~~Teste~~' }), '-# Oi Teste');
});

test('Link de GIF não exige download e fica separado do texto', async t => {
  const pedido = t.mock.method(global, 'fetch', async () => new Response('GIF89a'));
  const message = { content: gif };
  const partes = await prepararAnexos(message);
  const payload = montarPayloadWebhook(message, info, partes);
  assert.deepEqual(separarGif(message, gif + '\n-# Meu servidor', partes, ''), { conteudo: gif, rodape: '-# Meu servidor', gifs: [], principalGif: true });
  assert.equal(payload.content, gif);
  assert.equal(payload.files, undefined);
  assert.equal(descricaoEmbed(message), '*Mídia anexada*');
  message.content = 'olha só ' + gif;
  const anexos = await prepararAnexos(message);
  assert.equal(montarPayloadWebhook(message, info, anexos).content, 'olha só');
  assert.equal(descricaoEmbed(message), 'olha só');
  assert.deepEqual(anexos.gifs, [gif]);
  assert.equal(pedido.mock.callCount(), 0);
});

test('arquivos de voz mantêm os bytes, o tipo e a extensão', async t => {
  t.mock.method(global, 'fetch', async () => new Response('audio'));
  for (const nome of ['voz.wav', 'voz.mp3', 'voz.ogg', 'voz.flac', 'voz.m4a', 'voz.opus']) {
    const { arquivos, links } = await prepararAnexos({ attachments: [arquivo(nome)] });
    assert.equal(arquivos[0].name, nome);
    assert.equal(arquivos[0].data.toString(), 'audio');
    assert.match(tipoArquivo(nome), /^audio\//);
    assert.deepEqual(links, []);
  }
  const semNome = await prepararAnexos({ attachments: [{ url: 'https://cdn.exemplo/voz', content_type: 'audio/ogg' }] });
  assert.match(semNome.arquivos[0].name, /\.ogg$/);
  assert.equal(descricaoEmbed({ attachments: [arquivo('texto.txt')] }), '*Arquivo anexado*');
  assert.equal(descricaoEmbed({ attachments: [arquivo('a.zip'), arquivo('b.txt')] }), '*Arquivos anexados*');
});

test('links de áudio externos não causam downloads de endereços arbitrários', async t => {
  const pedido = t.mock.method(global, 'fetch', async () => new Response('audio'));
  const externo = 'https://externo.invalid/teste.mp3';
  const message = { content: externo + ' https://cdn.discordapp.com/attachments/voz.wav?ex=123' };
  const partes = await prepararAnexos(message);
  const payload = montarPayloadWebhook(message, info, partes);
  assert.equal(pedido.mock.callCount(), 1);
  assert.equal(payload.files[0].name, 'voz.wav');
  assert.ok(payload.content.startsWith(externo));
  assert.ok(!payload.content.includes('voz.wav'));
});

function configurar(t, modoEnvio) {
  fluxer.canalJanela.clear();
  require('../src/lib/cacheDestinos').invalidarDestinos();
  H.popularDestinos(4);
  const participantes = H.dados.get('Guild');
  const canais = ['fluxer', 'fluxer', 'discord', 'stoat'];
  participantes.forEach((p, i) => Object.assign(p, { plataforma: canais[i], modoEnvio }));
  const stoat = new Map();
  t.mock.method(global, 'fetch', async url => url.endsWith('/check')
    ? Response.json({ nsfw: false, tipo: 'imagem', score: 0, ms: 1 }) : new Response('GIF89a'));
  t.mock.method(api, 'enviarArquivo', async (_, nome) => nome);
  t.mock.method(webhooks, 'enviar', async () => null);
  t.mock.method(api, 'enviarMensagem', async (_, corpo) => {
    const id = 's' + stoat.size;
    stoat.set(id, corpo);
    return { _id: id };
  });
  t.mock.method(api, 'apagarMensagem', async (_, id) => stoat.delete(id));
  return { stoat, ponte: { codigo: 'MIDIA', participantes } };
}

test('embed seguido de duas imagens, com exclusão de ambas as mensagens em cada plataforma', async t => {
  const { stoat, ponte } = configurar(t, 'embed');
  const msg = H.mensagemDe({ guildIdx: 1, conteudo: '', anexos: [arquivo('foto.png'), arquivo('outra.jpg')] });
  msg.author.displayAvatarURL = () => info.avatarUrl;
  msg.guild.iconURL = () => 'https://img.exemplo/icone.png';
  await retransmitirMensagemGlobal(msg, ponte);
  const [f, fa] = [...fluxer.mensagens.values()].map(m => m.opcoes);
  const [d, da] = [...discord.mensagens.values()].map(m => m.body);
  const embed = f.embeds[0].toJSON();
  assert.match(embed.description, /^### .*\n\*Mídias anexadas\*\n-# Servidor g1 · /);
  assert.match(embed.description, /<:fluxer:1585336173188882437>/);
  assert.equal(embed.thumbnail.url, info.avatarUrl);
  assert.equal(embed.title, undefined);
  assert.equal(embed.footer, undefined);
  assert.equal(d.flags, 32768);
  assert.equal(d.embeds, undefined);
  assert.equal(d.components[0].type, 17);
  const secao = d.components[0].components[0];
  assert.equal(secao.type, 9);
  assert.equal(secao.accessory.media.url, info.avatarUrl);
  assert.match(secao.components[0].content, /^### .*<:fluxer:1585336528765456516>/);
  assert.equal(secao.components[1].content, '*Mídias anexadas*');
  assert.match(secao.components[2].content, /^-# Servidor g1 · /);
  assert.equal(d.components[1].type, 14);
  assert.equal(fa.files.length, 2);
  assert.equal(da.attachments.length, 2);
  assert.equal(stoat.get('s0').embeds[0].icon_url, info.avatarUrl);
  assert.deepEqual(stoat.get('s1').attachments, ['foto.png', 'outra.jpg']);
  await apagarCopiasDoGrupo(msg.id);
  assert.equal(fluxer.mensagens.size + discord.mensagens.size + stoat.size, 0);
});

test('GIF e informações são separados e apagados juntos em webhooks de três plataformas', async t => {
  const { stoat, ponte } = configurar(t, 'webhook');
  const msg = H.mensagemDe({ guildIdx: 1, conteudo: gif });
  await retransmitirMensagemGlobal(msg, ponte);
  for (const mensagens of [fluxer.mensagens, discord.mensagens, stoat]) {
    const [principal, rodape] = [...mensagens.values()].map(m => m.opcoes || m);
    assert.equal(principal.content, gif);
    assert.ok(!(principal.flags & 4));
    assert.match(rodape.content, /Servidor g1 · .*Ver perfil/);
  }
  await apagarCopiasDoGrupo(msg.id);
  assert.equal(fluxer.mensagens.size + discord.mensagens.size + stoat.size, 0);
});

test('áudio entre as três redes mantém o arquivo sem acrescentar o endereço à mensagem', async t => {
  const { stoat, ponte } = configurar(t, 'embed');
  const enviados = [];
  t.mock.method(api, 'enviarArquivo', async (dados, nome) => {
    enviados.push(nome);
    assert.ok(Buffer.isBuffer(dados));
    return nome;
  });
  for (const i of [2, 3, 4]) {
    const msg = H.mensagemDe({ guildIdx: i, conteudo: '', anexos: [arquivo('audio.wav')] });
    msg.plataforma = ponte.participantes[i - 1].plataforma;
    await retransmitirMensagemGlobal(msg, ponte);
    if (i !== 4) assert.equal(stoat.get('s1').attachments[0], 'audio.wav');
    if (i !== 3) assert.equal([...discord.mensagens.values()][1].body.attachments[0].filename, 'audio.wav');
    assert.ok([...fluxer.mensagens.values()].some(m => m.opcoes.files?.[0].filename === 'audio.wav'));
    await apagarCopiasDoGrupo(msg.id);
  }
  assert.deepEqual(enviados, ['audio.wav', 'audio.wav']);
});

test('cartões ignoram a preferência de ocultar recebidas e respeitam a privacidade da origem', async t => {
  const { stoat, ponte } = configurar(t, 'embed');
  ponte.participantes.forEach(p => { p.ocultarInfoRecebida = true; });
  const msg = H.mensagemDe({ guildIdx: 1, conteudo: 'Oi' });
  ponte.participantes[0].ocultarServidor = true;
  H.dados.get('User').push({ userId: msg.author.id, cores: { fluxer: 0 }, badges: ['verified'], selectedBadge: 'verified' });
  await retransmitirMensagemGlobal(msg);
  const discordMsg = [...discord.mensagens.values()][0].body;
  const fluxerMsg = [...fluxer.mensagens.values()][0].opcoes.embeds[0].toJSON();
  assert.equal(discordMsg.components[0].accent_color, 0);
  assert.match(JSON.stringify(discordMsg), /<:fluxer:1585336528765456516> <:verificado:1585336538877657330>/);
  for (const payload of [discordMsg, fluxerMsg, stoat.get('s0')]) {
    assert.match(JSON.stringify(payload), /Recurso indisponível/);
    assert.doesNotMatch(JSON.stringify(payload), /Servidor g1/);
    assert.match(JSON.stringify(payload), /fluxer.com/);
  }
  await apagarCopiasDoGrupo(msg.id);
});
test('logos e badges padrão têm dez emojis distintos por plataforma', async () => {
  const { catalogo, originais } = require('../src/services/catalogoBadges');
  const lista = (await catalogo()).filter(b => originais.includes(b.id));
  const logos = await require('../src/services/dashboard/logos').logosAtuais();
  for (const rede of ['discord', 'fluxer']) {
    const codigos = [...lista.map(b => b.emojis[rede]), ...Object.values(logos).map(l => l[rede])];
    assert.equal(new Set(codigos).size, 10);
    for (const codigo of codigos) assert.match(codigo, /^<:\w+:\d{19}>$/);
  }
  assert.equal(logos.fluxer.fluxer, '<:fluxer:1585336173188882437>');
});

for (const modo of ['embed', 'webhook']) {
  test(modo + ' envia a legenda, cada GIF e as informações em ordem nas três redes', async t => {
    const { stoat, ponte } = configurar(t, modo);
    const outro = 'https://tenor.com/view/teste-gif-12345';
    const msg = H.mensagemDe({ guildIdx: 1, conteudo: 'olha ' + gif + ' ' + outro });
    await retransmitirMensagemGlobal(msg, ponte);
    for (const mensagens of [fluxer.mensagens, discord.mensagens, stoat]) {
      const partes = [...mensagens.values()].map(m => m.opcoes || m.body || m);
      assert.equal(partes.length, modo === 'embed' ? 3 : 4);
      assert.match(JSON.stringify(partes[0]), /olha/);
      assert.doesNotMatch(JSON.stringify(partes[0]), /tenor/);
      assert.equal(partes[1].content, gif);
      assert.equal(partes[2].content, outro);
      assert.ok(!(partes[1].flags & 4));
      if (modo === 'webhook') assert.match(partes[3].content, /Servidor g1/);
    }
    await apagarCopiasDoGrupo(msg.id);
    assert.equal(fluxer.mensagens.size + discord.mensagens.size + stoat.size, 0);
  });
}
test('GIF sem informações não gera mensagem vazia no webhook', async t => {
  const { stoat, ponte } = configurar(t, 'webhook');
  ponte.participantes.forEach(p => { p.ocultarInfoRecebida = true; });
  const msg = H.mensagemDe({ guildIdx: 1, conteudo: gif });
  await retransmitirMensagemGlobal(msg, ponte);
  for (const mensagens of [fluxer.mensagens, discord.mensagens, stoat]) {
    assert.equal(mensagens.size, 1);
    const [m] = mensagens.values();
    assert.equal((m.opcoes || m).content, gif);
  }
  await apagarCopiasDoGrupo(msg.id);
});

test('ocultar o servidor na origem também remove o perfil dos webhooks', async t => {
  const { stoat, ponte } = configurar(t, 'webhook');
  ponte.participantes[0].ocultarServidor = true;
  const msg = H.mensagemDe({ guildIdx: 1, conteudo: 'Oi' });
  await retransmitirMensagemGlobal(msg);
  for (const mensagens of [fluxer.mensagens, discord.mensagens, stoat]) {
    const [m] = mensagens.values();
    assert.equal((m.opcoes || m).content, 'Oi');
  }
  await apagarCopiasDoGrupo(msg.id);
});

const klipy = 'https://klipy.com/gifs/goat-plays-banjo-4';
const direto = 'https://static.klipy.com/abc/animacao.gif?x=1&y=2';

test('GIFs de provedores, proxy, parâmetros e Markdown ficam fora da descrição', async () => {
  for (const url of [klipy, 'https://media.tenor.com/id/tenor.mp4', 'https://giphy.com/gifs/ola-id',
    'https://fluxerusercontent.com/external/hash/ola.webm', 'https://img.exemplo/ola?format=gif', direto]) {
    for (const content of [url, '<' + url + '>', '[GIF](' + url + ')', url + '.']) {
      const msg = { content };
      const anexos = await prepararAnexos(msg);
      assert.equal(descricaoEmbed(msg), '*Mídia anexada*', content);
      assert.deepEqual(anexos.gifs, [url]);
      assert.equal(montarPayloadWebhook(msg, info, anexos).content, url);
    }
  }
  const comum = 'https://exemplo.org/video.mp4';
  assert.equal(descricaoEmbed({ content: comum }), comum);
  assert.equal(descricaoEmbed({ content: 'https://klipy.com.exemplo.org/gifs/a' }), 'https://klipy.com.exemplo.org/gifs/a');
});

for (const modo of ['embed', 'webhook']) {
  test(modo + ' usa a mídia direta do seletor do Fluxer nas três plataformas', async t => {
    const { stoat, ponte } = configurar(t, modo);
    const msg = H.mensagemDe({ guildIdx: 1, conteudo: klipy });
    const buscar = t.mock.fn(async () => ({ content: klipy, embeds: [{ type: 'gifv', url: klipy,
      video: { url: 'https://static.klipy.com/abc/video.mp4' }, image: { url: direto } }] }));
    msg.fetch = buscar;
    await retransmitirMensagemGlobal(msg, ponte);
    assert.equal(buscar.mock.callCount(), 1);
    for (const mensagens of [fluxer.mensagens, discord.mensagens, stoat]) {
      const partes = [...mensagens.values()].map(m => m.opcoes || m.body || m);
      assert.equal(partes.length, 2);
      const link = partes[modo === 'embed' ? 1 : 0];
      assert.equal(link.content, direto);
      assert.ok(!(link.flags & 4));
      if (modo === 'embed') assert.match(JSON.stringify(partes[0]), /Mídia anexada/);
      else assert.match(partes[1].content, /Servidor g1 · .*Ver perfil/);
    }
    await apagarCopiasDoGrupo(msg.id);
    assert.equal(fluxer.mensagens.size + discord.mensagens.size + stoat.size, 0);
  });
}

test('embed preserva o arquivo GIF mesmo quando a URL do Fluxer não tem extensão', async t => {
  const { stoat, ponte } = configurar(t, 'embed');
  const url = 'https://fluxerusercontent.com/attachments/1/2/animacao';
  const msg = H.mensagemDe({ guildIdx: 1, conteudo: '', anexos: [arquivo('animacao')] });
  Object.assign(msg.attachments[0], { url, contentType: 'image/gif' });
  await retransmitirMensagemGlobal(msg, ponte);
  const [cartao, arquivoDiscord] = [...discord.mensagens.values()].map(m => m.body);
  assert.match(JSON.stringify(cartao), /Mídia anexada/);
  assert.equal(arquivoDiscord.attachments[0].filename, 'animacao.gif');
  assert.equal(arquivoDiscord.content, undefined);
  assert.equal([...fluxer.mensagens.values()][1].opcoes.files[0].filename, 'animacao.gif');
  assert.deepEqual(stoat.get('s1').attachments, ['animacao.gif']);
  await apagarCopiasDoGrupo(msg.id);
});

test('quando o GIF não cabe como arquivo, o link fica sozinho antes das informações', async () => {
  const mensagem = { content: '', attachments: [{ filename: 'a.gif', url: direto, size: 200000000 }] };
  const anexos = await prepararAnexos(mensagem);
  assert.equal(montarPayloadWebhook(mensagem, info, anexos).content, direto);
  assert.deepEqual(anexos.gifs, [direto]);
});

test('resposta por webhook mantém o GIF isolado entre a citação e as informações', async t => {
  const { stoat, ponte } = configurar(t, 'webhook');
  const pergunta = H.mensagemDe({ guildIdx: 1, conteudo: 'qual?' });
  await retransmitirMensagemGlobal(pergunta, ponte);
  const msg = H.mensagemDe({ guildIdx: 1, conteudo: gif, respondendo: pergunta.id });
  await retransmitirMensagemGlobal(msg, ponte);
  for (const mensagens of [fluxer.mensagens, discord.mensagens, stoat]) {
    const partes = [...mensagens.values()].map(m => m.opcoes || m);
    assert.equal(partes.at(-2).content, gif);
    assert.ok(!(partes.at(-2).flags & 4));
    assert.match(partes.at(-1).content, /Servidor g1 · .*Ver perfil/);
  }
  await apagarCopiasDoGrupo(msg.id);
  await apagarCopiasDoGrupo(pergunta.id);
  assert.equal(fluxer.mensagens.size + discord.mensagens.size + stoat.size, 0);
});

test('sem prévia ou após edição do original, o Klipy mantém o endereço recebido', async () => {
  for (const fetch of [async () => { throw new Error('ausente'); },
    async () => ({ content: 'mudou', embeds: [{ type: 'gifv', url: klipy, video: { url: direto } }] })]) {
    const msg = { content: klipy, fetch };
    const anexos = await prepararAnexos(msg);
    assert.deepEqual(anexos.gifs, [klipy]);
    assert.equal(montarPayloadWebhook(msg, info, anexos).content, klipy);
  }
});

for (const modo of ['embed', 'webhook']) {
  test(modo + ' separa os GIFs enviados pelo Discord e pelo Stoat nos demais destinos', async t => {
    const { stoat, ponte } = configurar(t, modo);
    for (const guildIdx of [3, 4]) {
      const link = guildIdx === 3 ? 'https://tenor.com/view/ola-123456' : 'https://media.giphy.com/media/abc/giphy.gif';
      const msg = H.mensagemDe({ guildIdx, conteudo: link });
      msg.plataforma = ponte.participantes[guildIdx - 1].plataforma;
      if (guildIdx === 3) msg.raw = { embeds: [{ url: link, type: 'gifv', video: { url: gif } }] };
      await retransmitirMensagemGlobal(msg, ponte);
      for (const mensagens of [fluxer.mensagens, guildIdx === 3 ? stoat : discord.mensagens]) {
        const partes = [...mensagens.values()].map(m => m.opcoes || m.body || m);
        assert.equal(partes.length, mensagens === fluxer.mensagens ? 4 : 2);
        for (let i = 0; i < partes.length; i += 2) {
          const imagem = partes[i + (modo === 'embed' ? 1 : 0)];
          assert.equal(imagem.content, guildIdx === 3 ? gif : link);
          assert.ok(!(imagem.flags & 4));
          if (modo === 'embed') assert.match(JSON.stringify(partes[i]), /Mídia anexada/);
          else assert.match(partes[i + 1].content, /Servidor g[34]/);
        }
      }
      await apagarCopiasDoGrupo(msg.id);
      assert.equal(fluxer.mensagens.size + discord.mensagens.size + stoat.size, 0);
    }
  });
}
