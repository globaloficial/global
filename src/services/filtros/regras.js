const { ErroPainel } = require('../dashboard/erros');
const { log } = require('../../util/logger');
const Registro = require('../../models/RegistroFiltro');

const tipos = {
  palavras: { palavrao: 'Palavrões', ofensa: 'Insultos explícitos', adulto: 'Conteúdo adulto' },
  links: {
    convite: 'Convites de servidores',
    curto: 'Links encurtados',
    site: 'Sites em geral',
    gif: 'GIFs',
    imagem: 'Imagens',
    video: 'Vídeos'
  }
};

function padrao(cfg = {}) {
  const grupo = (ativo, itens) => ({ ativo: !!ativo, nivel: 1, itens });
  const f = cfg.filtros;
  const grupos = f?.grupos || {
    palavras: grupo(cfg.filtrarPalavroes, ['palavrao', 'ofensa']),
    links: grupo(cfg.filtrarLinks, ['convite', 'curto'])
  };
  return {
    grupos: {
      palavras: { ...grupos.palavras, ativo: cfg.filtrarPalavroes ?? grupos.palavras.ativo },
      links: { ...grupos.links, ativo: cfg.filtrarLinks ?? grupos.links.ativo }
    },
    regras: f?.regras || [],
    canal: f?.canal || '',
    versao: f?.versao || 0
  };
}

function validar(corpo) {
  const grupos = {};
  for (const [id, opcoes] of Object.entries(tipos)) {
    const g = corpo.grupos?.[id];
    if (
      typeof g?.ativo !== 'boolean' ||
      ![0, 1, 2].includes(g.nivel) ||
      !Array.isArray(g.itens) ||
      g.itens.some((k) => typeof k !== 'string' || !Object.hasOwn(opcoes, k))
    )
      throw new ErroPainel(400, 'Categoria ou nível inválido.');
    grupos[id] = { ativo: g.ativo, nivel: g.nivel, itens: [...new Set(g.itens)] };
  }
  if (!Array.isArray(corpo.regras) || corpo.regras.length > 30 || typeof corpo.canal !== 'string')
    throw new ErroPainel(400, 'Confira as regras e o canal.');
  const nomes = new Set();
  const regras = corpo.regras.map((r) => {
    if (
      typeof r?.nome !== 'string' ||
      !r.nome.trim() ||
      r.nome.length > 42 ||
      nomes.has(r.nome.toLowerCase()) ||
      !['texto', 'link'].includes(r.tipo) ||
      typeof r.valor !== 'string' ||
      !r.valor.trim() ||
      r.valor.length > 1000
    )
      throw new ErroPainel(400, 'Regra inválida ou repetida.');
    nomes.add(r.nome.toLowerCase());
    const regra = { nome: r.nome, tipo: r.tipo, valor: r.valor, avancado: r.avancado === true, regex: '' };
    if (regra.avancado) {
      const v = r.valor;
      if (
        v.length > 180 ||
        /[()*+?|]/.test(v) ||
        /\\[1-9]/.test(v) ||
        v.replace(/\{\d{1,2}(,\d{1,2})?\}/, '').includes('{')
      )
        throw new ErroPainel(400, 'Use uma expressão simples, sem grupos ou repetições ilimitadas.');
      try {
        if (new RegExp(v, 'iu').test('')) throw Error();
      } catch {
        throw new ErroPainel(400, 'Expressão inválida.');
      }
      regra.regex = v;
    } else {
      const itens = r.valor
        .split(',')
        .map((t) => t.trim().replace(/\s+/g, ' '))
        .filter(Boolean);
      if (!itens.length) throw new ErroPainel(400, 'Informe os itens.');
      const lista = new Map(itens.map((t) => [t, t]));
      regra.valor = [...lista.values()].join(', ');
      const padroes = [...lista.values()]
        .sort((a, b) => b.length - a.length)
        .map((t) => t.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&').replace(/ /g, '\\s+'));
      const alternativas = '(?:' + padroes.join('|') + ')';
      regra.regex =
        regra.tipo === 'texto'
          ? '(?<![\\p{L}\\p{M}\\p{N}_])' + alternativas + '(?![\\p{L}\\p{M}\\p{N}_])'
          : alternativas;
    }
    return regra;
  });
  return { grupos, regras, canal: corpo.canal };
}
function avaliar(texto, politica) {
  const grupos = {};
  for (const [id, g] of Object.entries(politica.grupos))
    grupos[id] = Object.fromEntries(g.ativo ? g.itens.map((k) => [k, tipos[id][k]]) : []);
  const regras = politica.regras,
    nivel = politica.grupos.palavras.nivel;
  const achados = [];
  const guardar = (nome, m, inicio = 0) => {
    if (m[0].length && achados.length < 80) achados.push({ nome, trecho: m[0], pos: inicio + m.index });
  };
  const termos = {
    palavrao: [
      ['caralho', 'porra', 'puta', 'putas', 'foder', 'foda', 'fodas', 'fodido', 'fodida', 'buceta', 'boceta'],
      [
        'merda',
        'cacete',
        'bosta',
        'cu',
        'fudeu',
        'fuder',
        'fudido',
        'fudida',
        'fodeu',
        'putaria',
        'pqp',
        'vtnc',
        'vsf'
      ]
    ],
    ofensa: [
      [
        'filho da puta',
        'filha da puta',
        'vai tomar no cu',
        'vai se foder',
        'arrombado',
        'arrombada',
        'desgraçado',
        'desgraçada'
      ],
      ['fdp', 'filho de uma puta', 'filha de uma puta', 'babaca', 'imbecil', 'escroto', 'escrota']
    ],
    adulto: [
      ['pornografia', 'pornô', 'porno', 'hentai'],
      ['pornográfico', 'pornográfica', 'nudes', 'nsfw']
    ]
  };
  const links = [];
  const padrao =
    /(?:https?:\/\/|www\.)[^\s<>"']+|(?<![\p{L}\p{N}_@.-])(?:[\p{L}\d-]+\.)+(?:com|org|net|io|gg|app|br|pt|me|co|ly|be|dev|site|xyz|chat|tv|to|gd|link|info|edu|gov|us|eu|ai|live|cc|club|tech|online|shop|store|cloud|fun|sh|page|top|is|social|media|click|space|network|world|video|games|wiki|bio|gy)(?![\p{L}\p{N}_-])(?:[/?#][^\s<>"']*)?/giu;
  for (const m of texto.matchAll(padrao)) {
    m[0] = m[0].replace(/[.,;!?)\]}*]+$/, '');
    let url;
    try {
      url = new URL(/^https?:\/\//i.test(m[0]) ? m[0] : 'https://' + m[0]);
    } catch {
      continue;
    }
    const host = url.hostname.toLowerCase().replace(/\.$/, ''),
      caminho = url.pathname.toLowerCase();
    const dominio = (...lista) => lista.some((d) => host === d || host.endsWith('.' + d));
    const formato = (url.searchParams.get('format') || url.searchParams.get('fm') || '').toLowerCase();
    let tipo = 'site';
    if (
      dominio('discord.gg', 'fluxer.gg', 'rvlt.gg', 'stoat.gg') ||
      (dominio(
        'discord.com',
        'discordapp.com',
        'fluxer.com',
        'fluxer.app',
        'stoat.chat',
        'stoatapp.com',
        'revolt.chat'
      ) &&
        /^\/(invite|i|join)\//.test(caminho))
    )
      tipo = 'convite';
    else if (dominio('bit.ly', 'tinyurl.com', 't.co', 'is.gd', 'cutt.ly', 'rb.gy', 'ow.ly', 'buff.ly'))
      tipo = 'curto';
    else if (dominio('tenor.com', 'giphy.com', 'giphy.co', 'gph.is') || /\.gifv?$/.test(caminho)) tipo = 'gif';
    else if (/\.(png|jpe?g|jfif|avif|webp|bmp|svg|heic|tiff?|apng|jxl)$/.test(caminho)) tipo = 'imagem';
    else if (
      dominio('youtu.be', 'youtube.com', 'tiktok.com', 'vimeo.com') ||
      /\.(mp4|webm|mov|mkv|m4v)$/.test(caminho)
    )
      tipo = 'video';
    else if (formato === 'gif') tipo = 'gif';
    else if (
      /^(png|jpe?g|webp|avif)$/.test(formato) ||
      dominio('i.imgur.com', 'images.unsplash.com', 'i.redd.it') ||
      (dominio('pbs.twimg.com') && caminho.startsWith('/media/'))
    )
      tipo = 'imagem';
    links.push(m);
    if (grupos?.links[tipo]) guardar(grupos.links[tipo], m);
  }
  const normalizar = (t) => {
    let v = t.toLowerCase().normalize('NFC');
    if (nivel === 2)
      v = v
        .replace(/[013457]/g, (c) => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' })[c])
        .replace(/([a-záéíóúãõç])\1+/gu, '$1');
    return v;
  };
  const tokens = [...texto.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)].filter(
    (t) => !links.some((l) => t.index >= l.index && t.index < l.index + l[0].length)
  );
  const { escolhaDaEquipe, tamanhosDaEquipe } = require('./palavras');
  if (grupos.palavras.palavrao) {
    for (const tamanho of tamanhosDaEquipe()) {
      for (const [i, t] of tokens.entries()) {
        const fim = tokens[i + tamanho - 1];
        if (!fim) break;
        const trecho = texto.slice(t.index, fim.index + fim[0].length);
        if (escolhaDaEquipe(trecho) === 'proibida') guardar('Filtro global', { 0: trecho, index: t.index });
      }
    }
  }
  for (const [chave, nome] of Object.entries(grupos?.palavras || {})) {
    const lista = termos[chave]
      .slice(0, nivel + 1)
      .flat()
      .map((t) => normalizar(t).split(' '));
    for (const [i, t] of tokens.entries()) {
      const palavra = normalizar(t[0]);
      for (const frase of lista) {
        if (frase[0] !== palavra) continue;
        const fim = tokens[i + frase.length - 1];
        if (!fim || !frase.every((v, j) => normalizar(tokens[i + j][0]) === v)) continue;
        const trecho = texto.slice(t.index, fim.index + fim[0].length);
        if (frase.length > 1 && !/^[\p{L}\p{M}\p{N}\s]+$/u.test(trecho)) continue;
        if (escolhaDaEquipe(trecho) === 'liberada') continue;
        guardar(nome, { 0: trecho, index: t.index });
        break;
      }
    }
  }
  for (const r of regras) {
    const re = new RegExp(r.regex, 'giu');
    re.lastIndex = 0;
    if (r.tipo === 'link') {
      for (const link of links) for (const m of link[0].matchAll(re)) guardar(r.nome, m, link.index);
    } else for (const m of texto.matchAll(re)) guardar(r.nome, m);
  }
  return achados.sort((a, b) => a.pos - b.pos || b.trecho.length - a.trecho.length);
}
async function registrar(f, escopo, texto, achados, origem, sentido) {
  const hoje = new Date();
  await Registro.create({
    escopo,
    texto: texto.slice(0, 4000),
    achados: achados.slice(0, 20),
    origem,
    sentido,
    canal: f.canal,
    em: hoje
  });
  if (!f.canal || !f.destino) return;
  const { plataforma, guildId } = f.destino;
  const { canalPainel } = require('../call/presenca');
  const canal = await canalPainel({ plataforma, guildId, painelId: f.canal, canalId: '' });
  const content =
    '**Mensagem bloqueada** · ' + achados[0].nome + ' · ' + sentido + '\n' + origem + '\n' + texto.slice(0, 800);
  await canal.send({ content: content.replace(/@/g, '＠'), allowedMentions: { parse: [] } });
}
function detectar(analise, cfg, contexto = null) {
  const p = padrao(cfg);
  if (!p.grupos.palavras.ativo && !p.grupos.links.ativo && !p.regras.length) return null;
  const chave = JSON.stringify([p.grupos, p.regras]);
  const texto = String(analise.texto || '');
  const achados = analise.cache?.get(chave) || avaliar(texto, p);
  analise.cache?.set(chave, achados);
  if (!achados.length) return null;
  if (contexto)
    registrar(cfg.filtros || {}, contexto.escopo, texto, achados, contexto.origem, contexto.sentido).catch(() =>
      log.warn('FILTRO', 'Falha ao registrar bloqueio ou enviar aviso.')
    );
  return Object.values(tipos.links).includes(achados[0].nome)
    ? 'links não são permitidos neste servidor'
    : 'sua mensagem contém uma palavra proibida';
}

function filtrarPonte(analise, ponte, guildId, origem, sentido) {
  const local = ponte.participantes.find((p) => p.guildId === guildId);
  const contexto = { origem, sentido, escopo: 'ponte/' + ponte.codigo };
  if (sentido === 'saida') {
    const motivo = detectar(analise, ponte, contexto);
    if (motivo) return motivo;
  }
  return local && detectar(analise, local, { ...contexto, escopo: contexto.escopo + '/' + guildId });
}
module.exports = { padrao, validar, avaliar, detectar, filtrarPonte };
