const { createCanvas } = require('@napi-rs/canvas');
const {
  LARGURA, ALTURA, ESCALA, COR, FONTE_REGULAR, FONTE_SEMI, FONTE_TITULO, texto
} = require('./painelConfig');

function gerarAjuda(grupos) {
  const canvas = createCanvas(LARGURA * ESCALA, ALTURA * ESCALA);
  const ctx = canvas.getContext('2d');
  ctx.scale(ESCALA, ESCALA);
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);

  const titulo = { fonte: `64px ${FONTE_TITULO}`, cor: COR.tinta, espaco: '-2px' };
  texto(ctx, 'Comandos de ', 48, 84, titulo);
  ctx.letterSpacing = titulo.espaco;
  const inicio = 48 + ctx.measureText('Comandos de ').width;
  texto(ctx, 'Introdução', inicio, 84, { ...titulo, cor: COR.azul });
  texto(ctx, 'Confira todos os comandos em globalbot.site/comandos', 48, 128, { fonte: `25px ${FONTE_REGULAR}`, cor: COR.mudo });

  grupos.forEach(({ titulo, itens }, coluna) => {
    const x = 48 + coluna * 628;
    texto(ctx, titulo, x, 188, { fonte: `30px ${FONTE_SEMI}`, cor: COR.tinta });
    itens.forEach(([nome, descricao], i) => {
      const y = 215 + i * 118;
      ctx.fillStyle = COR.linha;
      ctx.fillRect(x, y, 556, 1);
      texto(ctx, nome, x, y + 49, { fonte: `31px ${FONTE_SEMI}`, cor: COR.azul });
      texto(ctx, descricao, x, y + 86, { fonte: `23px ${FONTE_REGULAR}`, cor: COR.mudo });
    });
  });
  return canvas.toBuffer('image/png');
}

module.exports = { gerarAjuda };
