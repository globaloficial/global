const AMOSTRAS = 960;
const PICO = 31000;
const RESERVA_MUSICA = 100;

function prolongar(pcm) {
  const inicio = 480;
  const janela = 240;
  let deslocamento = 240;
  let menor = Infinity;
  for (let atraso = 240; atraso <= inicio; atraso++) {
    let erro = 0;
    for (let i = inicio; i < inicio + janela && erro < menor; i += 4) {
      const diferenca = pcm[i] - pcm[i - atraso];
      erro += diferenca * diferenca;
    }
    if (erro < menor) {
      menor = erro;
      deslocamento = atraso;
    }
  }
  const saida = new Int16Array(pcm.length + deslocamento);
  saida.set(pcm.subarray(0, inicio));
  for (let i = 0; i < janela; i++) {
    const peso = i / janela;
    saida[inicio + i] = pcm[inicio + i] * (1 - peso) + pcm[inicio + i - deslocamento] * peso;
  }
  saida.set(pcm.subarray(inicio + janela - deslocamento), inicio + janela);
  return saida;
}

class Fonte {
  fila = [];
  parcial = new Int16Array(AMOSTRAS);
  pos = 0;
  ultimo = 0;
  faltas = 0;
  iniciou = false;
  cauda = 0;
  reservaBaixa = 0;
  ajuste = 0;
  estendidas = 0;
  descartados = 0;
  interrupcoes = 0;

  constructor(origem, usuario, bot, espera) {
    this.origem = origem;
    this.usuario = usuario;
    this.bot = bot;
    this.reserva = bot && espera ? RESERVA_MUSICA : espera;
    this.espera = this.reserva;
    this.limite = Math.max(6, espera * 3, this.reserva * 2 + 2);
  }

  receber(pcm) {
    const deficit = this.reserva * 0.7 - this.fila.length;
    if (this.bot && !this.espera && deficit > 0 && pcm.length === AMOSTRAS) {
      this.reservaBaixa++;
      if (this.reservaBaixa >= 60) this.ajuste += Math.min(240, deficit * 10);
      if (this.ajuste >= 240) {
        pcm = prolongar(pcm);
        const extras = pcm.length - AMOSTRAS;
        this.ajuste -= extras;
        this.estendidas += extras;
      }
    } else {
      this.reservaBaixa = 0;
      this.ajuste = 0;
    }
    let i = 0;
    while (i < pcm.length) {
      const n = Math.min(AMOSTRAS - this.pos, pcm.length - i);
      this.parcial.set(pcm.subarray(i, i + n), this.pos);
      i += n;
      this.pos += n;
      if (this.pos === AMOSTRAS) {
        if (this.fila.length >= this.limite) {
          this.fila.shift();
          this.descartados++;
        }
        this.fila.push(this.parcial);
        this.parcial = new Int16Array(AMOSTRAS);
        this.pos = 0;
      }
    }
  }

  ler(agora) {
    if (!this.fila.length) {
      if (!this.iniciou) return null;
      this.faltas++;
      if (this.faltas === 5) {
        this.espera = this.reserva;
        this.pos = 0;
      }
      if (this.faltas !== 1 || !this.cauda || !this.reserva) return null;
      const fim = new Int16Array(AMOSTRAS);
      for (let i = 0; i < 240; i++) fim[i] = this.cauda * (1 - i / 240);
      return fim;
    }
    if (this.espera > 0) {
      this.espera--;
      return null;
    }
    this.iniciou = true;
    const pcm = this.fila.shift();
    if (this.faltas && this.reserva) {
      if (this.faltas < 100) this.interrupcoes++;
      for (let i = 0; i < 120; i++) pcm[i] *= i / 120;
    }
    this.faltas = 0;
    this.cauda = pcm[AMOSTRAS - 1];
    let pico = 0;
    for (let i = 0; i < pcm.length && pico <= 110; i++) pico = Math.max(pico, Math.abs(pcm[i]));
    if (pico > 110) this.ultimo = agora;
    return pico ? pcm : null;
  }
}

class Saida {
  soma = new Float32Array(AMOSTRAS);
  ganho = 1;
  ultima = 0;
  musica = false;

  misturar(entradas, destino, agora) {
    const soma = this.soma;
    soma.fill(0);
    this.musica = false;
    let recebeu = false;
    for (const e of entradas) {
      if (e.origem === destino) continue;
      recebeu = true;
      if (e.bot && e.ganho > 0) this.musica = true;
      for (let i = 0; i < AMOSTRAS; i++) soma[i] += e.pcm[i] * e.ganho;
    }
    if (recebeu) this.ultima = agora;
    else if (!this.ultima || agora - this.ultima > 200) return null;

    let pico = 0;
    for (let i = 0; i < AMOSTRAS; i++) pico = Math.max(pico, Math.abs(soma[i]));
    const alvo = pico > PICO ? PICO / pico : 1;
    const inicio = Math.min(this.ganho, alvo);
    this.ganho = inicio + (alvo - inicio) * 0.12;
    const passo = (this.ganho - inicio) / AMOSTRAS;
    const pcm = new Int16Array(AMOSTRAS);
    for (let i = 0; i < AMOSTRAS; i++) pcm[i] = Math.round(soma[i] * (inicio + passo * i));
    return pcm;
  }
}

class Mixer {
  fontes = new Map();
  destinos = new Map();
  saidas = new Map();

  constructor(espera = 4) {
    this.espera = espera;
  }

  configurar(canais, volume, musica) {
    this.destinos.clear();
    for (const { chave, usuarios } of canais) {
      const entradas = new Map();
      for (const { id, bot } of usuarios) entradas.set(id, { bot: !!bot, ganho: (bot ? musica : volume) / 100 });
      this.destinos.set(chave, entradas);
    }
    for (const [id, fonte] of this.fontes) {
      const entrada = this.destinos.get(fonte.origem)?.get(fonte.usuario);
      if (!entrada || entrada.bot !== fonte.bot) this.fontes.delete(id);
    }
    for (const chave of this.saidas.keys()) if (!this.destinos.has(chave)) this.saidas.delete(chave);
  }

  permite(origem, usuario) {
    return this.destinos.get(origem)?.has(usuario) || false;
  }

  receber(origem, usuario, pcm) {
    const entrada = this.destinos.get(origem)?.get(usuario);
    if (!entrada) return;
    const id = origem + '/' + usuario;
    let fonte = this.fontes.get(id);
    if (!fonte) {
      fonte = new Fonte(origem, usuario, entrada.bot, this.espera);
      this.fontes.set(id, fonte);
    }
    fonte.receber(pcm);
  }

  ciclo(agora, enviar, silenciar = null) {
    const entradas = [];
    const falando = [];
    for (const [id, f] of this.fontes) {
      const pcm = f.ler(agora);
      if (pcm) entradas.push({ origem: f.origem, bot: f.bot, ganho: this.destinos.get(f.origem).get(f.usuario).ganho, pcm });
      if (f.ultimo && agora - f.ultimo < 450) falando.push(id);
    }
    for (const destino of this.destinos.keys()) {
      let saida = this.saidas.get(destino);
      if (!saida) {
        if (!entradas.some(e => e.origem !== destino)) continue;
        saida = new Saida();
        this.saidas.set(destino, saida);
      }
      const pcm = saida.misturar(entradas, destino, agora);
      if (pcm) enviar(destino, pcm, saida.musica);
      else {
        this.saidas.delete(destino);
        silenciar?.(destino);
      }
    }
    return falando;
  }
}

module.exports = { Mixer, AMOSTRAS };
