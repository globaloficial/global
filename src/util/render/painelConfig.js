const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const LARGURA = 1000;
const ESCALA = 2;
const MARGEM = 48;
const LARGURA_UTIL = LARGURA - MARGEM * 2;

const COR = {
  azul: '#0330ef',
  fundo: '#FFFFFF',
  fundo2: '#f6f6f4',
  tinta: '#121315',
  mudo: '#5b5d62',
  apagado: '#a5a7ac',
  linha: 'rgba(0,0,0,0.12)',
  neutro: '#dcdcd8',
  aviso: '#b26a00',
  erro: '#c62828'
};

const ASSETS = path.join(__dirname, '..', '..', 'assets');
const ICONE_PATH = path.join(ASSETS, 'global-icon.png');

GlobalFonts.registerFromPath(path.join(ASSETS, 'fonts', 'DMSans-Regular.ttf'), 'GlobalDMRegular');
GlobalFonts.registerFromPath(path.join(ASSETS, 'fonts', 'DMSans-Medium.ttf'), 'GlobalDMMedium');
GlobalFonts.registerFromPath(path.join(ASSETS, 'fonts', 'DMSans-SemiBold.ttf'), 'GlobalDMSemi');
GlobalFonts.registerFromPath(path.join(ASSETS, 'fonts', 'DMSans-Titulo.ttf'), 'GlobalDMTitulo');

const FONTE_REGULAR = 'GlobalDMRegular, sans-serif';
const FONTE_MEDIA = 'GlobalDMMedium, sans-serif';
const FONTE_SEMI = 'GlobalDMSemi, sans-serif';
const FONTE_TITULO = 'GlobalDMTitulo, sans-serif';

const TONS = { ok: COR.azul, aviso: COR.aviso, erro: COR.erro, mudo: COR.mudo };

function espacar(ctx, valor) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = valor;
}

function caminho(ctx, x, y, w, h, r) {
  const raio = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + raio, y);
  ctx.arcTo(x + w, y, x + w, y + h, raio);
  ctx.arcTo(x + w, y + h, x, y + h, raio);
  ctx.arcTo(x, y + h, x, y, raio);
  ctx.arcTo(x, y, x + w, y, raio);
  ctx.closePath();
}

function cortar(ctx, texto, larguraMax) {
  if (ctx.measureText(texto).width <= larguraMax) return texto;
  let corte = String(texto);
  while (corte.length > 1 && ctx.measureText(`${corte}…`).width > larguraMax) corte = corte.slice(0, -1);
  return `${corte.trimEnd()}…`;
}

function quebrar(ctx, texto, larguraMax, maxLinhas) {
  const palavras = String(texto || '').split(/\s+/).filter(Boolean);
  const linhas = [];
  let atual = '';
  for (const palavra of palavras) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (!atual || ctx.measureText(tentativa).width <= larguraMax) {
      atual = tentativa;
    } else {
      linhas.push(atual);
      atual = palavra;
    }
  }
  if (atual) linhas.push(atual);
  if (linhas.length <= maxLinhas) return linhas;
  return [...linhas.slice(0, maxLinhas - 1), cortar(ctx, linhas.slice(maxLinhas - 1).join(' '), larguraMax)];
}

function texto(ctx, valor, x, y, { fonte, cor, alinhar = 'left', espaco = '0px' }) {
  ctx.font = fonte;
  ctx.fillStyle = cor;
  ctx.textAlign = alinhar;
  ctx.textBaseline = 'alphabetic';
  espacar(ctx, espaco);
  ctx.fillText(valor, x, y);
  espacar(ctx, '0px');
}

async function carregarIcone() {
  try {
    return await loadImage(ICONE_PATH);
  } catch {
    return null;
  }
}

function pintar(img, tamanho, cor) {
  const base = createCanvas(tamanho, tamanho);
  const ctx = base.getContext('2d');
  ctx.drawImage(img, 0, 0, tamanho, tamanho);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = cor;
  ctx.fillRect(0, 0, tamanho, tamanho);
  return base;
}

function interruptor(ctx, x, y, ligado, desativado) {
  ctx.save();
  if (desativado) ctx.globalAlpha = 0.45;
  caminho(ctx, x, y, 50, 30, 15);
  ctx.fillStyle = ligado ? COR.azul : COR.neutro;
  ctx.fill();
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.2)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;
  ctx.beginPath();
  ctx.arc(ligado ? x + 50 - 15 : x + 15, y + 15, 12, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

function chevron(ctx, cx, cy, cor) {
  ctx.save();
  ctx.strokeStyle = cor;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 5, cy - 2.5);
  ctx.lineTo(cx, cy + 2.5);
  ctx.lineTo(cx + 5, cy - 2.5);
  ctx.stroke();
  ctx.restore();
}

function cabecalho(ctx, icone, y) {
  if (icone) ctx.drawImage(pintar(icone, 120, COR.azul), MARGEM, y, 34, 34);
  texto(ctx, 'Global', MARGEM + 46, y + 27, { fonte: `30px ${FONTE_TITULO}`, cor: COR.tinta, espaco: '-1.5px' });
  return y + 34;
}

function seletorServidor(ctx, servidor, y) {
  const altura = 68;
  caminho(ctx, MARGEM, y, LARGURA_UTIL, altura, 24);
  ctx.fillStyle = COR.fundo;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = COR.linha;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(MARGEM + 38, y + altura / 2, 20, 0, Math.PI * 2);
  ctx.fillStyle = COR.azul;
  ctx.fill();
  texto(ctx, (servidor.nome || '?').trim().charAt(0).toUpperCase() || '?', MARGEM + 38, y + altura / 2 + 6, {
    fonte: `17px ${FONTE_SEMI}`, cor: '#FFFFFF', alinhar: 'center'
  });

  ctx.font = `17px ${FONTE_SEMI}`;
  const nome = cortar(ctx, servidor.nome || 'Servidor', LARGURA_UTIL - 160);
  texto(ctx, nome, MARGEM + 72, y + 31, { fonte: `17px ${FONTE_SEMI}`, cor: COR.tinta, espaco: '-0.3px' });
  texto(ctx, servidor.plataforma, MARGEM + 72, y + 52, { fonte: `14px ${FONTE_REGULAR}`, cor: COR.mudo });
  chevron(ctx, MARGEM + LARGURA_UTIL - 30, y + altura / 2, COR.tinta);
  return y + altura;
}

function titulo(ctx, dados, y) {
  texto(ctx, dados.titulo, MARGEM, y + 44, { fonte: `46px ${FONTE_TITULO}`, cor: COR.tinta, espaco: '-2.3px' });
  texto(ctx, dados.subtitulo, MARGEM, y + 78, { fonte: `16px ${FONTE_REGULAR}`, cor: COR.mudo });
  return y + 90;
}

function blocos(ctx, tiles, y) {
  const espaco = 14;
  const largura = (LARGURA_UTIL - espaco * (tiles.length - 1)) / tiles.length;
  const altura = 98;
  tiles.forEach((tile, i) => {
    const x = MARGEM + i * (largura + espaco);
    caminho(ctx, x, y, largura, altura, 28);
    ctx.fillStyle = COR.fundo2;
    ctx.fill();
    ctx.font = `36px ${FONTE_TITULO}`;
    espacar(ctx, '-1.8px');
    const valor = cortar(ctx, tile.valor, largura - 44);
    espacar(ctx, '0px');
    texto(ctx, valor, x + 22, y + 52, { fonte: `36px ${FONTE_TITULO}`, cor: TONS[tile.tom] || COR.azul, espaco: '-1.8px' });
    texto(ctx, tile.rotulo, x + 22, y + 78, { fonte: `14px ${FONTE_REGULAR}`, cor: COR.mudo });
  });
  return y + altura;
}

function campoSeletor(ctx, rotulo, valor, x, y, largura) {
  texto(ctx, rotulo, x, y + 14, { fonte: `13.5px ${FONTE_SEMI}`, cor: COR.mudo });
  const topo = y + 26;
  caminho(ctx, x, topo, largura, 50, 25);
  ctx.fillStyle = COR.fundo;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = COR.linha;
  ctx.stroke();
  ctx.font = `15px ${FONTE_REGULAR}`;
  texto(ctx, cortar(ctx, valor, largura - 76), x + 20, topo + 31, { fonte: `15px ${FONTE_REGULAR}`, cor: COR.tinta });
  chevron(ctx, x + largura - 28, topo + 25, COR.tinta);
  return topo + 50;
}

function campoSegmentado(ctx, rotulo, opcoes, selecionada, x, y, largura) {
  texto(ctx, rotulo, x, y + 14, { fonte: `13.5px ${FONTE_SEMI}`, cor: COR.mudo });
  const topo = y + 26;
  const altura = 46;
  caminho(ctx, x, topo, largura, altura, altura / 2);
  ctx.fillStyle = COR.fundo;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = COR.linha;
  ctx.stroke();

  const miolo = largura - 8;
  const parte = miolo / opcoes.length;
  opcoes.forEach((opcao, i) => {
    const ativa = opcao === selecionada;
    const px = x + 4 + i * parte;
    if (ativa) {
      caminho(ctx, px, topo + 4, parte, altura - 8, (altura - 8) / 2);
      ctx.fillStyle = COR.azul;
      ctx.fill();
    }
    texto(ctx, opcao, px + parte / 2, topo + 28, {
      fonte: `14px ${FONTE_SEMI}`, cor: ativa ? '#FFFFFF' : COR.mudo, alinhar: 'center'
    });
  });
  return topo + altura;
}

function medirLinha(ctx, linha, larguraTexto) {
  ctx.font = `14px ${FONTE_REGULAR}`;
  return quebrar(ctx, linha.descricao, larguraTexto, 2).length;
}

function linhaDeOpcao(ctx, linha, x, y, largura, primeira) {
  const larguraTexto = largura - 50 - 24;
  const linhasDescricao = quebrar((ctx.font = `14px ${FONTE_REGULAR}`, ctx), linha.descricao, larguraTexto, 2);
  const altura = 32 + 22 + linhasDescricao.length * 20;

  if (!primeira) {
    ctx.fillStyle = COR.linha;
    ctx.fillRect(x, y, largura, 1);
  }
  const base = y + 16;
  texto(ctx, linha.titulo, x, base + 16, { fonte: `15.5px ${FONTE_SEMI}`, cor: COR.tinta, espaco: '-0.3px' });
  linhasDescricao.forEach((l, i) => texto(ctx, l, x, base + 38 + i * 20, { fonte: `14px ${FONTE_REGULAR}`, cor: COR.mudo }));
  interruptor(ctx, x + largura - 50, y + altura / 2 - 15, linha.ligado, linha.desativado);
  return altura;
}

function alturaDoCartao(ctx, dados, larguraInterna) {
  const padding = 28;
  let altura = padding * 2;
  altura += 76 + 18;
  altura += 72 + 14 - 18;
  dados.linhas.forEach((linha) => {
    altura += 32 + 22 + medirLinha(ctx, linha, larguraInterna - 50 - 24) * 20;
  });
  return altura;
}

function cartao(ctx, dados, y) {
  const padding = 28;
  const larguraInterna = LARGURA_UTIL - padding * 2;
  const altura = alturaDoCartao(ctx, dados, larguraInterna);

  caminho(ctx, MARGEM, y, LARGURA_UTIL, altura, 28);
  ctx.fillStyle = COR.fundo;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = COR.linha;
  ctx.stroke();

  const x = MARGEM + padding;
  let cursor = y + padding;
  cursor = campoSeletor(ctx, dados.campos.rotuloCanal, dados.campos.canal, x, cursor, larguraInterna) + 18;
  cursor = campoSegmentado(ctx, 'Modo de envio', ['Webhook', 'Embed'], dados.campos.modo, x, cursor, larguraInterna) + 14;
  dados.linhas.forEach((linha, i) => {
    cursor += linhaDeOpcao(ctx, linha, x, cursor, larguraInterna, i === 0);
  });
  return y + altura;
}

function medirAltura(dados) {
  const medidor = createCanvas(10, 10).getContext('2d');
  const padding = 28;
  const cartaoAltura = alturaDoCartao(medidor, dados, LARGURA_UTIL - padding * 2);
  return 34 + 30 + 68 + 36 + 90 + 24 + 98 + 18 + cartaoAltura + 30 + 50;
}

async function gerarPainelConfig(dados) {
  const altura = medirAltura(dados);
  const canvas = createCanvas(LARGURA * ESCALA, altura * ESCALA);
  const ctx = canvas.getContext('2d');
  ctx.scale(ESCALA, ESCALA);

  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, altura);

  const icone = await carregarIcone();
  let y = 34;
  y = cabecalho(ctx, icone, y) + 30;
  y = seletorServidor(ctx, dados.servidor, y) + 36;
  y = titulo(ctx, dados, y) + 24;
  y = blocos(ctx, dados.tiles, y) + 18;
  y = cartao(ctx, dados, y) + 30;

  texto(ctx, dados.rodape, MARGEM, y + 8, { fonte: `13.5px ${FONTE_REGULAR}`, cor: COR.apagado });

  return canvas.toBuffer('image/png');
}

module.exports = { gerarPainelConfig, COR };
