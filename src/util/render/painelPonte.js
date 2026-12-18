const { createCanvas, Path2D } = require('@napi-rs/canvas');
const { PREFIXO } = require('../../config');
const {
  COR, LARGURA, ALTURA, ESCALA, FONTE_REGULAR, FONTE_MEDIA, FONTE_SEMI, FONTE_TITULO,
  seletorServidor, carregarFoto, caminho, texto, cortar
} = require('./painelConfig');

function caixa(ctx, x, y, largura, altura, raio, fundo = COR.fundo, borda = COR.linha) {
  caminho(ctx, x, y, largura, altura, raio);
  ctx.fillStyle = fundo;
  ctx.fill();
  if (borda) {
    ctx.strokeStyle = borda;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

function escrever(ctx, valor, x, y, tamanho, fonte = FONTE_REGULAR, cor = COR.tinta, alinhar = 'left', largura = 0) {
  ctx.font = `${tamanho}px ${fonte}`;
  texto(ctx, largura ? cortar(ctx, valor, largura) : valor, x, y, {
    fonte: ctx.font, cor, alinhar, espaco: fonte === FONTE_TITULO ? '-2.6px' : '0px'
  });
}

const ICONES = {
  config: new Path2D('M12 1a11 11 0 1 0 0 22a11 11 0 1 0 0-22M12 1C5 5 5 19 12 23C19 19 19 5 12 1M1 12H23'),
  ponte: new Path2D('M9 14l6-6M10 6l2-2a6 6 0 0 1 8 8l-3 3M14 18l-2 2a6 6 0 0 1-8-8l3-3'),
  automod: new Path2D('M12 1L22 5Q22 19 12 23Q2 19 2 5Z')
};

function abas(ctx) {
  const opcoes = [
    { x: 528, largura: 256, nome: 'Conexão global', comando: 'config' },
    { x: 800, largura: 208, nome: 'Pontes', comando: 'ponte' },
    { x: 1024, largura: 208, nome: 'Filtros', comando: 'automod' }
  ];
  for (const { x, largura, nome, comando } of opcoes) {
    const ativa = comando === 'ponte';
    const centro = x + largura / 2;
    caixa(ctx, x, 40, largura, 80, 40, ativa ? COR.azul : COR.fundo, ativa ? null : COR.linha);
    const cor = ativa ? COR.fundo : COR.tinta;
    ctx.font = `23px ${FONTE_SEMI}`;
    ctx.save();
    ctx.translate(centro - ctx.measureText(nome).width / 2 - 16, 56);
    ctx.strokeStyle = cor;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.stroke(ICONES[comando]);
    ctx.restore();
    escrever(ctx, nome, centro + 16, 76, 23, FONTE_SEMI, cor, 'center');
    escrever(ctx, PREFIXO + comando, centro, 101, 18, FONTE_REGULAR, ativa ? COR.fundo : COR.mudo, 'center');
  }
}

function comandos(ctx) {
  caixa(ctx, 48, 297, 456, 368, 33);
  const acoes = [
    { y: 358, titulo: 'Criar uma ponte', uso: 'criar [nome]' },
    { y: 529, titulo: 'Entrar em uma ponte', uso: 'entrar <código>' }
  ];
  for (const { y, titulo, uso } of acoes) {
    escrever(ctx, titulo, 80, y, 24, FONTE_SEMI);
    caixa(ctx, 80, y + 21, 392, 70, 35);
    escrever(ctx, `${PREFIXO}ponte ${uso}`, 104, y + 64, 22, FONTE_MEDIA);
  }
  ctx.fillStyle = COR.linha;
  ctx.fillRect(80, 480, 392, 1.5);
}

function estado(ctx, status, y) {
  const ativa = status === 'Ativa';
  const cor = ativa ? COR.azul : COR.mudo;
  ctx.font = `19px ${FONTE_SEMI}`;
  const largura = ctx.measureText(status).width + 56;
  const x = 1200 - largura;
  caixa(ctx, x, y - 20, largura, 40, 20, COR.fundo, ativa ? '#829bff' : COR.linha);
  caixa(ctx, x + 17, y - 5, 10, 10, 5, cor, null);
  escrever(ctx, status, x + 36, y + 7, 19, FONTE_SEMI, cor);
  return x;
}

function lista(ctx, pontes) {
  caixa(ctx, 528, 297, 704, 368, 33);
  if (!pontes.length) {
    escrever(ctx, 'Nenhuma ponte por aqui', 880, 472, 28, FONTE_SEMI, COR.tinta, 'center');
    escrever(ctx, 'Crie uma ponte ou entre com um código.', 880, 510, 21, FONTE_REGULAR, COR.mudo, 'center');
    return;
  }

  const altura = 368 / pontes.length;
  pontes.forEach((p, i) => {
    const y = 297 + altura * (i + 0.5);
    if (i) {
      ctx.fillStyle = COR.linha;
      ctx.fillRect(560, y - altura / 2, 640, 1.5);
    }
    const largura = estado(ctx, p.status, y) - 580;
    escrever(ctx, p.nome, 560, y - 6, altura < 90 ? 22 : 26, FONTE_SEMI, COR.tinta, 'left', largura);
    ctx.font = `20px ${FONTE_REGULAR}`;
    const origem = cortar(ctx, p.origem, largura * 0.39);
    const extra = p.extras ? `  +${p.extras}` : '';
    const x = 560 + ctx.measureText(origem).width + 23;
    escrever(ctx, origem, 560, y + 21, 20, FONTE_REGULAR, COR.mudo);
    ctx.strokeStyle = COR.mudo;
    ctx.lineWidth = 1.7;
    for (const d of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x - d * 10, y + 14 - d * 3);
      ctx.lineTo(x + d * 10, y + 14 - d * 3);
      ctx.lineTo(x + d * 5, y + 14 - d * 8);
      ctx.stroke();
    }
    const destino = cortar(ctx, p.destino, largura - (x + 23 - 560) - ctx.measureText(extra).width);
    escrever(ctx, destino + extra, x + 23, y + 21, 20, FONTE_REGULAR, COR.mudo);
  });
}

async function gerarPainelPonte(servidor, pontes) {
  const canvas = createCanvas(LARGURA * ESCALA, ALTURA * ESCALA);
  const ctx = canvas.getContext('2d');
  ctx.scale(ESCALA, ESCALA);
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);
  seletorServidor(ctx, servidor, await carregarFoto(servidor.iconeUrl, 2000), 40);
  abas(ctx);
  escrever(ctx, 'Pontes', 48, 212, 58, FONTE_TITULO);
  escrever(ctx, 'Ligue canais de plataformas diferentes em uma única conversa.', 48, 254, 23, FONTE_REGULAR, COR.mudo);
  caixa(ctx, 1014, 190, 218, 60, 30, COR.azul, null);
  escrever(ctx, `${PREFIXO}ponte listar`, 1123, 228, 22, FONTE_SEMI, COR.fundo, 'center');
  comandos(ctx);
  lista(ctx, pontes);
  return canvas.toBuffer('image/png');
}

module.exports = { gerarPainelPonte };
