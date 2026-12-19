const { imagem } = require('../../services/imagens');
const { createCanvas } = require('@napi-rs/canvas');
const { PREFIXO } = require('../../config');
const {
  COR, LARGURA, ALTURA, ESCALA, FONTE_REGULAR, FONTE_SEMI, FONTE_TITULO,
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

const COMANDOS = [
  ['ponte criar [nome]', 'Cria uma ponte neste canal e gera', 'um código para convidar amigos.'],
  ['ponte entrar <código>', 'Use o código do convite para ligar', 'este canal à ponte.'],
  ['ponte listar', 'Mostra os códigos das pontes e os', 'servidores que participam delas.'],
  ['ponte', 'Mostra as pontes do servidor ou', 'abre esta ajuda se não houver pontes.'],
  ['config', 'No canal da ponte, ajuste o envio', 'e as informações das mensagens.'],
  ['atualizar', 'Verifica o webhook deste canal', 'quando as mensagens não chegam.'],
  ['pausar', 'Interrompe o envio e a recepção', 'de mensagens neste canal.'],
  ['retomar', 'Volta a enviar e receber mensagens', 'na ponte deste canal.'],
  ['ponte sair', 'Desconecta este canal. Se for o', 'último, a ponte é encerrada.'],
  ['ponte remover <código> <id>', 'O servidor dono pode remover outro', 'servidor pelo ID dele.'],
  ['ponte encerrar <código>', 'O servidor dono pode desligar todos', 'os canais e apagar a ponte.'],
  ['ponte ajuda', 'Abre este guia mesmo quando já', 'há pontes no servidor.']
];

function ajuda(ctx, prefixo, stoat) {
  escrever(ctx, 'Guia de pontes', 48, 72, 48, FONTE_TITULO);
  escrever(ctx, 'Use os comandos no canal que você quer conectar. É preciso ter a permissão Gerenciar Canais.', 48, 111, 21, FONTE_REGULAR, COR.mudo);
  COMANDOS.forEach(([uso, primeira, segunda], i) => {
    const x = 48 + (i % 3) * 400;
    const y = 140 + Math.floor(i / 3) * 126;
    caixa(ctx, x, y, 384, 112, 24, COR.fundo2, null);
    if (stoat && uso === 'atualizar') {
      primeira = 'Explica o envio direto no Stoat,';
      segunda = 'que não precisa de webhook.';
    }
    escrever(ctx, prefixo + uso, x + 20, y + 35, 22, FONTE_SEMI, COR.azul);
    escrever(ctx, primeira, x + 20, y + 66, 19, FONTE_REGULAR);
    escrever(ctx, segunda, x + 20, y + 90, 19, FONTE_REGULAR);
  });
  escrever(ctx, 'Substitua os valores entre < > pelos dados da ponte. O nome entre [ ] é opcional.', 48, 684, 20, FONTE_REGULAR, COR.mudo);
}

function estado(ctx, status, y, direita = 1200) {
  const ativa = status === 'Ativa';
  const cor = ativa ? COR.azul : COR.mudo;
  ctx.font = `19px ${FONTE_SEMI}`;
  const largura = ctx.measureText(status).width + 56;
  const x = direita - largura;
  caixa(ctx, x, y - 20, largura, 40, 20, COR.fundo, ativa ? '#829bff' : COR.linha);
  caixa(ctx, x + 17, y - 5, 10, 10, 5, cor, null);
  escrever(ctx, status, x + 36, y + 7, 19, FONTE_SEMI, cor);
}

function destinoResumido(ctx, ponte, tamanho, largura) {
  const extra = ponte.extras ? `  +${ponte.extras}` : '';
  ctx.font = `${tamanho}px ${tamanho === 27 ? FONTE_SEMI : FONTE_REGULAR}`;
  return cortar(ctx, ponte.destino, largura - ctx.measureText(extra).width) + extra;
}

function lista(ctx, pontes) {
  if (pontes.length <= 2) {
    const altura = 400 / pontes.length;
    pontes.forEach((p, i) => {
      const centro = 178 + altura * (i + 0.5);
      const espaco = pontes.length === 1 ? 76 : 44;
      caixa(ctx, 48, 178 + i * altura, 1184, altura - 16, 30);
      escrever(ctx, p.nome, 80, centro - espaco + 10, 34, FONTE_SEMI, COR.tinta, 'left', p.servidorDestino ? 530 : 913);
      if (p.servidorDestino) {
        escrever(ctx, p.servidorDestino, 656, centro - espaco + 10, 34, FONTE_SEMI, COR.tinta, 'left', 360);
      }
      estado(ctx, p.status, centro - espaco);
      escrever(ctx, 'Canal local', 80, centro + 17, 20, FONTE_SEMI, COR.mudo);
      escrever(ctx, 'Destino', 656, centro + 17, 20, FONTE_SEMI, COR.mudo);
      escrever(ctx, p.origem, 80, centro + 54, 27, FONTE_SEMI, COR.azul, 'left', 530);
      escrever(ctx, destinoResumido(ctx, p, 27, 540), 656, centro + 54, 27, FONTE_SEMI);
    });
    return;
  }

  escrever(ctx, 'Ponte', 80, 185, 21, FONTE_SEMI, COR.mudo);
  escrever(ctx, 'Canal local', 412, 185, 21, FONTE_SEMI, COR.mudo);
  escrever(ctx, 'Destino', 692, 185, 21, FONTE_SEMI, COR.mudo);
  escrever(ctx, 'Status', 1200, 185, 21, FONTE_SEMI, COR.mudo, 'right');

  const altura = Math.min(126, 400 / pontes.length);
  pontes.forEach((p, i) => {
    const topo = 205 + altura * i;
    const y = topo + (altura - 12) / 2;
    caixa(ctx, 48, topo, 1184, altura - 12, 24);
    escrever(ctx, p.nome, 80, y + 8, 24, FONTE_SEMI, COR.tinta, 'left', 306);
    escrever(ctx, p.origem, 412, y + 8, 22, FONTE_REGULAR, COR.tinta, 'left', 254);
    if (p.servidorDestino) {
      escrever(ctx, p.servidorDestino, 692, y - 4, 24, FONTE_SEMI, COR.tinta, 'left', 310);
    }
    escrever(ctx, destinoResumido(ctx, p, 22, 310), 692, y + (p.servidorDestino ? 21 : 8), 22);
    estado(ctx, p.status, y);
  });
}

function gerarPainelPonte(servidor, pontes) {
  const chave = pontes.length ? [servidor, pontes] : servidor.plataforma;
  return imagem('ponte', chave, pontes.length ? 300000 : Infinity, () => desenharPonte(servidor, pontes));
}

async function desenharPonte(servidor, pontes) {
  const prefixo = servidor.plataforma === 'Discord' ? '/' : PREFIXO;
  const canvas = createCanvas(LARGURA * ESCALA, ALTURA * ESCALA);
  const ctx = canvas.getContext('2d');
  ctx.scale(ESCALA, ESCALA);
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);
  if (pontes.length) {
    seletorServidor(ctx, servidor, await carregarFoto(servidor.iconeUrl, 2000), 40);
    escrever(ctx, pontes.length === 1 ? 'Minha ponte' : 'Minhas pontes', 1232, 97, 46, FONTE_TITULO, COR.tinta, 'right');
    lista(ctx, pontes);
    escrever(ctx, `Use ${prefixo}ajuda para ver todos os comandos e como usar cada um.`, 48, 670, 22, FONTE_REGULAR, COR.mudo);
    escrever(ctx, `${prefixo}ponte ajuda`, 1232, 670, 22, FONTE_SEMI, COR.azul, 'right');
  } else {
    ajuda(ctx, prefixo, servidor.plataforma === 'Stoat');
  }
  return canvas.encode('png');
}

function iconeParticipante(ctx, foto, nome, x, y) {
  ctx.save();
  caminho(ctx, x, y - 26, 52, 52, 26);
  ctx.clip();
  if (foto) {
    ctx.drawImage(foto, x, y - 26, 52, 52);
  } else {
    ctx.fillStyle = COR.azul;
    ctx.fillRect(x, y - 26, 52, 52);
    escrever(ctx, Array.from(nome.trim())[0]?.toUpperCase() || '?', x + 26, y + 8, 24, FONTE_SEMI, COR.fundo, 'center');
  }
  ctx.restore();
}

function gerarListaPonte(nome, codigo, participantes, pagina, total) {
  const chave = [nome, codigo, participantes, pagina, total];
  return imagem('listaPonte', chave, 300000, () => desenharLista(nome, codigo, participantes, pagina, total));
}

async function desenharLista(nome, codigo, participantes, pagina, total) {
  const canvas = createCanvas(LARGURA * ESCALA, ALTURA * ESCALA);
  const ctx = canvas.getContext('2d');
  ctx.scale(ESCALA, ESCALA);
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);
  escrever(ctx, `Pontes privadas  /  ${pagina} de ${total}`, 48, 57, 21, FONTE_SEMI, COR.azul);
  escrever(ctx, nome, 48, 118, 50, FONTE_TITULO, COR.tinta, 'left', 850);
  caixa(ctx, 952, 42, 280, 92, 24, COR.fundo2, null);
  escrever(ctx, 'Código da ponte', 1092, 76, 19, FONTE_SEMI, COR.mudo, 'center');
  escrever(ctx, codigo, 1092, 112, 29, FONTE_SEMI, COR.azul, 'center');

  const fotos = await Promise.all(participantes.map((p) => carregarFoto(p.icone, 1800)));
  const dupla = participantes.length > 5;
  const largura = dupla ? 584 : 1184;
  const linhas = Math.ceil(participantes.length / (dupla ? 2 : 1));
  const altura = Math.min(166, 476 / linhas);
  const inicio = 164 + (476 - altura * linhas) / 2;
  participantes.forEach((p, i) => {
    const x = 48 + (dupla ? (i % 2) * 600 : 0);
    const topo = inicio + (dupla ? Math.floor(i / 2) : i) * altura;
    const y = topo + (altura - 12) / 2;
    caixa(ctx, x, topo, largura, altura - 12, 24);
    escrever(ctx, String(i + 1), x + 30, y + 7, 20, FONTE_SEMI, COR.mudo, 'center');
    iconeParticipante(ctx, fotos[i], p.nome, x + 56, y);
    const papel = [p.dono && 'Dono', p.local && 'Este servidor'].filter(Boolean).join(' · ');
    const detalhe = [p.plataforma, papel].filter(Boolean).join(' · ');
    escrever(ctx, p.nome, x + 126, y - 4, 24, FONTE_SEMI, COR.tinta, 'left', dupla ? 270 : 396);
    escrever(ctx, detalhe, x + 126, y + 22, 18, FONTE_SEMI, COR.mudo, 'left', 280);
    if (dupla) {
      escrever(ctx, p.canal, x + largura - 20, y + 23, 18, FONTE_SEMI, COR.azul, 'right', 154);
    } else {
      escrever(ctx, p.canal, x + 554, y + 8, 23, FONTE_SEMI, COR.azul, 'left', 403);
    }
    estado(ctx, p.status, dupla ? y - 13 : y, x + largura - 20);
  });
  escrever(ctx, 'Reaja com o ícone de comunidades para ver os servidores e canais desta ponte.', 48, 681, 21, FONTE_REGULAR, COR.mudo);
  return canvas.encode('png');
}

module.exports = { gerarPainelPonte, gerarListaPonte };
