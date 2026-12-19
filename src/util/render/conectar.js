const path = require('path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { COR, LARGURA, ALTURA, ESCALA, FONTE_REGULAR, FONTE_MEDIA, texto } = require('./painelConfig');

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
  texto(ctx, 'Conexão global', MARGEM, 271, legenda);
  texto(ctx, 'Canal conectado com sucesso!', MARGEM, 371,
    { fonte: `78px ${FONTE_MEDIA}`, espaco: '-2px', cor: COR.tinta });
  texto(ctx, aviso, MARGEM, 445, dica);
  texto(ctx, filtros, MARGEM, 492, dica);
  texto(ctx, modo, MARGEM, 539, dica);
  texto(ctx, 'Global', MARGEM, 636, legenda);
  texto(ctx, dashboard.replace('https://', ''), LARGURA - MARGEM, 636, { ...legenda, alinhar: 'right' });
  return canvas.toBuffer('image/png');
}

module.exports = { gerarConexao };
