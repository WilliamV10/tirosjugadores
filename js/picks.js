"use strict";

/* ============================================================
   Picks — seguimiento de señales guardadas (como la app Android)

   Cada pick guarda lo que el modelo prometía al guardarlo (probabilidad,
   media de la liga, cuota de la casa si la había) y se resuelve solo
   cuando el partido termina: primero con los JSON publicados y, si el
   partido aún no está exportado, con el marcador de ESPN de su liga.

   Es la única medida real del modelo: el backtest dice cómo habría ido,
   los picks dicen cómo va. Viven en localStorage de este navegador; se
   pueden exportar e importar en JSON para no perderlos.
   ============================================================ */
const Picks = {
  CLAVE: "matchdata.picks.v1",

  todos() {
    try {
      const lista = JSON.parse(localStorage.getItem(this.CLAVE) || "[]");
      return Array.isArray(lista) ? lista : [];
    } catch {
      return [];
    }
  },

  _escribir(lista) {
    try {
      localStorage.setItem(this.CLAVE, JSON.stringify(lista));
      return true;
    } catch {
      return false;
    }
  },

  idDe(eventId, clave) {
    return `${eventId}|${clave}`;
  },

  esta(eventId, clave) {
    const id = this.idDe(eventId, clave);
    return this.todos().some((p) => p.id === id);
  },

  /** La cuota de la casa del lado elegido, si la casa publica ese mercado. */
  cuotaDeCasa(clave, cuotas) {
    if (!cuotas) return null;
    const c = typeof Mercado !== "undefined" ? Mercado.normalizar(cuotas) : cuotas;
    const x12 = { victoriaLocal: 0, empate: 1, victoriaVisitante: 2 }[clave];
    if (x12 !== undefined) return c?.x12?.[x12] ?? null;
    const partes = Logica.partirClave(clave);
    if (partes?.familia === "goles" && c?.ou && Math.abs(c.ou.linea - partes.linea) < 1e-9) {
      return partes.direccion === "+" ? c.ou.mas : c.ou.menos;
    }
    return null;
  },

  /** Guarda una opción del radar. `partido` lleva eventId, ligaSlug, fecha,
      nombres y cuotas. No duplica: el mismo mercado del mismo partido es uno. */
  guardar(opcion, partido, { muestra = null, nota = "" } = {}) {
    const lista = this.todos();
    const id = this.idDe(partido.eventId, opcion.clave);
    if (lista.some((p) => p.id === id)) return false;
    lista.push({
      id, eventId: String(partido.eventId), ligaSlug: partido.ligaSlug || "",
      competicion: partido.competicion || "", fecha: new Date(partido.fecha).toISOString(),
      partido: partido.partido || `${partido.nombreLocal} vs ${partido.nombreVisitante}`,
      clave: opcion.clave, nombre: opcion.nombre, familia: opcion.familia || "",
      familiaNombre: opcion.familiaNombre || "",
      probabilidad: Number(opcion.probabilidad.toFixed(1)),
      base: Number.isFinite(opcion.base) ? Number(opcion.base.toFixed(1)) : null,
      casa: Number.isFinite(opcion.casa) ? Number(opcion.casa.toFixed(1)) : null,
      cuota: this.cuotaDeCasa(opcion.clave, partido.cuotas),
      historico: opcion.historico ? `${opcion.historico.veces}/${opcion.historico.n}` : null,
      muestra, nota, conCuotas: Boolean(partido.cuotas),
      guardadoEn: new Date().toISOString(), estado: "pendiente",
    });
    return this._escribir(lista);
  },

  quitar(id) {
    return this._escribir(this.todos().filter((p) => p.id !== id));
  },

  /** Partido jugado en la forma que entiende Logica.resolverClave, a partir
      de un partido de los JSON publicados. */
  _desdeLocal(p) {
    const e = (lado) => p[lado].estadisticas || {};
    const tarjetas = (x) => Number.isFinite(x.amarillas) && Number.isFinite(x.rojas) ? x.amarillas + x.rojas : null;
    return {
      golesLocal: p.local.goles, golesVisitante: p.visitante.goles,
      cornersLocal: e("local").corners ?? null, cornersVisitante: e("visitante").corners ?? null,
      tirosPuertaLocal: e("local").tirosPuerta ?? null, tirosPuertaVisitante: e("visitante").tirosPuerta ?? null,
      tarjetasLocal: tarjetas(e("local")), tarjetasVisitante: tarjetas(e("visitante")),
      golesPrimeraLocal: e("local").goles1t ?? null, golesPrimeraVisitante: e("visitante").goles1t ?? null,
    };
  },

  /** Lo mismo desde el marcador de ESPN. Los ceros de relleno (cero en los
      dos equipos) son huecos, igual que en el ETL: no cuentan como «no pasó». */
  _desdeEspn(estadisticas, partido) {
    const de = (id) => estadisticas.find((s) => s.eventId === partido.eventId && s.idEquipo === id) || {};
    const l = de(partido.idLocal);
    const v = de(partido.idVisitante);
    const par = (a, b) => (a === 0 && b === 0) || !Number.isFinite(a) || !Number.isFinite(b) ? [null, null] : [a, b];
    const [cl, cv] = par(l.corners, v.corners);
    const [tl, tv] = par(l.tirosPuerta, v.tirosPuerta);
    const tarjetas = (x) => Number.isFinite(x.amarillas) && Number.isFinite(x.rojas) ? x.amarillas + x.rojas : null;
    return {
      golesLocal: partido.golesLocal, golesVisitante: partido.golesVisitante,
      cornersLocal: cl, cornersVisitante: cv, tirosPuertaLocal: tl, tirosPuertaVisitante: tv,
      tarjetasLocal: tarjetas(l), tarjetasVisitante: tarjetas(v),
      golesPrimeraLocal: null, golesPrimeraVisitante: null,
    };
  },

  /** Resuelve los pendientes cuyo partido ya debería haber terminado. Una
      petición por liga y día como mucho. Devuelve cuántos se resolvieron. */
  async resolverPendientes() {
    const lista = this.todos();
    const ahora = Date.now();
    const pendientes = lista.filter((p) => p.estado === "pendiente" && new Date(p.fecha).getTime() + 2.5 * 3600e3 < ahora);
    if (!pendientes.length) return 0;
    let resueltos = 0;
    const porLiga = new Map();
    for (const p of pendientes) {
      if (!porLiga.has(p.ligaSlug)) porLiga.set(p.ligaSlug, []);
      porLiga.get(p.ligaSlug).push(p);
    }
    const ymd = (fecha) => fecha.toISOString().slice(0, 10).replace(/-/g, "");
    for (const [slug, picks] of porLiga) {
      // 1) JSON publicados
      const local = slug ? await FuenteLocal.datosCompeticion(slug) : null;
      const porId = new Map((local?.partidos || []).map((p) => [String(p.id), p]));
      // 2) ESPN: un marcador por cada día con picks pendientes de esa liga
      const espn = new Map();
      for (const pick of picks) {
        const jugado = porId.get(pick.eventId);
        let partido = jugado && jugado.estado === "jugado" && Number.isFinite(jugado.local.goles) ? this._desdeLocal(jugado) : null;
        if (!partido && slug) {
          const fecha = new Date(pick.fecha);
          for (const dia of [ymd(fecha), ymd(new Date(fecha.getTime() - 864e5))]) {
            if (!espn.has(dia)) espn.set(dia, Logica.parsearMarcadorCompleto(await Api.marcador(slug, dia)));
            const datos = espn.get(dia);
            const encontrado = datos.partidos.find((x) => x.eventId === pick.eventId);
            if (encontrado) { partido = this._desdeEspn(datos.estadisticas, encontrado); break; }
          }
        }
        if (!partido) {
          // Una semana después sin resultado: aplazado o liga sin marcador
          if (ahora - new Date(pick.fecha).getTime() > 7 * 864e5) { pick.estado = "sin_resultado"; resueltos++; }
          continue;
        }
        const acierto = Logica.resolverClave(pick.clave, partido);
        pick.marcador = `${partido.golesLocal}-${partido.golesVisitante}`;
        if (acierto === null) {
          // El partido terminó pero no trae el dato del mercado (p. ej. córners)
          if (ahora - new Date(pick.fecha).getTime() > 3 * 864e5) { pick.estado = "sin_dato"; resueltos++; }
          continue;
        }
        pick.estado = acierto ? "acertado" : "fallado";
        pick.resueltoEn = new Date().toISOString();
        resueltos++;
      }
    }
    if (resueltos) this._escribir(lista);
    return resueltos;
  },

  /** Prometido frente a real: en total, por mercado y por decena. La
      rentabilidad se simula apostando 1 unidad a cada pick, a la cuota de la
      casa cuando la había y a la justa del modelo cuando no. */
  auditoria(lista = this.todos()) {
    const resueltos = lista.filter((p) => p.estado === "acertado" || p.estado === "fallado");
    const fila = (grupo) => {
      const n = grupo.length;
      const aciertos = grupo.filter((p) => p.estado === "acertado").length;
      const conCuota = grupo.filter((p) => Number.isFinite(p.cuota));
      const unidades = conCuota.reduce((s, p) => s + (p.estado === "acertado" ? p.cuota - 1 : -1), 0);
      return {
        n, aciertos,
        prometido: n ? grupo.reduce((s, p) => s + p.probabilidad, 0) / n : null,
        real: n ? (aciertos * 100) / n : null,
        conCuota: conCuota.length, unidades,
        rentabilidad: conCuota.length ? (unidades * 100) / conCuota.length : null,
      };
    };
    const agrupar = (clave) => {
      const mapa = new Map();
      for (const p of resueltos) {
        const k = clave(p);
        if (!mapa.has(k)) mapa.set(k, []);
        mapa.get(k).push(p);
      }
      return [...mapa].map(([k, grupo]) => ({ clave: k, ...fila(grupo) })).sort((a, b) => b.n - a.n);
    };
    return {
      total: fila(resueltos),
      pendientes: lista.filter((p) => p.estado === "pendiente").length,
      sinResultado: lista.filter((p) => p.estado === "sin_resultado" || p.estado === "sin_dato").length,
      porMercado: agrupar((p) => p.familiaNombre || p.familia || "Otros"),
      porDecena: agrupar((p) => `${Math.min(90, Math.floor(p.probabilidad / 10) * 10)}–${Math.min(100, Math.floor(p.probabilidad / 10) * 10 + 9)} %`)
        .sort((a, b) => a.clave.localeCompare(b.clave)),
      porLiga: agrupar((p) => p.competicion || p.ligaSlug || "?"),
    };
  },

  exportar() {
    return JSON.stringify({ formato: 1, exportadoEn: new Date().toISOString(), picks: this.todos() }, null, 1);
  },

  /** Añade los picks de un JSON exportado; los que ya estaban se conservan. */
  importar(texto) {
    const datos = JSON.parse(texto);
    const nuevos = Array.isArray(datos) ? datos : datos.picks;
    if (!Array.isArray(nuevos)) throw new Error("El archivo no trae una lista de picks");
    const lista = this.todos();
    const ids = new Set(lista.map((p) => p.id));
    let añadidos = 0;
    for (const p of nuevos) {
      if (p?.id && !ids.has(p.id)) { lista.push(p); ids.add(p.id); añadidos++; }
    }
    this._escribir(lista);
    return añadidos;
  },
};
