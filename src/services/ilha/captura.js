const { createCanvas } = require('@napi-rs/canvas');
const bloco = 294912;
const valido = (id) => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id);
function receber(s, f) {
  const { w, h, indice, ref, parte } = f || {};
  if (!s.ativa || !s.autor || s.fotos >= 10) return { erro: 'Verifique o perfil e o limite de fotos' };
  if (
    !valido(ref) ||
    ![w, h, indice].every(Number.isSafeInteger) ||
    w <= 0 ||
    h <= 0 ||
    w > 4096 ||
    h > 4096 ||
    w * h > 4194304
  )
    return { erro: 'Dimensões da captura inválidas' };
  const total = w * h * 4;
  if (indice < 0 || indice >= Math.ceil(total / bloco)) return { erro: 'Parte fora da captura' };
  const bytes = Math.min(bloco, total - indice * bloco);
  if (
    typeof parte !== 'string' ||
    parte.length !== 4 * Math.ceil(bytes / 3) ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(parte)
  )
    return { erro: 'Parte corrompida' };
  const raw = Buffer.from(parte, 'base64');
  if (raw.length !== bytes) return { erro: 'Parte incompleta' };
  if (indice === 0 && s.transferencia?.ref !== ref)
    s.transferencia = { ref, w, h, partes: [], ate: Date.now() + 180000 };
  const t = s.transferencia;
  if (!t || t.ref !== ref || t.w !== w || t.h !== h || indice > t.partes.length || Date.now() > t.ate)
    return { erro: 'Anexe a foto novamente' };
  if (indice === t.partes.length) t.partes.push(raw);
  else if (!t.partes[indice].equals(raw)) return { erro: 'Conflito entre capturas' };
  return { recebida: indice };
}
async function concluir(s, ref) {
  const t = s.transferencia;
  if (
    !t ||
    !valido(ref) ||
    ref !== t.ref ||
    Date.now() > t.ate ||
    t.partes.length !== Math.ceil((t.w * t.h * 4) / bloco)
  )
    throw Error('Transferência incompleta');
  const canvas = createCanvas(t.w, t.h);
  const ctx = canvas.getContext('2d'),
    img = ctx.createImageData(t.w, t.h);
  t.partes.forEach((p, i) => img.data.set(p, i * bloco));
  ctx.putImageData(img, 0, 0);
  const png = await canvas.encode('png');
  s.transferencia = null;
  return png;
}
module.exports = { receber, concluir, bloco };
