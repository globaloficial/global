const path = require('path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { COR, LARGURA, ALTURA, ESCALA, FONTE_REGULAR, FONTE_MEDIA, texto, quebrar } = require('./painelConfig');

const MARGEM = 84;

async function gerarConexao(aviso, filtros, modo, dashboard) {
  const canvas = createCanvas(LARGURA * ESCALA, ALTURA * ESCALA);
  const ctx = canvas.getContext('2d');
  ctx.scale(ESCALA, ESCALA);
  const logo = await loadImage(path.join(__dirname, '../../assets/global-icon.png'));
  ctx.drawImage(logo, MARGEM, 74, 52, 52);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = COR.azul;
  ctx.fillRect(MARGEM, 74, 52, 52);
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);
  ctx.globalCompositeOperation = 'source-over';

  const legenda = { fonte: `25px ${FONTE_REGULAR}`, cor: '#696969' };
  const dica = { fonte: `30px ${FONTE_REGULAR}`, cor: COR.mudo };
  ctx.font = `78px ${FONTE_MEDIA}`;
  ctx.letterSpacing = '-2px';
  let x = MARGEM;
  for (const parte of ['Canal conectado com ', 'sucesso', '!']) {
    ctx.fillStyle = parte === 'sucesso' ? COR.azul : COR.tinta;
    ctx.fillText(parte, x, 333);
    x += ctx.measureText(parte).width;
  }
  ctx.letterSpacing = '0px';

  ctx.font = dica.fonte;
  const linhas = quebrar(ctx, `${aviso} ${filtros} ${modo}`, LARGURA - MARGEM * 2, 4);
  linhas.forEach((linha, i) => texto(ctx, linha, MARGEM, 410 + i * 45, dica));
  texto(ctx, dashboard.replace('https://', ''), LARGURA - MARGEM, 636, { ...legenda, alinhar: 'right' });
  return canvas.toBuffer('image/png');
}

module.exports = { gerarConexao };
