const autorPadrao = '[$badge] [$plataform] $nickname ($username)';
const corpoPadrao = '$message\n$servername · $profile{Ver perfil}';
const variavel = /\$([a-zA-Z0-9_]+)(?:\{([^{}\n]*)\})?/g;

function erroFormato(autor, corpo, ponte = false) {
  if (typeof autor !== 'string' || typeof corpo !== 'string') return 'Preencha o autor e a mensagem.';
  if (autor.length > 80 || corpo.length > 300 || corpo.split('\n').length > 6) {
    return 'Use até 80 caracteres no autor e 300 em até 6 linhas na mensagem.';
  }
  for (const [i, campo] of [autor, corpo].entries()) {
    const vistas = new Set();
    for (const [trecho, nome, texto] of campo.matchAll(variavel)) {
      if (!(ponte && nome === 'role') && !['badge', 'plataform', 'platform', 'nickname', 'username', 'message', 'servername', 'profile'].includes(nome)) {
        return 'Função desconhecida. Confira $' + nome + ' na wiki.';
      }
      const chave = nome === 'platform' ? 'plataform' : nome;
      if (vistas.has(chave)) return 'Use $' + nome + ' só uma vez por campo.';
      vistas.add(chave);
      if (!i && ['message', 'profile', 'servername'].includes(nome)) return 'Mova ' + trecho + ' para a mensagem.';
      if (nome === 'profile') {
        if (!texto?.trim() || texto.length > 40 || !/^[\p{L}\p{M}\d !?·-]+$/u.test(texto)) return 'Use $profile{Ver perfil} com até 40 caracteres de texto simples.';
      } else if (texto !== undefined) return 'Retire as chaves de $' + nome + '.';
    }
    const literal = campo.replace(variavel, '');
    if (/[$}{]/.test(literal)) return 'Verifique os cifrões e as chaves. Só $profile aceita chaves.';
    if (!i && (!/^[ [\]()·•:—–/-]*$/.test(literal) || literal.length > 16)) return 'No autor, use só funções e até 16 caracteres de separação.';
    const abertos = [];
    for (const sinal of literal) {
      if (sinal === '(' || sinal === '[') abertos.push(sinal);
      if ((sinal === ')' && abertos.pop() !== '(') || (sinal === ']' && abertos.pop() !== '[')) {
        return 'Confira a ordem dos parênteses e colchetes.';
      }
    }
    if (abertos.length) return 'Feche os parênteses e colchetes do formato.';
    if (i && (/[\p{C}<>@`*_|~\\]|https?:|www\.|\]\s*\(/iu.test(literal.replace(/\n/g, '')))) return 'Use texto simples, sem links ou menções. Para links, use $profile{Ver perfil}.';
    for (const nome of i ? ['message'] : ponte ? ['nickname'] : ['badge', 'nickname']) {
      if (!vistas.has(nome)) return 'Inclua $' + nome + (i ? ' na mensagem.' : ' no autor.');
    }
  }
  return '';
}

function preencherFormato(modelo, dados, perfil) {
  return modelo.split('\n').map(linha => {
    const partes = linha.split(' · ').map(parte => parte
      .replace(/\[ *\$role *\]|\( *\$role *\)/g, m => dados.role ? m : '')
      .replace(/\[ *(\$badge|\$plata?form) *\]|\( *(\$badge|\$plata?form) *\)/g,
        (trecho, a, b) => dados[(a || b) === '$badge' ? 'badge' : 'plataform'] ? trecho : '')
      .replace(variavel, (_, nome, texto) => nome === 'profile' ? perfil(texto.trim()) : dados[nome === 'platform' ? 'plataform' : nome] || '').trim());
    return partes.filter(Boolean).join(' · ');
  }).filter(Boolean).join('\n');
}

function modeloSalvo(layout) {
  if (layout?.autor && layout.corpo) {
    if (typeof layout.autor !== 'string' || layout.autor.includes('$nickname')) return layout;
    return { ...layout, autor: layout.autor.replace(/\$username\b/, '$nickname') };
  }
  if (!layout?.ordem) return { autor: autorPadrao, corpo: corpoPadrao };
  const campos = { servidor: '$servername', perfil: '$profile{Ver perfil}', plataforma: '$plataform', texto: layout.texto || '' };
  const i = layout.ordem.indexOf('mensagem');
  const linha = lista => lista.map(c => campos[c]).filter(Boolean).join(' · ');
  return { autor: autorPadrao, corpo: [linha(layout.ordem.slice(0, i)), '$message', linha(layout.ordem.slice(i + 1))].filter(Boolean).join('\n') };
}

if (typeof module !== 'undefined') module.exports = { autorPadrao, erroFormato, preencherFormato, modeloSalvo };
