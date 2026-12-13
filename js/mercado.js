"use strict";

/* ============================================================
   Mercado — lo que dicen las casas de apuestas, en goles esperados

   Las cuotas de 1X2 y de más/menos de 2,5 encierran una opinión muy
   afinada sobre el partido: medido con football-data sobre 21.000
   partidos, la casa sola tiene mejor Brier en el 1X2 que cualquier
   modelo de forma (app Android, 16-11-2026). Aquí esa opinión se
   traduce a las MISMAS dos tasas de gol que usa el resto de la web,
   para que todos los mercados de goles (1X2, líneas, ambos marcan,
   primera parte, descanso) se muevan juntos y no se contradigan.

   Descomposición: el total T = λL + λV y el dominio r = ln(λL / λV).
   El total sale del más/menos (o del modelo si no hay); el dominio,
   del 1X2. Se mezclan con el modelo por separado porque la casa
   acierta mucho más el dominio que el total.

   Módulo puro: sin red ni DOM.
   ============================================================ */
const Mercado = {
  /** Cuota americana de ESPN (DraftKings) a decimal. */
  decimalDesdeAmericana(valor) {
    const n = Number(valor);
    if (!Number.isFinite(n) || n === 0) return null;
    return n > 0 ? 1 + n / 100 : 1 + 100 / -n;
  },

  /** Probabilidades sin margen, repartiendo el margen en proporción. */
  sinMargen(cuotas) {
    if (!Array.isArray(cuotas) || !cuotas.every((c) => Number.isFinite(c) && c > 1)) return null;
    const inversas = cuotas.map((c) => 1 / c);
    const suma = inversas.reduce((t, v) => t + v, 0);
    return inversas.map((v) => v / suma);
  },

  /** Margen de la casa en tanto por uno (0,05 = 5 %). */
  margen(cuotas) {
    if (!Array.isArray(cuotas) || !cuotas.every((c) => Number.isFinite(c) && c > 1)) return null;
    return cuotas.reduce((t, c) => t + 1 / c, 0) - 1;
  },

  /** Las cuotas de un partido en una forma única, venga de football-data
      (`cu` del JSON exportado) o de la agenda de ESPN. `momento` elige entre
      cierre (c), apertura (a) o Pinnacle (p) en las históricas. */
  normalizar(cuotas, momento = "c") {
    if (!cuotas) return null;
    if (cuotas.x12 || cuotas.ou) return cuotas; // ya normalizadas
    const x12 = cuotas[momento] || cuotas.c || cuotas.a || null;
    const ou = cuotas[{ c: "o", a: "oa", p: "op" }[momento]] || cuotas.o || cuotas.oa || null;
    if (!x12 && !ou) return null;
    return {
      x12: x12 ? x12.slice(0, 3) : null,
      ou: ou ? { linea: 2.5, mas: ou[0], menos: ou[1] } : null,
      fuente: "football-data",
    };
  },

  /** Probabilidad de que un Poisson de media `t` supere `linea`. Las líneas
      enteras o asiáticas (2, 2,25, 2,75) se aproximan al medio más cercano. */
  _sobre(t, linea) {
    const corte = Math.floor(linea + 1e-9); // supera 2,5 = 3 o más
    let p = Math.exp(-t), acumulada = 0;
    for (let k = 0; k <= corte; k++) {
      if (k > 0) p *= t / k;
      acumulada += p;
    }
    return 1 - acumulada;
  },

  /** Total de goles que hace que P(total > línea) valga `objetivo`. */
  totalDesdeMas(objetivo, linea = 2.5) {
    if (!Number.isFinite(objetivo) || objetivo <= 0.01 || objetivo >= 0.99) return null;
    let bajo = 0.2, alto = 8;
    for (let i = 0; i < 40; i++) {
      const medio = (bajo + alto) / 2;
      if (this._sobre(medio, linea) < objetivo) bajo = medio; else alto = medio;
    }
    return (bajo + alto) / 2;
  },

  /** Diferencia P(gana local) − P(gana visitante) con dos Poisson. */
  _diferencia(lambdaL, lambdaV, maximo = 10) {
    const a = [Math.exp(-lambdaL)];
    const b = [Math.exp(-lambdaV)];
    for (let k = 1; k <= maximo; k++) { a.push(a[k - 1] * lambdaL / k); b.push(b[k - 1] * lambdaV / k); }
    let local = 0, visita = 0;
    for (let i = 0; i <= maximo; i++) {
      for (let j = 0; j <= maximo; j++) {
        if (i > j) local += a[i] * b[j];
        else if (i < j) visita += a[i] * b[j];
      }
    }
    return local - visita;
  },

  /** Dominio r = ln(λL/λV) que, con un total dado, reproduce la diferencia
      entre local y visitante que marca el 1X2 de la casa. */
  dominioDesde1x2(probabilidades, total) {
    if (!probabilidades || !Number.isFinite(total)) return null;
    const objetivo = probabilidades[0] - probabilidades[2];
    let bajo = -4, alto = 4;
    for (let i = 0; i < 30; i++) {
      const medio = (bajo + alto) / 2;
      const l = total / (1 + Math.exp(-medio));
      if (this._diferencia(l, total - l) < objetivo) bajo = medio; else alto = medio;
    }
    return (bajo + alto) / 2;
  },

  /** Lo que la casa espera del partido: total, dominio y probabilidades
      sin margen. `totalModelo` se usa cuando no hay más/menos. */
  lectura(cuotas, totalModelo = null) {
    const c = this.normalizar(cuotas);
    if (!c) return null;
    const x12 = c.x12 ? this.sinMargen(c.x12) : null;
    const ou = c.ou ? this.sinMargen([c.ou.mas, c.ou.menos]) : null;
    const total = ou ? this.totalDesdeMas(ou[0], c.ou.linea) : null;
    const totalUsado = total ?? totalModelo;
    const dominio = x12 && Number.isFinite(totalUsado) ? this.dominioDesde1x2(x12, totalUsado) : null;
    if (total === null && dominio === null) return null;
    return {
      x12, mas: ou ? ou[0] : null, linea: c.ou?.linea ?? null,
      total, dominio, cuotas: c,
      margen1x2: c.x12 ? this.margen(c.x12) : null,
    };
  },

  /** Mezcla las dos tasas del modelo con las de la casa. `pesoDominio` y
      `pesoTotal` en 0..1: 0 = sólo modelo, 1 = sólo casa. Devuelve las tasas
      nuevas y la parte del dominio que movió la casa (para arrastrar a los
      córners y los tiros, que también dependen de quién domina). */
  mezclar(lambdaL, lambdaV, lectura, { pesoDominio = 0, pesoTotal = 0 } = {}) {
    if (!lectura || !(lambdaL > 0) || !(lambdaV > 0)) return null;
    const totalModelo = lambdaL + lambdaV;
    const dominioModelo = Math.log(lambdaL / lambdaV);
    const total = Number.isFinite(lectura.total) && pesoTotal > 0
      ? Math.exp((1 - pesoTotal) * Math.log(totalModelo) + pesoTotal * Math.log(lectura.total))
      : totalModelo;
    // El dominio de la casa se recalcula con el total ya mezclado: con otro
    // total, la misma diferencia de 1X2 pide otro reparto.
    const dominioCasa = lectura.x12 ? this.dominioDesde1x2(lectura.x12, total) : null;
    const dominio = Number.isFinite(dominioCasa) && pesoDominio > 0
      ? (1 - pesoDominio) * dominioModelo + pesoDominio * dominioCasa
      : dominioModelo;
    const local = total / (1 + Math.exp(-dominio));
    return {
      golesLocal: local, golesVisitante: total - local,
      desplazamientoDominio: dominio - dominioModelo,
      dominioCasa, totalCasa: lectura.total,
    };
  },
};

Mercado.UMBRAL_DISCREPANCIA = 8;

/** Lo que la casa dice de una opción concreta del catálogo, si publica ese
    mercado: su probabilidad sin margen, su cuota, lo que daba el modelo solo
    (antes de mezclarse con ella) y si coinciden. Auditado en la app Android
    (17-10-2026 y 10-11-2026): los picks en los que el modelo veía 10+ puntos
    más que la casa perdían; los que coincidían ganaban. Por eso se enseña
    «la casa no lo ve» en vez de un valor esperado, que invita a lo contrario. */
Mercado.lecturaDeOpcion = function lecturaDeOpcion(clave, proyeccion) {
  const mercado = proyeccion?.mercado;
  if (!mercado || typeof Logica === "undefined") return null;
  const solo = Logica.mercadosPoisson(mercado.golesModeloLocal, mercado.golesModeloVisitante);
  const x12 = { victoriaLocal: 0, empate: 1, victoriaVisitante: 2 }[clave];
  let casa = null, cuota = null, modelo = null;
  if (x12 !== undefined && mercado.x12) {
    casa = mercado.x12[x12] * 100;
    cuota = mercado.cuotas?.x12?.[x12] ?? null;
    modelo = [solo.victoriaA, solo.empate, solo.victoriaB][x12];
  } else {
    const partes = Logica.partirClave(clave);
    if (partes?.familia === "goles" && Number.isFinite(mercado.mas) && Math.abs(partes.linea - mercado.linea) < 1e-9) {
      const mas = partes.direccion === "+";
      casa = (mas ? mercado.mas : 1 - mercado.mas) * 100;
      cuota = mas ? mercado.cuotas?.ou?.mas : mercado.cuotas?.ou?.menos;
      const sobre = Logica.probabilidadSobre(solo.totales, partes.linea);
      modelo = mas ? sobre : 100 - sobre;
    }
  }
  if (casa === null) return null;
  return {
    casa, cuota, modelo,
    diferencia: modelo - casa,
    coincide: modelo - casa < this.UMBRAL_DISCREPANCIA,
  };
};

if (typeof module !== "undefined" && module.exports) module.exports = { Mercado };
