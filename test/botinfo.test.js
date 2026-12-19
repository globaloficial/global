const test = require('node:test');
const assert = require('node:assert/strict');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const H = require('./harness/falsos');

H.instalarApi(H.criarApi());
const discord = H.criarApiDiscord();
H.instalarApiDiscord(discord);

const { client } = require('../src/lib/client');
const { DONO_ID } = require('../src/config');
const MensagemGlobal = require('../src/models/MensagemGlobal');
const comando = require('../src/commands/geral/botinfo');

async function executar(plataforma) {
  let resposta;
  await comando.execute({ plataforma, reply: async (dados) => { resposta = dados; } });
  assert.equal(resposta.files.length, 1);
  assert.equal(resposta.files[0].name, 'botinfo.png');
  const imagem = await loadImage(resposta.files[0].data);
  assert.equal(imagem.width, 1600);
  assert.equal(imagem.height, 900);
  const ctx = createCanvas(1280, 720).getContext('2d');
  ctx.drawImage(imagem, 0, 0, 1280, 720);
  return (x, y, w, h) => ctx.getImageData(x, y, w, h).data;
}

function foto(cor) {
  const canvas = createCanvas(32, 32);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = cor;
  ctx.fillRect(0, 0, 32, 32);
  return canvas.toDataURL('image/png');
}

test('botinfo reaproveita o painel por 60s e atualiza nome, avatar e mensagens ao expirar', async (t) => {
  let total = 1;
  const chamadas = [];
  t.mock.method(MensagemGlobal, 'countDocuments', async () => total);
  client.users = {
    fetch: async (id, opcoes) => {
      chamadas.push([id, opcoes]);
      return { globalName: 'Nome ' + total, displayAvatarURL: () => foto(total === 1 ? 'red' : 'blue') };
    }
  };
  const agora = Date.now();
  const relogio = t.mock.method(Date, 'now', () => agora);
  const antes = await executar('fluxer');
  total++;
  await executar('fluxer');
  assert.equal(chamadas.length, 4);
  relogio.mock.mockImplementation(() => agora + 60001);
  const depois = await executar('fluxer');
  assert.equal(chamadas.length, 8);
  assert.deepEqual(chamadas[4], [DONO_ID, { force: true }]);
  assert.deepEqual([...antes(71, 411, 1, 1)], [255, 0, 0, 255]);
  assert.deepEqual([...depois(71, 411, 1, 1)], [0, 0, 255, 255]);
  assert.notDeepEqual(antes(109, 390, 200, 40), depois(109, 390, 200, 40));
  assert.notDeepEqual(antes(48, 175, 100, 80), depois(48, 175, 100, 80));
});

test('botinfo usa IDs do Discord e mantém o painel se um perfil falhar', async () => {
  const chamadas = [];
  discord.cliente.users.fetch = async (id, opcoes) => {
    chamadas.push([id, opcoes]);
    if (chamadas.length === 1) throw new Error('Indisponível');
    return { username: 'Nome longo '.repeat(8), displayAvatarURL: () => foto('red') };
  };
  const painel = await executar('discord');
  assert.deepEqual(chamadas[0], ['1035619333730205846', { force: true }]);
  assert.deepEqual([...painel(55, 411, 1, 1)], [3, 48, 239, 255]);
  assert.deepEqual([...painel(71, 477, 1, 1)], [255, 0, 0, 255]);
});

test('botinfo no Stoat consulta os perfis do Fluxer', async () => {
  const ids = [];
  client.users = { fetch: async (id) => { ids.push(id); return { username: 'Pessoa' }; } };
  await executar('stoat');
  assert.equal(ids[0], DONO_ID);
  assert.equal(ids.length, 4);
});
