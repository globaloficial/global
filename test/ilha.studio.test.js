const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const { Sessao, comando, rota, configurar } = require('../src/services/ilha');
const env = {
  TOKEN: 'abc1234567890',
  DISCORD_TOKEN: 'def1234567890',
  STOAT_TOKEN: 'ghi1234567890',
  ILHA_DISCORD: '100000000001:100000000002',
  ILHA_FLUXER: '200000000001:200000000002',
  ILHA_STOAT: '01H00000000000000000000001:01H00000000000000000000002'
};
const enviar = (texto = 'Oi', pai = '') => ({ acao: 'enviar', uid: randomUUID(), texto, pai });
function exemplo() {
  const rs = configurar(env);
  const hist = rs.map(() => []);
  const falha = new Set();
  let seq = 100000000000;
  for (const [i, r] of rs.entries()) {
    r.http = async (url, o) => {
      const path = new URL(url).pathname;
      const h = hist[i];
      const payload = o.body ? JSON.parse(o.body) : null;
      if (!url.includes('/messages'))
        return Response.json(
          r.s
            ? { server: env.ILHA_STOAT.split(':')[0], channel_type: 'TextChannel' }
            : { guild_id: '400000000000', type: 0 }
        );
      if (o.method === 'POST') {
        if (falha.has(i)) return new Response('', { status: 503 });
        const id = r.s ? '01H00000000000' + ++seq : String(++seq);
        const m = { ...payload, id, _id: id, author: r.s ? 'bot' : { bot: true } };
        h.unshift(m);
        return Response.json(m);
      }
      if (path.endsWith('/messages')) return Response.json(h);
      const j = h.findIndex((m) => m.id === path.split('/').pop());
      if (j < 0) return new Response('', { status: 404 });
      if (o.method === 'DELETE') {
        h.splice(j, 1);
        return new Response(null, { status: 204 });
      }
      if (o.method === 'PATCH') Object.assign(h[j], payload);
      return Response.json(h[j]);
    };
  }
  const s = new Sessao(
    rs,
    async () => {},
    () => false
  );
  return { s, hist, falha, rs };
}
test('pareamento único, chave inválida e desligamento', async () => {
  const post = async (chave) => {
    const req = Object.assign(Readable.from([JSON.stringify({ acao: 'ver' })]), {
      method: 'POST',
      headers: { 'x-ilha': chave }
    });
    let status, body;
    await rota(req, { writeHead: (n) => (status = n), end: (v) => (body = JSON.parse(v)) });
    return { status, body };
  };
  const pin = comando('ilha iniciar ' + [env.ILHA_DISCORD, env.ILHA_FLUXER, env.ILHA_STOAT].join(' '), env)
    .split(' ')
    .pop();
  assert.equal((await post('invalido')).status, 403);
  const ok = await post(pin);
  assert.equal(ok.status, 200);
  assert.notEqual(ok.body.sessao, pin);
  assert.equal((await post(pin)).status, 403);
  comando('ilha parar');
  assert.equal((await post(ok.body.sessao)).status, 404);
});
test('três entregas, repetição sem eco, falha e retomada', async () => {
  const { s, hist, falha } = exemplo();
  await s.ler();
  falha.add(1);
  const d = enviar();
  assert.equal((await s.agir(d)).itens[0].entregas, 2);
  falha.clear();
  await s.ler();
  await s.agir(d);
  assert.deepEqual(
    hist.map((h) => h.length),
    [1, 1, 1]
  );
  assert.equal(s.estado().itens[0].entregas, 3);
  await s.agir({ acao: 'apagar', id: '1', uid: randomUUID() });
  assert.deepEqual(
    hist.map((h) => h.length),
    [0, 0, 0]
  );
});
for (const i of [0, 1, 2])
  test('resposta nativa, edição e exclusão na origem ' + i, async () => {
    const { s, hist, rs } = exemplo();
    await s.ler();
    await s.agir(enviar());
    const r = rs[i],
      id = r.c.minhaConta,
      ref = hist[i][0].id;
    const m = {
      id,
      _id: id,
      author: r.s ? id : { id },
      content: 'Resposta',
      replies: [ref],
      message_reference: { message_id: ref }
    };
    hist[i].unshift(m);
    await s.ler();
    assert.equal(s.estado().itens[1].pai, '1');
    for (const [j, h] of hist.entries()) {
      assert.equal(h.length, 2);
      if (j !== i) assert.equal(rs[j].normalizar(h[0]).ref, h[1].id);
    }
    m.content = 'Alterada';
    await s.ler();
    for (const h of hist) assert.match(h[0].content, /Alterada/);
    hist[i].shift();
    await s.ler();
    assert.deepEqual(
      hist.map((h) => h.length),
      [1, 1, 1]
    );
  });
test('ignora histórico, terceiros, mensagens comuns e menções', async () => {
  const { s, hist, rs } = exemplo();
  const author = { id: rs[0].c.minhaConta };
  hist[0].push({ author, id: '123456789011', content: '!ilha anterior' });
  await s.ler();
  hist[0].unshift(
    { author, id: '123456789012', content: 'outro' },
    { author: { id: 'outra' }, id: '123456789013', content: '!ilha ignorar' }
  );
  await s.ler();
  assert.equal(s.estado().itens.length, 0);
  assert.ok((await s.agir(enviar('@everyone'))).erro);
  hist[0].unshift({ author, id: '123456789014', content: '!ilha teste' });
  await s.ler();
  assert.equal(s.estado().itens[0].texto, 'teste');
});
for (const motivo of ['Bloqueado', 'Canal restrito', 'Canal já conectado'])
  test(motivo, async () => {
    const { s, hist } = exemplo();
    s.autorizar = async () => {
      throw Error(motivo);
    };
    await s.ler();
    assert.equal(s.estado().redes.Discord, motivo);
    assert.ok((await s.agir(enviar())).erro);
    assert.equal(hist.flat().length, 0);
  });

test('foto quadrada de 64 pixels e nomes separados', async () => {
  const { miniatura, perfil, identidade } = require('../src/services/ilha/perfil');
  const c = require('@napi-rs/canvas').createCanvas(100, 64);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0330ef';
  ctx.fillRect(18, 0, 64, 64);
  const img = await miniatura(
    'local',
    async () => new Response(c.toBuffer('image/png'), { headers: { 'content-type': 'image/png' } })
  );
  const raw = Buffer.from(img.foto, 'base64');
  assert.equal(raw.length, 16384);
  assert.deepEqual([...raw.slice(0, 4)], [3, 48, 239, 255]);
  const p = await perfil(
    { nome: 'Fluxer', c: { minhaConta: '111' } },
    { member: { nick: 'Teste' }, author: { username: 'usuario' } }
  );
  assert.equal(p.nome, 'Teste');
  assert.equal(p.username, 'usuario');
  assert.equal(identidade(['Teste', 'usuario', 'http://inseguro']), null);
});
for (const n of ['Discord', 'Fluxer', 'Stoat']) {
  test(n + ' envia e exclui com o webhook, sem credenciais do bot no envio', async () => {
    const r = configurar(env).find((x) => x.nome === n);
    const calls = [];
    r.hook = '/webhooks/123/falso';
    r.http = async (url, o) => {
      calls.push({ url, ...o });
      return o.method === 'DELETE'
        ? new Response(null, { status: 204 })
        : Response.json({ id: '12345', _id: '12345' });
    };
    const autor = { nome: 'Teste (@teste)', imagem: 'https://example.org/foto.png' };
    const id = await require('../src/services/ilha/webhook').postar(r, autor, 'ola', randomUUID());
    await r.apagar(id);
    const body = JSON.parse(calls[0].body);
    assert.equal(body.username || body.masquerade.name, 'Teste (@teste) • Ilha');
    assert.equal(body.avatar_url || body.masquerade.avatar, autor.imagem);
    assert.equal(calls[1].method, 'DELETE');
    for (const c of calls) {
      assert.equal(c.headers.Authorization, undefined);
      assert.equal(c.headers['X-Bot-Token'], undefined);
      assert.ok(c.url.includes(r.hook));
    }
  });
}
function simularRetrato(tipo = 'avatar-bust') {
  return async (url, op) => {
    if (url.includes('/usernames/users')) {
      assert.deepEqual(JSON.parse(op.body).usernames, ['TestSolo']);
      return Response.json({ data: [{ id: 71, name: 'TestSolo', displayName: 'Teste' }] });
    }
    assert.ok(url.includes('userIds=71&'));
    const ok = url.includes('/' + tipo + '?');
    return Response.json({
      data: [
        {
          targetId: 71,
          state: ok ? 'Completed' : 'Pending',
          imageUrl: 'https://tr.rbxcdn.com/' + tipo + '/420/420/Png'
        }
      ]
    });
  };
}
test('perfil da sessão usa os três webhooks e não o autor do pedido', async () => {
  const { s, rs } = exemplo();
  s.contaSolo = 'TestSolo';
  s.selecionado = true;
  await s.ler();
  assert.ok((await s.agir(enviar())).erro);
  await s.autorSolo(simularRetrato());
  const vistos = [];
  for (const r of rs) {
    r.hook = '/webhooks/123/falso';
    r.http = async (url, op) => {
      const d = JSON.parse(op.body);
      vistos.push([d.username || d.masquerade.name, d.avatar_url || d.masquerade.avatar]);
      return Response.json({ id: '1234', _id: '1234' });
    };
  }
  const resultado = await s.agir({ ...enviar(), autor: { nome: 'errado' } });
  assert.equal(resultado.itens[0].entregas, 3);
  assert.deepEqual(
    vistos,
    Array(3).fill(['Teste (@TestSolo) • Ilha', 'https://tr.rbxcdn.com/avatar-bust/420/420/Png'])
  );
});
test('usa retrato do rosto se o busto está pendente', async () => {
  const { retrato } = require('../src/services/ilha/retrato');
  const autor = await retrato('TestSolo', simularRetrato('avatar-headshot'));
  assert.match(autor.imagem, /avatar-headshot/);
  await assert.rejects(retrato('TestSolo', simularRetrato('nada')));
  await assert.rejects(retrato('TestSolo', async () => Response.json({ data: [{ name: 'Outro', id: 1 }] })));
});
test('perfil desligado não volta após uma resposta atrasada', async () => {
  const { s } = exemplo();
  s.contaSolo = 'TestSolo';
  s.selecionado = true;
  const p = s.autorSolo(simularRetrato());
  s.selecionado = false;
  await p;
  assert.equal(s.autor, null);
});

function cena(w = 192, h = 108) {
  return { tipo: 'pixel', w, h, rgb: Buffer.alloc(w * h * 3, 100).toString('base64') };
}
test('Pixel horizontal e vertical gera PNG e rejeita dados truncados', () => {
  const { pixel } = require('../src/services/ilha/fotos');
  for (const [w, h] of [
    [192, 108],
    [108, 192],
    [192, 192]
  ]) {
    const b = pixel(cena(w, h));
    assert.equal(b.readUInt32BE(16), 4 * w);
    assert.equal(b.readUInt32BE(20), 4 * h);
  }
  assert.throws(() => pixel({ ...cena(), rgb: 'x' }));
  assert.throws(() => pixel(cena(200, 200)));
});
test('captura usa a miniatura concluída do asset solicitado, nunca URL do cliente', async () => {
  const { original, pixel } = require('../src/services/ilha/fotos');
  const png = pixel(cena());
  const http = async (url) =>
    url.startsWith('https://thumbnails.roblox.com/')
      ? Response.json({
          data: [{ targetId: 123, state: 'Completed', imageUrl: 'https://tr.rbxcdn.com/test.png' }]
        })
      : new Response(png);
  assert.deepEqual(await original('123', http), png);
  await assert.rejects(original('124', http));
  await assert.rejects(original('https://example.com', http));
});
test('três anexos com legenda, sem duplicar cópias após falha parcial', async (t) => {
  const { s, rs } = exemplo();
  await s.ler();
  s.autor = { nome: 'Teste' };
  const gerados = [];
  t.mock.method(require('../src/plataformas/stoat/api'), 'enviarArquivo', async (b, n) => {
    assert.equal(n, 'ilha.png');
    assert.ok(b.length);
    return 'id-anexo';
  });
  let falha = true;
  for (const r of rs) {
    r.hook = '/webhooks/123/falso';
    r.http = async (url, op) => {
      if (r.nome === 'Fluxer' && falha) return new Response('', { status: 503 });
      let dados;
      if (r.s) {
        dados = JSON.parse(op.body);
        assert.deepEqual(dados.attachments, ['id-anexo']);
      } else {
        assert.ok(op.body instanceof FormData);
        const file = op.body.get('files[0]');
        assert.equal(file.type, 'image/png');
        assert.ok(file.size);
        dados = JSON.parse(op.body.get('payload_json'));
      }
      assert.equal(dados.content, 'Praia');
      gerados.push(r.nome);
      return Response.json({ id: '1234', _id: '1234' });
    };
  }
  const d = { ...enviar('Praia'), foto: cena() };
  const parcial = await s.agir(d);
  assert.equal(parcial.fotoEnviada, '1');
  assert.equal(parcial.itens[0].entregas, 2);
  assert.ok(!JSON.stringify(parcial).includes(d.foto.rgb));
  falha = false;
  await s.sincronizar();
  assert.equal((await s.agir(d)).itens[0].entregas, 3);
  assert.deepEqual(gerados.sort(), ['Discord', 'Fluxer', 'Stoat']);
  assert.equal(s.itens[0].foto, null);
});

test('PNG da galeria preserva dimensões e cores mesmo com parte reenviada', async () => {
  const { bloco, receber, concluir } = require('../src/services/ilha/captura');
  const { s } = exemplo();
  s.autor = { nome: 'Teste' };
  const w = 641,
    h = 371,
    ref = randomUUID(),
    buf = Buffer.alloc(w * h * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = i % 257;
    buf[i + 1] = (i >> 9) % 256;
    buf[i + 2] = 173;
    buf[i + 3] = 255;
  }
  const parte = (indice) => ({
    w,
    h,
    ref,
    indice,
    parte: buf.subarray(indice * bloco, (indice + 1) * bloco).toString('base64')
  });
  assert.ok(receber(s, parte(1)).erro);
  for (let i = 0; i < Math.ceil(buf.length / bloco); i++) {
    assert.equal((await s.agir({ acao: 'parte', foto: parte(i) })).recebida, i);
    assert.equal(receber(s, parte(i)).recebida, i);
  }
  const png = await concluir(s, ref);
  const { loadImage, createCanvas } = require('@napi-rs/canvas');
  const img = await loadImage(png);
  assert.equal(img.width, w);
  assert.equal(img.height, h);
  const ctx = createCanvas(w, h).getContext('2d');
  ctx.drawImage(img, 0, 0);
  assert.ok(Buffer.from(ctx.getImageData(0, 0, w, h).data).equals(buf));
  assert.equal(s.transferencia, null);
});
test('PNG rejeita dados incompletos, sessão encerrada e dimensões excessivas', async () => {
  const { receber, concluir, bloco } = require('../src/services/ilha/captura');
  const { s } = exemplo();
  s.autor = { nome: 'Teste' };
  const f = { ref: randomUUID(), w: 1024, h: 1024, indice: 0, parte: Buffer.alloc(bloco).toString('base64') };
  assert.ok(receber(s, { ...f, w: 7000 }).erro);
  assert.ok(receber(s, { ...f, parte: 'Q' }).erro);
  assert.equal(receber(s, f).recebida, 0);
  await assert.rejects(concluir(s, f.ref));
  s.ativa = false;
  assert.ok(receber(s, f).erro);
});
