const { createCanvas } = require('@napi-rs/canvas');
const {
  LARGURA, ALTURA, ESCALA, COR, FONTE_REGULAR, FONTE_SEMI, FONTE_TITULO, texto
} = require('./painelConfig');

function gerarAjuda(grupos, chamadas = false) {
  const canvas = createCanvas(LARGURA * ESCALA, ALTURA * ESCALA);
  const ctx = canvas.getContext('2d');
  ctx.scale(ESCALA, ESCALA);
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);

  const titulo = { fonte: `64px ${FONTE_TITULO}`, cor: COR.tinta, espaco: '-2px' };
  texto(ctx, chamadas ? 'Salas de voz' : 'Comandos do Global', 48, 84, titulo);
  const dica = chamadas ? 'Entre em um canal de voz. O Global encontra seu canal automaticamente.' : 'Confira todos os comandos em globalbot.site/comandos';
  texto(ctx, dica, 48, 128, { fonte: '25px ' + FONTE_REGULAR, cor: COR.mudo });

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
  return canvas.encode('png');
}

module.exports = { gerarAjuda };
