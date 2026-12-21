function energia(pcm) {
  let soma = 0;
  for (const x of pcm) soma += x * x;
  return soma / pcm.length;
}

class HistoricoMusical {
  dados = new Int16Array(6 * 960);
  total = 0;
  saldo = 0;
  anterior = null;

  limpar() {
    this.total = 0;
    this.saldo = 0;
    this.anterior = null;
  }

  ajustar(pcm, intervalo, agora) {
    if (this.anterior != null) {
      this.saldo += Math.round((agora - this.anterior) * 48) - pcm.length;
      this.saldo = Math.max(-24000, Math.min(24000, this.saldo));
    }
    this.anterior = agora;
    if (intervalo <= 0 || intervalo > 2880 || this.saldo < 5760 || this.total < 1920) {
      this.guardar(pcm);
      return pcm;
    }
    const alvo = Math.round(Math.min(2880, intervalo + (this.saldo - 7680) / 4));
    const janela = Math.min(pcm.length, 720);
    const inicio = this.dados.length - pcm.length;
    this.guardar(pcm);
    let melhor = 0;
    let custo = Infinity;
    const limite = Math.min(alvo + 480, this.total - pcm.length);
    for (let atraso = Math.max(120, alvo - 480); atraso <= limite; atraso++) {
      let erro = 0;
      for (let i = 0; i < janela && erro < custo; i += 8) {
        const d = pcm[i] - this.dados[inicio - atraso + i];
        erro += d * d;
      }
      if (erro < custo || (erro === custo && Math.abs(atraso - alvo) < Math.abs(melhor - alvo))) {
        melhor = atraso;
        custo = erro;
      }
    }
    const saida = this.dados.slice(inicio - melhor);
    for (let i = 0; i < janela; i++) {
      const peso = 0.5 - 0.5 * Math.cos(Math.PI * i / janela);
      saida[i] = pcm[i] * (1 - peso) + saida[i] * peso;
    }
    this.saldo -= melhor;
    return saida;
  }

  guardar(pcm) {
    const fim = this.dados.length - pcm.length;
    this.dados.copyWithin(0, pcm.length);
    this.dados.set(pcm, fim);
    this.total = Math.min(this.total + pcm.length, this.dados.length);
  }

  reparar(plc, depois) {
    const h = this.dados;
    const fim = h.length;
    const n = plc.length;
    if (this.total < 960 || depois.length < 480 || n < 480) return;
    const alvo = Math.min(energia(h.subarray(fim - 960)), energia(depois.subarray(360)));
    const atual = energia(plc);
    if (atual > alvo * 0.75 || alvo < 10000) return;
    let melhor = -1;
    let custo = alvo * 120 * 0.65;
    for (let pos = fim - n - 480; pos >= fim - this.total + 360; pos -= 2) {
      let erro = 0;
      for (let j = 0; j < 360 && erro < custo; j += 6) {
        const d = h[pos - 360 + j] - h[fim - 360 + j];
        const e = h[pos + n + 120 + j] - depois[j + 120];
        erro += d * d + e * e;
      }
      if (erro < custo) {
        melhor = pos;
        custo = erro;
      }
    }
    if (melhor !== -1) {
      const rampa = Math.min(n, 240);
      for (let i = 0; i < n; i++) {
        const peso = Math.min(1, i / rampa);
        plc[i] += peso * (h[melhor + i] - plc[i]);
      }
      for (let i = 0; i < 480; i++) depois[i] += (1 - i / 480) * (h[melhor + n + i] - depois[i]);
      return;
    }
    const ganho = Math.min(2.2, Math.sqrt(alvo / (atual + 1)));
    for (let i = 0; i < n; i++) {
      const peso = Math.min(1, i / 160, (n - i) / 160);
      plc[i] = Math.min(32000, Math.max(-32000, plc[i] * (1 + (ganho - 1) * peso)));
    }
  }
}

function quadroPerdido(amostras) {
  const unidades = amostras / 120;
  if (unidades % 8 === 0) return Buffer.from([0xfb, unidades / 8]);
  if (unidades % 4 === 0) return Buffer.from([0xf3, unidades / 4]);
  if (unidades % 2 === 0) return Buffer.from([0xeb, unidades / 2]);
  return Buffer.from([0xe3, unidades]);
}

module.exports = { HistoricoMusical, quadroPerdido };
