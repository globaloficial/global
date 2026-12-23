const { nomeServidor } = require('../chat/midia');
const { ErroPainel } = require('./erros');
const { autorPadrao, erroFormato, preencherFormato, modeloSalvo } = require('./linguagem');

function validarLayout(valor) {
  if (!valor || typeof valor !== 'object' || !('embed' in valor || 'webhook' in valor)) return validarModelo(valor);
  const webhook = validarModelo(valor.webhook ?? null);
  const embed = validarModelo(valor.embed ?? null);
  if (embed) {
    for (const campo of ['avatar', 'servidor', 'icone', 'perfil']) {
      if (typeof valor.embed[campo] !== 'boolean') throw new ErroPainel(400, 'Confira as opções da embed.');
      embed[campo] = valor.embed[campo];
    }
  }
  return embed || webhook ? { embed, webhook } : null;
}

function layoutPorModo(layout, modo) {
  if (!layout || !('embed' in layout || 'webhook' in layout)) return layout;
  return layout[modo] || null;
}

function validarModelo(valor) {
  if (valor === null) return null;
  const erro = erroFormato(valor?.autor, valor?.corpo);
  if (erro) throw new ErroPainel(400, erro);
  return { autor: valor.autor.trim(), corpo: valor.corpo.trim() };
}

function identidade(info) {
  const limpar = v => String(v || '').replace(/[\p{C}[\]<>]/gu, '').trim();
  return {
    badge: info.rotuloBadge || '',
    plataform: info.rotuloOrigem,
    username: limpar(info.username) || 'Usuário',
    nickname: limpar(info.nickname) || limpar(info.username) || 'Usuário'
  };
}

function nomeAutor(info, limite = 256) {
  const modelo = info.modeloAutor || autorPadrao;
  const dados = identidade(info);
  const montar = () => preencherFormato(modelo, dados, () => '').replace(/ +/g, ' ');
  for (const chave of ['nickname', 'username', 'plataform', 'badge']) {
    const excesso = montar().length - limite;
    if (excesso <= 0) break;
    if (!modelo.includes('$' + chave) && !(chave === 'plataform' && modelo.includes('$platform'))) continue;
    const valor = String(dados[chave] || '');
    if (valor.length > 1) dados[chave] = valor.slice(0, Math.max(1, valor.length - excesso - 1)).replace(/[\uD800-\uDBFF]$/, '') + '…';
  }
  return montar().slice(0, limite).replace(/[\uD800-\uDBFF]$/, '');
}

function tituloEmbed(info, limite = 256) {
  const tag = String(info.discriminator || '');
  if (!/^[0-9]{4}$/.test(tag) || tag === '0000' || !info.username || info.username.endsWith('#' + tag)) {
    return nomeAutor(info, limite);
  }
  return nomeAutor({ ...info, username: info.username + '#' + tag }, limite);
}

function formatar(layout, origem, conteudo, destino) {
  const local = destino && origem.plataforma === destino;
  const info = local ? { ...origem, rotuloOrigem: null } : origem;
  if (local) info.authorText = nomeAutor(info);
  if (!layout) return { info, conteudo };
  const { autor, corpo } = modeloSalvo(layout);
  if (erroFormato(autor, corpo)) return { info, conteudo };
  const limpar = v => String(v || '').replace(/[@<>`*_[\]~|\\\p{C}]/gu, ' ');
  const dados = { ...identidade(info), servername: info.ocultarServidor || layout.servidor === false ? '' : nomeServidor(info.nomeServidor) };
  const perfil = layout.perfil !== false && !info.ocultarPerfil && info.perfilUrl && !(destino === 'discord' && info.plataforma === 'discord');
  const valores = Object.fromEntries(Object.entries(dados).map(([k, v]) => [k, limpar(v)]));
  const modelo = preencherFormato(corpo, { ...valores, message: '\0' }, texto => perfil ? '[' + texto + '](<' + info.perfilUrl + '>)' : '');
  const limite = 1851 - modelo.length;
  const texto = conteudo || '';
  if ('avatar' in layout) {
    return {
      info: {
        ...info, modeloAutor: autor,
        avatarUrl: layout.avatar ? info.avatarUrl : null,
        iconeServidor: layout.icone ? info.iconeServidor : null,
        ocultarServidor: info.ocultarServidor || !layout.servidor,
        ocultarPerfil: info.ocultarPerfil || !layout.perfil
      },
      conteudo: modelo.replace('\0', () => texto).trim()
    };
  }
  const personalizado = { ...info, modeloAutor: autor, ocultarServidor: true, ocultarPerfil: true, perfilIndisponivel: false };
  return {
    info: { ...personalizado, authorText: nomeAutor(personalizado) },
    conteudo: modelo.replace('\0', () => texto.length > limite ? texto.slice(0, limite - 1) + '…' : texto).trim()
  };
}

module.exports = { validarLayout, layoutPorModo, formatar, nomeAutor, tituloEmbed };
