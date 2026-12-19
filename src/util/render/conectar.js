const path = require('path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { COR, LARGURA, ALTURA, ESCALA, FONTE_REGULAR, FONTE_SEMI, FONTE_TITULO, texto } = require('./painelConfig');

function fundo(ctx) {
  function face(cor, ...pontos) {
    ctx.fillStyle = cor;
    ctx.beginPath();
    for (const [x, y] of pontos) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
  }

  function cubo(x, y, r, azul = false) {
    const h = r * 0.56;
    const topo = [x, y];
    const esq = [x - r, y + h];
    const dir = [x + r, y + h];
    const centro = [x, y + 2 * h];
    const base = [x, y + 4 * h];
    face(azul ? '#e6ebff' : '#eeeeee', topo, dir, centro, esq);
    face(azul ? '#dfe6ff' : '#e9e9e9', esq, centro, base, [x - r, y + 3 * h]);
    face(azul ? '#d9e0fa' : '#e4e4e4', centro, dir, [x + r, y + 3 * h], base);
  }

  face('#fafafa', [52, 307], [640, 631], [640, 684], [52, 360]);
  face('#f7f7f6', [640, 631], [1228, 307], [1228, 360], [640, 684]);
  cubo(418, 62, 102);
  cubo(866, 78, 102);
  cubo(624, 96, 120, true);
  cubo(778, 355, 100);
}

async function gerarConexao(aviso, filtros, modo, dashboard) {
  const canvas = createCanvas(LARGURA * ESCALA, ALTURA * ESCALA);
  const ctx = canvas.getContext('2d');
  ctx.scale(ESCALA, ESCALA);
  const logo = await loadImage(path.join(__dirname, '../../assets/global-icon.png'));
  ctx.drawImage(logo, 1150, 56, 56, 56);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = COR.azul;
  ctx.fillRect(1150, 56, 56, 56);
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);
  ctx.globalCompositeOperation = 'source-over';
  fundo(ctx);

  const titulo = { fonte: `92px ${FONTE_TITULO}`, espaco: '-1px', alinhar: 'center', cor: COR.tinta };
  const dica = { fonte: `31px ${FONTE_REGULAR}`, alinhar: 'center', cor: '#4b4d51' };
  texto(ctx, 'Canal conectado', LARGURA / 2, 221, titulo);
  texto(ctx, 'com sucesso!', LARGURA / 2, 316, { ...titulo, cor: COR.azul });
  texto(ctx, aviso, LARGURA / 2, 401, { ...dica, fonte: `32px ${FONTE_SEMI}`, cor: COR.tinta });
  texto(ctx, filtros, LARGURA / 2, 482, dica);
  texto(ctx, modo, LARGURA / 2, 529, dica);
  texto(ctx, dashboard.replace('https://', ''), LARGURA / 2, 648,
    { fonte: `26px ${FONTE_SEMI}`, alinhar: 'center', cor: COR.azul });
  return canvas.toBuffer('image/png');
}

module.exports = { gerarConexao };
