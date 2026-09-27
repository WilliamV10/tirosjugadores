"use strict";

/* JSON estático generado desde SQLite. En file:// fetch suele estar bloqueado,
   por eso cualquier fallo devuelve null y la aplicación conserva ESPN como respaldo. */
const FuenteLocal = {
  _indice: undefined,
  _archivos: new Map(),
  _modelo: undefined,

  /** Ratings de ataque y defensa ya entrenados (bd/generar-modelo.js).
      Son ~100 kB frente a los 21 MB del historico completo, asi que se pueden
      pedir en cada carga. Sin ellos la aplicacion sigue funcionando: la
      proyeccion cae en las medias encogidas de la muestra. */
  async modelo() {
    if (this._modelo !== undefined) return this._modelo;
    try {
      const respuesta = await fetch("datos/modelo.json", { cache: "no-cache" });
      this._modelo = respuesta.ok && typeof Modelo !== "undefined"
        ? Modelo.hidratar(await respuesta.json())
        : null;
    } catch {
      this._modelo = null;
    }
    return this._modelo;
  },

  async indice() {
    if (this._indice !== undefined) return this._indice;
    try {
      const respuesta = await fetch("datos/indice.json", { cache: "no-store" });
      this._indice = respuesta.ok ? await respuesta.json() : null;
    } catch {
      this._indice = null;
    }
    return this._indice;
  },

  async archivo(ruta) {
    if (!this._archivos.has(ruta)) {
      const version = encodeURIComponent(this._indice?.generadoEn || "1");
      this._archivos.set(ruta, fetch(`datos/${ruta}?v=${version}`, { cache: "no-cache" }).then((r) => {
        if (!r.ok) throw new Error(`JSON local ${r.status}`);
        return r.json();
      }).catch(() => null));
    }
    return this._archivos.get(ruta);
  },

  candidato(entrada) {
    const liga = entrada.competiciones.find((slug) => /\.1$/.test(slug)) || entrada.competiciones[0] || "";
    return {
      uid: `s:600~t:${entrada.id}`, displayName: entrada.nombre,
      abbreviation: entrada.abreviatura || "", defaultLeagueSlug: liga,
      subtitle: liga, sport: "soccer", image: { default: entrada.escudo || "" },
    };
  },

  async buscarEquipos(texto) {
    const indice = await this.indice();
    if (!indice) return null;
    const buscado = Logica.normalizar(texto);
    return Object.values(indice.equipos)
      .filter((e) => Logica.normalizar(e.nombre).includes(buscado))
      .slice(0, 10).map((e) => this.candidato(e));
  },

  async candidatoPorId(idEquipo) {
    const indice = await this.indice();
    const entrada = indice?.equipos?.[String(idEquipo)];
    return entrada ? this.candidato(entrada) : null;
  },

  fila(partido, idEquipo, competicion) {
    const id = String(idEquipo);
    const propio = String(partido.local.id) === id ? partido.local
      : String(partido.visitante.id) === id ? partido.visitante : null;
    if (!propio || partido.estado !== "jugado" || propio.goles === null) return null;
    const rival = propio === partido.local ? partido.visitante : partido.local;
    const estadistica = propio.estadisticas || {};
    const contraria = rival.estadisticas || {};
    return {
      eventId: String(partido.id), fecha: new Date(partido.fecha), ligaSlug: competicion.slug,
      competicion: competicion.abreviatura || competicion.nombre || competicion.slug,
      rival: rival.nombre, idRival: String(rival.id), enCasa: propio === partido.local,
      golesFavor: Number(propio.goles), golesContra: Number(rival.goles),
      resultado: propio.goles > rival.goles ? "W" : propio.goles < rival.goles ? "L" : "D",
      cornersFavor: estadistica.corners, cornersContra: contraria.corners,
      tiros: estadistica.tiros, tirosPuerta: estadistica.tirosPuerta,
      tirosContra: contraria.tiros, tirosPuertaContra: contraria.tirosPuerta,
      posesion: estadistica.posesion,
      // Amarillas + rojas y goles al descanso salen de las incidencias; si el
      // partido no las trae completas vienen a null, nunca a cero.
      tarjetas: this.tarjetas(estadistica), tarjetasContra: this.tarjetas(contraria),
      goles1t: estadistica.goles1t ?? null, goles1tContra: contraria.goles1t ?? null,
      // Incidencias con minuto vistas desde este equipo: "propio" o "rival".
      incidencias: Array.isArray(partido.inc)
        ? partido.inc.map(([minuto, lado, tipo]) => ({
          minuto, tipo, propio: (lado === "L") === (propio === partido.local),
        }))
        : null,
    };
  },

  tarjetas(estadistica) {
    const { amarillas, rojas } = estadistica || {};
    return Number.isFinite(amarillas) && Number.isFinite(rojas) ? amarillas + rojas : null;
  },

  async partidosDeEquipo(idEquipo) {
    const indice = await this.indice();
    const equipo = indice?.equipos?.[String(idEquipo)];
    if (!equipo) return null;
    const documentos = await Promise.all(equipo.archivos.map((ruta) => this.archivo(ruta)));
    const filas = documentos.filter(Boolean).flatMap((doc) =>
      doc.partidos.map((p) => this.fila(p, idEquipo, doc.competicion)).filter(Boolean));
    return Logica.combinar([filas]);
  },

  async partidosDeEquipos(equipos) {
    const listas = await Promise.all(equipos.map((e) => this.partidosDeEquipo(e.id)));
    return listas.every(Array.isArray) ? listas : null;
  },

  async datosCompeticion(slug) {
    const indice = await this.indice();
    const entrada = indice?.competiciones?.[slug];
    if (!entrada) return null;
    const temporadas = entrada.temporadas || entrada.archivos || [];
    const rutas = temporadas.map((item) => typeof item === "string" ? item : item.archivo).filter(Boolean);
    const documentos = (await Promise.all(rutas.map((ruta) => this.archivo(ruta)))).filter(Boolean);
    if (!documentos.length) return null;
    const equipos = new Map();
    const partidos = new Map();
    for (const documento of documentos) {
      for (const equipo of documento.equipos || []) equipos.set(String(equipo.id), equipo);
      for (const partido of documento.partidos || []) partidos.set(String(partido.id), partido);
    }
    return {
      competicion: documentos[0].competicion || { slug, nombre: entrada.nombre || slug },
      equipos: [...equipos.values()],
      partidos: [...partidos.values()],
    };
  },

  async enfrentamientos(equipoA, equipoB) {
    const filas = await this.partidosDeEquipo(equipoA.id);
    if (filas === null) return null;
    return filas.filter((fila) => fila.idRival === String(equipoB.id));
  },
};
