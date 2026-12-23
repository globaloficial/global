const { createCanvas } = require('@napi-rs/canvas');
const { imagem } = require('../../services/imagens');
const { organizar } = require('../../services/call/painel');
const {
  COR, ESCALA, FONTE_MEDIA, FONTE_SEMI, FONTE_TITULO,
  iconeGlobal, carregarFoto, caminho, texto, cortar
} = require('./painelConfig');

function caixa(ctx, x, y, w, h, r, cor) {
  caminho(ctx, x, y, w, h, r);
  ctx.fillStyle = cor;
  ctx.fill();
}

function escrever(ctx, valor, x, y, px, fonte = FONTE_SEMI, cor = COR.tinta, largura = 0, alinhar = 'left') {
  ctx.font = px + 'px ' + fonte;
  texto(ctx, largura ? cortar(ctx, valor, largura) : valor, x, y, {
    fonte: ctx.font, cor, alinhar, espaco: fonte === FONTE_TITULO ? '-1px' : '0px'
  });
}

function foto(ctx, pessoa, x, y, lado, raio = lado / 2) {
  ctx.save();
  caixa(ctx, x, y, lado, lado, raio, '#edf1ff');
  ctx.clip();
  const avatar = pessoa.avatarUrl && ctx.fotos.get(pessoa.avatarUrl);
  if (avatar) ctx.drawImage(avatar, x, y, lado, lado);
  else escrever(ctx, Array.from(pessoa.nome)[0] || '?', x + lado / 2, y + lado * 0.68, lado / 2, FONTE_SEMI, COR.azul, 0, 'center');
  ctx.restore();
}

function indicador(ctx, x, y, falando, mudo) {
  if (falando) {
    [9, 18, 26, 16, 9].forEach((h, i) => caixa(ctx, x - 14 + 6 * i, y - h / 2, 3, h, 1.5, COR.azul));
    return;
  }
  caixa(ctx, x - 4, y - 12, 8, 15, 4, COR.mudo);
  ctx.beginPath();
  ctx.arc(x, y - 1, 9, 0, Math.PI);
  ctx.moveTo(x, y + 8);
  ctx.lineTo(x, y + 13);
  if (mudo) {
    ctx.moveTo(x - 11, y - 11);
    ctx.lineTo(x + 11, y + 11);
  }
  ctx.strokeStyle = COR.mudo;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function cabecalho(ctx, dados, logo) {
  const { codigo, dono, status, duracao, volume, musica, pagina } = dados;
  caixa(ctx, 42, 42, 60, 60, 30, COR.azul);
  if (logo) ctx.drawImage(logo, 50, 50, 44, 44);
  escrever(ctx, 'Conexão de voz', 120, 76, 46, FONTE_TITULO);
  escrever(ctx, status === 'Encerrada' ? 'Sala encerrada' : 'Sala ' + codigo, 121, 107, 21, FONTE_MEDIA, COR.mudo);
  const ativa = ['Conectada', 'Reconectando'].includes(status);
  const cor = ativa ? COR.azul : COR.mudo;
  caixa(ctx, 820, 48, 218, 48, 24, ativa ? '#edf1ff' : COR.fundo2);
  caixa(ctx, 841, 67, 10, 10, 5, cor);
  escrever(ctx, status, 862, 80, 22, FONTE_SEMI, cor, 162);
  const colunas = [42, 324, 560, 825];
  ['Proprietário', 'Duração', 'Voz', 'Bots'].forEach((nome, i) =>
    escrever(ctx, nome, colunas[i], 163, 21, FONTE_MEDIA, COR.mudo));
  foto(ctx, dono, 42, 179, 35);
  escrever(ctx, dono.nome, 88, 206, 28, FONTE_TITULO, COR.tinta, 215);
  escrever(ctx, duracao, 324, 206, 30, FONTE_TITULO, COR.tinta, 212);
  [volume, musica].forEach((valor, i) => {
    const x = colunas[i + 2];
    escrever(ctx, valor + '%', x, 206, 29, FONTE_TITULO);
    caixa(ctx, x + 85, 192, 115, 8, 4, '#e5e7ed');
    caixa(ctx, x + 85, 192, 1.15 * valor, 8, 4, COR.azul);
  });
  caixa(ctx, 42, 245, 996, 1, 0, COR.linha);
  escrever(ctx, 'Participantes', 42, 303, 32, FONTE_TITULO);
  caixa(ctx, 260, 274, 62, 35, 12, COR.fundo2);
  escrever(ctx, String(pagina.total), 291, 300, 21, FONTE_SEMI, COR.mudo, 58, 'center');
  const label = pagina.quantidade === 1 ? '1 servidor' : pagina.quantidade + ' servidores';
  escrever(ctx, label, 1038, 301, 22, FONTE_MEDIA, COR.mudo, 0, 'right');
}

function cartao(ctx, servidor, x, y, w, h, compacto) {
  const { membros, quantidade, nome } = servidor;
  const direita = x + w - 35;
  caixa(ctx, x, y, w, h, 23, COR.fundo);
  ctx.strokeStyle = COR.linha;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  foto(ctx, { nome, avatarUrl: servidor.iconeUrl }, x + 18, y + 15, 42, 12);
  escrever(ctx, nome, x + 73, y + 45, 24, FONTE_TITULO, COR.tinta, w - 140);
  caixa(ctx, x + 18, y + 70, w - 36, 1, 0, COR.linha);
  if (compacto) {
    indicador(ctx, direita, y + 36, membros.some(p => p.falando), false);
    membros.forEach((p, i) => {
      caixa(ctx, x + 16 + i * 27, y + 83, 40, 40, 20, COR.fundo);
      foto(ctx, p, x + 18 + i * 27, y + 85, 36);
    });
    const legenda = quantidade === 1 ? '1 participante' : quantidade + ' participantes';
    escrever(ctx, legenda, x + 35 + membros.length * 27, y + 110, 19, FONTE_MEDIA, COR.mudo);
    return;
  }
  escrever(ctx, String(quantidade), direita, y + 43, 20, FONTE_SEMI, COR.mudo, 0, 'center');
  membros.forEach((p, i) => {
    const centro = y + 102 + 49 * i;
    foto(ctx, p, x + 18, centro - 17, 34);
    escrever(ctx, p.nome, x + 63, centro + 7, 21, FONTE_SEMI, COR.tinta, w - (p.bot ? 179 : 124));
    if (p.bot) {
      caixa(ctx, direita - 69, centro - 12, 45, 24, 6, COR.fundo2);
      escrever(ctx, 'BOT', direita - 46, centro + 5, 14, FONTE_SEMI, COR.mudo, 0, 'center');
    }
    indicador(ctx, direita, centro, p.falando, p.mudo);
  });
  if (!quantidade || quantidade > membros.length) {
    const resumo = quantidade ? '+' + (quantidade - membros.length) + ' participantes' : 'Aguardando participantes';
    escrever(ctx, resumo, x + w / 2, y + 109 + membros.length * 49, 18, FONTE_MEDIA, COR.mudo, w - 24, 'center');
  }
}

async function desenhar(dados) {
  const { compacto, visiveis, paginas, atual } = dados.pagina;
  const colunas = compacto ? 2 : Math.max(1, visiveis.length);
  const largura = (996 - 18 * (colunas - 1)) / colunas;
  const linhas = Math.max(1, ...visiveis.map(s => s.membros.length + Number(!s.quantidade || s.quantidade > s.membros.length)));
  const altura = compacto ? 136 : 92 + linhas * 49;
  const fim = 356 + Math.max(1, Math.ceil(visiveis.length / colunas)) * (altura + 18);
  const canvas = createCanvas(1080 * ESCALA, Math.ceil((fim + (paginas > 1 ? 65 : 20)) * ESCALA));
  const ctx = Object.assign(canvas.getContext('2d'), { fotos: new Map() });
  const urls = new Set([dados.dono.avatarUrl]);
  for (const s of visiveis) {
    urls.add(s.iconeUrl);
    for (const membro of s.membros) urls.add(membro.avatarUrl);
  }
  const limite = Date.now() + 2000;
  const pendentes = [...urls].filter(Boolean);
  async function carregar() {
    while (pendentes.length && Date.now() < limite) {
      const url = pendentes.pop();
      ctx.fotos.set(url, await carregarFoto(url, Math.max(1, Math.min(1500, limite - Date.now()))));
    }
  }
  await Promise.all(Array.from({ length: 5 }, carregar));
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(ESCALA, ESCALA);
  cabecalho(ctx, dados, await iconeGlobal);
  visiveis.forEach((s, i) => {
    const x = 42 + (i % colunas) * (largura + 18);
    const y = 374 + Math.floor(i / colunas) * (altura + 18);
    const plataforma = s.plataforma.toUpperCase();
    escrever(ctx, plataforma, x, y - 16, 17, FONTE_SEMI, COR.mudo);
    caixa(ctx, x + 94, y - 22, largura - 94, 1, 0, COR.linha);
    cartao(ctx, s, x, y, largura, altura, compacto);
  });
  if (paginas > 1) escrever(ctx, `Página ${atual} de ${paginas}`, 1038, fim + 30, 20, FONTE_MEDIA, COR.mudo, 0, 'right');
  return canvas.encode('png');
}

async function gerarPainelCall(call, numero = 1) {
  const { codigo, dono, status, duracao, volume, musica } = call;
  const pagina = organizar(call.servidores, numero);
  const dados = { codigo, dono, status, duracao, volume, musica: call.botsAtivos === false ? 0 : musica, pagina };
  const arquivo = await imagem('call', dados, 30000, () => desenhar(dados));
  return { pagina, arquivo };
}


function simbolo(ctx, tipo, x, y) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = COR.azul;
  if (tipo === 'encerrar') caixa(ctx, -15, -15, 30, 30, 3, COR.azul);
  else if (tipo === 'pausar') {
    for (const dx of [-14, 4]) caixa(ctx, dx, -16, 10, 32, 2, COR.azul);
  } else if (tipo === 'gerenciar') {
    ctx.rotate(Math.PI / 4);
    caixa(ctx, -6, -23, 12, 6, 2, COR.azul);
    ctx.beginPath();
    ctx.moveTo(-6, -14);
    ctx.lineTo(6, -14);
    ctx.lineTo(6, 13);
    ctx.lineTo(0, 22);
    ctx.lineTo(-6, 13);
    ctx.closePath();
    ctx.fill();
  } else if (tipo === 'retomar' || tipo === 'proxima') {
    ctx.beginPath();
    ctx.moveTo(-9, -17);
    ctx.lineTo(12, 0);
    ctx.lineTo(-9, 17);
    if (tipo === 'retomar') ctx.fill();
    else {
      ctx.lineWidth = 7;
      ctx.strokeStyle = COR.azul;
      ctx.stroke();
    }
  } else {
    caixa(ctx, -21, -21, 42, 42, 21, COR.azul);
    escrever(ctx, tipo === 'ajuda' ? 'i' : tipo, 0, 9, 26, FONTE_TITULO, COR.fundo, 0, 'center');
  }
  ctx.restore();
}

function gerarMenuCall(titulo, linhas) {
  return imagem('call-menu', { titulo, linhas }, 60000, async () => {
    const altura = 146 + linhas.length * 96;
    const canvas = createCanvas(960 * ESCALA, altura * ESCALA);
    const ctx = canvas.getContext('2d');
    ctx.scale(ESCALA, ESCALA);
    caixa(ctx, 0, 0, 960, altura, 0, COR.fundo);
    escrever(ctx, titulo, 42, 76, 46, FONTE_TITULO, COR.tinta, 870);
    linhas.forEach(({ icone, nome, descricao }, i) => {
      const y = 106 + i * 96;
      caixa(ctx, 42, y, 876, 1, 0, COR.linha);
      simbolo(ctx, icone, 72, y + 49);
      escrever(ctx, nome, 122, y + 42, 27, FONTE_SEMI, COR.tinta, 790);
      escrever(ctx, descricao, 122, y + 74, 22, FONTE_MEDIA, COR.mudo, 790);
    });
    return canvas.encode('png');
  });
}

module.exports = { gerarPainelCall, gerarMenuCall };
