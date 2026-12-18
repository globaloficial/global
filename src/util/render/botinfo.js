const path = require('path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const {
  COR, LARGURA, ALTURA, ESCALA, FONTE_REGULAR, FONTE_SEMI, FONTE_TITULO,
  carregarFoto, caminho, texto, cortar
} = require('./painelConfig');

function avatar(ctx, foto, nome, x, y, tamanho) {
  ctx.save();
  caminho(ctx, x, y, tamanho, tamanho, tamanho / 2);
  ctx.clip();
  if (foto) {
    ctx.drawImage(foto, x, y, tamanho, tamanho);
  } else {
    ctx.fillStyle = COR.azul;
    ctx.fill();
    texto(ctx, Array.from(nome)[0].toUpperCase(), x + tamanho / 2, y + tamanho / 2 + 8,
      { fonte: `22px ${FONTE_SEMI}`, cor: COR.fundo, alinhar: 'center' });
  }
  ctx.restore();
}

async function gerarBotinfo(resumo, contribuidores, prefixo) {
  const [logo, ...fotos] = await Promise.all([
    loadImage(path.join(__dirname, '../../assets/global-icon.png')),
    ...contribuidores.map((pessoa) => carregarFoto(pessoa.avatar, 2500))
  ]);
  const canvas = createCanvas(LARGURA * ESCALA, ALTURA * ESCALA);
  const ctx = canvas.getContext('2d');
  ctx.scale(ESCALA, ESCALA);
  function linha(x, y, largura) {
    ctx.fillStyle = COR.linha;
    ctx.fillRect(x, y, largura, 1);
  }

  const titulo = { fonte: `28px ${FONTE_TITULO}`, cor: COR.tinta, espaco: '-1px' };
  const destaque = { fonte: `21px ${FONTE_SEMI}`, cor: COR.tinta };
  const legenda = { fonte: `20px ${FONTE_REGULAR}`, cor: COR.mudo };
  const direita = { ...legenda, alinhar: 'right' };
  const hora = new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });

  ctx.drawImage(logo, 48, 42, 54, 54);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = COR.azul;
  ctx.fillRect(48, 42, 54, 54);
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);
  ctx.globalCompositeOperation = 'source-over';
  texto(ctx, 'Global', 118, 85, { fonte: `48px ${FONTE_TITULO}`, cor: COR.tinta, espaco: '-2px' });
  texto(ctx, 'Um só chat para comunidades do Fluxer, Discord e Stoat.', 48, 132, legenda);
  caminho(ctx, 961, 53, 271, 46, 23);
  ctx.strokeStyle = COR.linha;
  ctx.stroke();
  caminho(ctx, 982, 71, 10, 10, 5);
  ctx.fillStyle = COR.azul;
  ctx.fill();
  texto(ctx, `Atualizado às ${hora} BRT`, 1004, 83, { fonte: `18px ${FONTE_SEMI}`, cor: COR.azul });

  const numeros = [
    { nome: 'Mensagens hoje', valor: resumo.mensagensHoje },
    { nome: 'Servidores conectados', valor: resumo.servidores },
    { nome: 'Membros usando o Global', valor: resumo.usuariosAtivos }
  ];
  numeros.forEach(({ nome, valor }, i) => {
    const x = 48 + i * 408;
    linha(x, 169, 368);
    const numero = valor.toLocaleString('pt-BR');
    ctx.font = `64px ${FONTE_TITULO}`;
    const tamanho = Math.min(64, Math.floor(64 * 368 / ctx.measureText(numero).width));
    texto(ctx, numero, x, 244, { fonte: `${tamanho}px ${FONTE_TITULO}`, cor: COR.tinta, espaco: '-2px' });
    texto(ctx, nome, x, 280, legenda);
  });

  texto(ctx, 'Contribuidores', 48, 353, titulo);
  texto(ctx, 'Dados técnicos', 678, 353, titulo);
  contribuidores.forEach(({ nome, funcao }, i) => {
    const y = 378 + i * 66;
    linha(48, y, 554);
    avatar(ctx, fotos[i], nome, 48, y + 10, 46);
    ctx.font = destaque.fonte;
    texto(ctx, cortar(ctx, nome, 280), 109, y + 40, destaque);
    texto(ctx, funcao, 602, y + 40, direita);
  });
  const ambiente = process.versions.bun ? 'Bun' : 'Node.js';
  const dados = [
    ['Linguagem', `JavaScript (${ambiente})`],
    ['Bibliotecas', '@fluxerjs/core e discord.js'],
    ['Banco de dados', 'MongoDB'],
    ['Prefixo', prefixo]
  ];
  dados.forEach(([nome, valor], i) => {
    const y = 378 + i * 66;
    linha(678, y, 554);
    texto(ctx, nome, 678, y + 40, destaque);
    texto(ctx, valor, 1232, y + 40, direita);
  });
  linha(48, 650, 1184);
  texto(ctx, 'globalbot.site/estatisticas', 48, 693, { ...destaque, cor: COR.azul });
  texto(ctx, `${prefixo}ajuda para ver todos os comandos`, 1232, 693, direita);
  return canvas.toBuffer('image/png');
}

module.exports = { gerarBotinfo };
