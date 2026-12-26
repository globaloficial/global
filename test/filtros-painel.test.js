const test = require('node:test');
const assert = require('node:assert/strict');
const { padrao, validar, avaliar } = require('../src/services/filtros/regras');
const { validarLayout } = require('../src/services/dashboard/layout');
test('níveis de palavrões preservam risadas e palavras comuns', () => {
  const f = padrao({ filtrarPalavroes: true });
  for (const nivel of [0, 1, 2]) {
    f.grupos.palavras.nivel = nivel;
    assert.deepEqual(avaliar('kkkkkk muito legal computador documento cuscuz', f), []);
    assert.ok(avaliar('caralho', f).length);
  }
  assert.ok(avaliar('p0rrra', f).length);
});
test('imagens e GIFs têm controles independentes dos sites', () => {
  const f = padrao({ filtrarLinks: true });
  f.grupos.links.itens.push('site');
  const links = 'https://media.tenor.com/a.gif https://example.org/foto.png?x=1';
  assert.deepEqual(avaliar(links, f), []);
  assert.ok(avaliar('https://example.org/', f).length);
  f.grupos.links.itens.push('gif');
  assert.equal(avaliar(links, f).length, 1);
  f.grupos.links.itens = ['imagem'];
  assert.equal(avaliar(links, f).length, 1);
  f.grupos.links.itens = ['invalido'];
  assert.throws(() => validar(f), { status: 400 });
});
test('cargo só pode ser usado no layout da ponte', () => {
  const layout = { autor: '[$role] $nickname', corpo: '$message' };
  assert.throws(() => validarLayout(layout), { status: 400 });
  assert.deepEqual(validarLayout(layout, true), layout);
});
