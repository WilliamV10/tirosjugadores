"use strict";

/* ============================================================
   Logica — parseo, medias y comparacion
   Funciones puras: no tocan el DOM ni la red, asi son faciles de
   probar y de reutilizar entre vistas.
   ============================================================ */
const Logica = {
  /* ---------- Texto y busqueda ---------- */

  /** Extrae el id de un uid tipo "s:600~a:362150" (a = atleta, t = equipo). */
  idDesdeUid(uid, letra = "a") {
    const coincidencia = new RegExp(`${letra}:(\\d+)`).exec(uid || "");
    return coincidencia ? coincidencia[1] : null;
  },

  /** Minusculas y sin acentos, para comparar nombres escritos en español. */
  normalizar(texto) {
    return texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  },

  /** "españa" -> "spain": el buscador de ESPN solo entiende ingles. */
  aliasDeBusqueda(nombre) {
    return CONFIG.aliasEquipos[this.normalizar(nombre)] || nombre;
  },

  /** Descarta femeninos y juveniles salvo que se pidan explicitamente.
      Si no queda ninguno se devuelve la lista original: mejor de mas que vacia. */
  filtrarCategoria(candidatos, texto) {
    const buscado = this.normalizar(texto);
    const pideFemenino = /\b(femenil|femenino|femenina|women|w)\b/.test(buscado);
    const pideJuvenil = /\b(sub|u\d\d)\b/.test(buscado);
    const esFemenino = (c) =>
      /\.w\.|\.w$|wworld|nwsl/i.test(c.defaultLeagueSlug || "") || /women|femenil/i.test(c.subtitle || "");
    const esJuvenil = (c) =>
      /\bU\d\d\b/i.test(c.displayName || "") || /\.u\d\d|u\d\d$|olympics/i.test(c.defaultLeagueSlug || "");

    const filtrados = candidatos.filter(
      (c) => (pideFemenino || !esFemenino(c)) && (pideJuvenil || !esJuvenil(c))
    );
    return filtrados.length ? filtrados : candidatos;
  },

  /** Deja arriba la coincidencia exacta. Si solo hay una exacta devuelve
      unicamente esa: "américa vs chivas" no deberia preguntar nada. */
  priorizarCandidatos(candidatos, texto, { filtrarCategorias = false } = {}) {
    const lista = filtrarCategorias ? this.filtrarCategoria(candidatos, texto) : candidatos;
    const buscado = this.normalizar(texto);
    const esExacto = (c) => this.normalizar(c.displayName) === buscado;
    const exactos = lista.filter(esExacto);
    if (exactos.length === 1) return exactos;
    return [...lista].sort((a, b) => Number(esExacto(b)) - Number(esExacto(a)));
  },

  /** "America vs Tigres" -> ["America", "Tigres"]. Null si no hay separador. */
  partirDuelo(texto) {
    const partes = texto.split(/\s+(?:vs\.?|v|contra|x|-|–)\s+/i);
    if (partes.length !== 2) return null;
    const [a, b] = partes.map((parte) => parte.trim());
    return a && b ? [a, b] : null;
  },

  /* ---------- Competiciones ---------- */

  /** Una seleccion tiene como liga por defecto una competicion de
      selecciones (fifa.world, uefa.euro.u19...), nunca una liga de club. */
  esSeleccion(ligaPorDefecto) {
    return /^(fifa\.|uefa\.euro|uefa\.nations|conmebol\.|concacaf\.)/.test(ligaPorDefecto || "");
  },

  /** Ligas a consultar para un equipo. Club: la suya + copas del pais + las
      de su confederacion. Seleccion: mundial, amistosos y eliminatorias. */
  ligasDeEquipo(ligaPorDefecto) {
    if (this.esSeleccion(ligaPorDefecto)) {
      return [...new Set([ligaPorDefecto, ...CONFIG.ligasSeleccion].filter(Boolean))];
    }
    const pais = (ligaPorDefecto || "").split(".")[0];
    const copas = CONFIG.copasPorPais[pais] || [];
    const continentales = CONFIG.ligasContinentales[CONFIG.confederacionPorPais[pais]] || [];
    return [...new Set(
      [ligaPorDefecto, ...copas, ...continentales, ...CONFIG.ligasClubGlobales].filter(Boolean)
    )];
  },

  /** Ligas listadas en los filtros de un gamelog (las del club del jugador). */
  ligasDelClub(datos) {
    const filtro = (datos.filters || []).find((f) => f.name === "league");
    if (!filtro) return { porDefecto: null, otras: [] };
    return {
      porDefecto: filtro.value || null,
      otras: (filtro.options || []).map((opcion) => opcion.value),
    };
  },

  /** Meses "YYYYMM" del tramo número `indice` hacia atrás. */
  mesesVentana(indice, hoy = new Date()) {
    const ym = (fecha) => `${fecha.getFullYear()}${String(fecha.getMonth() + 1).padStart(2, "0")}`;
    const { meses } = CONFIG.ventana;
    const fin = new Date(hoy.getFullYear(), hoy.getMonth() - indice * meses, 1);
    return Array.from({ length: meses }, (_, desplazamiento) => {
      const fecha = new Date(fin.getFullYear(), fin.getMonth() - desplazamiento, 1);
      return ym(fecha);
    });
  },

  /* ---------- Parseo ---------- */

  /** Convierte una respuesta de gamelog en filas partido + estadisticas. */
  parsearPartidos(datos) {
    if (!datos || !datos.events) return [];
    const posicion = {};
    (datos.names || []).forEach((nombre, i) => { posicion[nombre] = i; });
    const stat = (stats, nombre) => {
      const valor = nombre in posicion ? Number(stats[posicion[nombre]]) : 0;
      return Number.isFinite(valor) ? valor : 0;
    };

    const filas = [];
    for (const temporada of datos.seasonTypes || []) {
      for (const categoria of temporada.categories || []) {
        for (const evento of categoria.events || []) {
          const meta = datos.events[String(evento.eventId)];
          if (!meta) continue;
          filas.push({
            eventId: String(evento.eventId),
            fecha: new Date(meta.gameDate),
            rival: meta.opponent?.displayName || "?",
            competicion: meta.leagueName || "",
            resultado: meta.gameResult || "",
            marcador: meta.score || "",
            goles: stat(evento.stats, "totalGoals"),
            asistencias: stat(evento.stats, "goalAssists"),
            tiros: stat(evento.stats, "totalShots"),
            tirosPuerta: stat(evento.stats, "shotsOnTarget"),
            amarillas: stat(evento.stats, "yellowCards"),
          });
        }
      }
    }
    return filas;
  },

  /** Normaliza el marcador diario agrupado. Conserva la liga de cada bloque
      para que el usuario pueda elegir un partido y reutilizar el comparador. */
  parsearAgendaDiaria(datos) {
    const ligas = datos?.sports?.[0]?.leagues || [];
    return ligas.map((liga) => {
      const partidos = (liga.events || []).map((evento) => {
        const local = (evento.competitors || []).find((c) => c.homeAway === "home");
        const visitante = (evento.competitors || []).find((c) => c.homeAway === "away");
        if (!local?.id || !visitante?.id) return null;
        const equipo = (dato) => ({
          id: String(dato.id),
          uid: dato.uid || `s:600~t:${dato.id}`,
          displayName: dato.displayName,
          abbreviation: dato.abbreviation || "",
          logo: dato.logo || "",
          score: dato.score !== undefined ? String(dato.score) : null,
        });
        return {
          eventId: String(evento.id),
          fecha: new Date(evento.date),
          estado: evento.status || "pre",
          detalleEstado: evento.fullStatus?.type?.shortDetail || evento.fullStatus?.type?.detail || "",
          local: equipo(local),
          visitante: equipo(visitante),
          marcador: local.score !== undefined && visitante.score !== undefined ? `${local.score}-${visitante.score}` : null,
          // Sólo antes de empezar: en juego ESPN publica cuotas en vivo, que ya
          // saben lo que está pasando y no son una previa.
          cuotas: (evento.status || "pre") === "pre" ? this.cuotasDeAgenda(evento.odds) : null,
        };
      }).filter(Boolean).sort((a, b) => a.fecha - b.fecha);
      return {
        id: String(liga.id || liga.slug),
        slug: liga.slug || "",
        nombre: liga.name || liga.abbreviation || liga.slug,
        abreviatura: liga.abbreviation || "",
        partidos,
      };
    }).filter((liga) => liga.partidos.length);
  },

  /** Cuotas de la agenda de ESPN (DraftKings, en formato americano) en la
      forma que entiende Mercado: 1X2 y más/menos de la línea de la casa. */
  cuotasDeAgenda(odds) {
    if (!odds || typeof Mercado === "undefined") return null;
    const decimal = (valor) => Mercado.decimalDesdeAmericana(valor);
    const local = decimal(odds.home?.moneyLine ?? odds.homeTeamOdds?.moneyLine);
    const empate = decimal(odds.draw?.moneyLine ?? odds.drawOdds?.moneyLine);
    const visitante = decimal(odds.away?.moneyLine ?? odds.awayTeamOdds?.moneyLine);
    const mas = decimal(odds.overOdds);
    const menos = decimal(odds.underOdds);
    const linea = Number(odds.overUnder);
    const x12 = local && empate && visitante ? [local, empate, visitante] : null;
    const ou = mas && menos && Number.isFinite(linea) ? { linea, mas, menos } : null;
    if (!x12 && !ou) return null;
    return { x12, ou, fuente: odds.provider?.name || "ESPN" };
  },

  /** Lee una estadistica de un competidor del marcador. Null si no viene. */
  estadistica(competidor, nombre) {
    const encontrada = (competidor?.statistics || []).find((s) => s.name === nombre);
    const valor = encontrada ? Number(encontrada.displayValue) : NaN;
    return Number.isFinite(valor) ? valor : null;
  },

  /** Descompone un marcador de liga en las piezas que guarda la base:
      liga, equipos, partidos (neutrales) y estadisticas por equipo y partido.
      Un partido se guarda UNA vez; la vista de cada equipo se deriva luego. */
  parsearMarcadorCompleto(datos) {
    const meta = datos?.leagues?.[0];
    const vacio = { liga: null, equipos: [], partidos: [], estadisticas: [] };
    if (!meta?.slug) return vacio;

    const ligaSlug = meta.slug;
    const competicion = meta.abbreviation || meta.name || "";
    const salida = {
      liga: { slug: ligaSlug, nombre: meta.name || ligaSlug, abreviatura: meta.abbreviation || "" },
      equipos: [], partidos: [], estadisticas: [],
    };

    for (const evento of datos.events || []) {
      const enfrentamiento = evento.competitions?.[0];
      if (!enfrentamiento?.status?.type?.completed) continue;

      const competidores = enfrentamiento.competitors || [];
      const local = competidores.find((c) => c.homeAway === "home");
      const visitante = competidores.find((c) => c.homeAway === "away");
      if (!local?.team?.id || !visitante?.team?.id) continue;

      const golesLocal = Number(local.score);
      const golesVisitante = Number(visitante.score);
      if (!Number.isFinite(golesLocal) || !Number.isFinite(golesVisitante)) continue;

      const eventId = String(evento.id);
      const fecha = new Date(evento.date);
      const idLocal = String(local.team.id);
      const idVisitante = String(visitante.team.id);

      salida.partidos.push({
        eventId,
        fecha,
        ligaSlug,
        competicion,
        temporada: evento.season?.year ?? null,
        idLocal,
        idVisitante,
        golesLocal,
        golesVisitante,
        equipos: [idLocal, idVisitante], // indice multiEntry: partidos de un equipo
        detalleEn: null,                 // cuando se descarguen eventos y alineaciones
      });

      for (const [propio, contrario] of [[local, visitante], [visitante, local]]) {
        const idPropio = String(propio.team.id);
        salida.equipos.push({
          id: idPropio,
          nombre: propio.team.displayName || propio.team.name || "?",
          abreviatura: propio.team.abbreviation || "",
          escudo: propio.team.logo || "",
          ligaSlug,
        });
        salida.estadisticas.push({
          eventId,
          idEquipo: idPropio,
          idRival: String(contrario.team.id),
          nombreRival: contrario.team.displayName || "?", // desnormalizado: evita otra lectura
          fecha,
          ligaSlug,
          competicion,
          esLocal: propio.homeAway === "home",
          golesFavor: Number(propio.score),
          golesContra: Number(contrario.score),
          corners: this.estadistica(propio, "wonCorners"),
          cornersContra: this.estadistica(contrario, "wonCorners"),
          tiros: this.estadistica(propio, "totalShots"),
          tirosPuerta: this.estadistica(propio, "shotsOnTarget"),
          tirosContra: this.estadistica(contrario, "totalShots"),
          tirosPuertaContra: this.estadistica(contrario, "shotsOnTarget"),
          posesion: this.estadistica(propio, "possessionPct"),
          faltas: this.estadistica(propio, "foulsCommitted"),
          amarillas: this.estadistica(propio, "yellowCards"),
          rojas: this.estadistica(propio, "redCards"),
        });
      }
    }
    return salida;
  },

  /** Convierte una estadistica guardada en la fila que consumen las vistas.
      Es el unico sitio donde se pasa de "partido neutral" a "visto desde un
      equipo", asi que da igual si el dato viene de la red o de la base. */
  filaDesdeEstadistica(estadistica) {
    const { golesFavor, golesContra } = estadistica;
    return {
      eventId: estadistica.eventId,
      fecha: estadistica.fecha instanceof Date ? estadistica.fecha : new Date(estadistica.fecha),
      ligaSlug: estadistica.ligaSlug || null,
      competicion: estadistica.competicion,
      rival: estadistica.nombreRival,
      idRival: estadistica.idRival,
      enCasa: estadistica.esLocal,
      golesFavor,
      golesContra,
      resultado: golesFavor > golesContra ? "W" : golesFavor < golesContra ? "L" : "D",
      cornersFavor: estadistica.corners,
      cornersContra: estadistica.cornersContra,
      tiros: estadistica.tiros,
      tirosPuerta: estadistica.tirosPuerta,
      tirosContra: estadistica.tirosContra,
      tirosPuertaContra: estadistica.tirosPuertaContra ?? null,
      posesion: estadistica.posesion,
    };
  },

  /** Filas de un equipo a partir de un marcador de liga (camino sin base). */
  parsearMarcador(datos, idEquipo) {
    return this.parsearMarcadorCompleto(datos).estadisticas
      .filter((e) => e.idEquipo === String(idEquipo))
      .map((e) => this.filaDesdeEstadistica(e));
  },

  /** Convierte el calendario anual de ESPN en filas ligeras vistas desde un
      equipo. No trae estadisticas avanzadas, pero basta para el historial H2H. */
  parsearCalendario(datos, idEquipo) {
    const propioId = String(idEquipo);
    const filas = [];
    for (const evento of datos?.events || []) {
      const partido = evento.competitions?.[0];
      if (!partido?.status?.type?.completed) continue;
      const competidores = partido.competitors || [];
      const propio = competidores.find((c) => String(c.team?.id) === propioId);
      const rival = competidores.find((c) => String(c.team?.id) !== propioId);
      if (!propio?.team || !rival?.team) continue;
      const golesFavor = Number(propio.score?.value ?? propio.score);
      const golesContra = Number(rival.score?.value ?? rival.score);
      if (!Number.isFinite(golesFavor) || !Number.isFinite(golesContra)) continue;
      filas.push({
        eventId: String(evento.id),
        fecha: new Date(evento.date),
        ligaSlug: evento.league?.slug || null,
        competicion: evento.league?.abbreviation || evento.league?.name || "",
        rival: rival.team.displayName || rival.team.name || "?",
        idRival: String(rival.team.id),
        enCasa: propio.homeAway === "home",
        golesFavor,
        golesContra,
        resultado: golesFavor > golesContra ? "W" : golesFavor < golesContra ? "L" : "D",
        cornersFavor: null,
        cornersContra: null,
      });
    }
    return filas;
  },

  /** Eventos, jugadores y actuaciones del resumen de un partido.
      ESPN no publica remates individuales (ni coordenadas ni xG): los tiros
      solo existen como total por equipo y por jugador. */
  parsearDetalle(resumen, partido) {
    const salida = { eventos: [], jugadores: [], actuaciones: [] };
    if (!resumen) return salida;

    const { eventId, fecha, ligaSlug } = partido;

    for (const evento of resumen.keyEvents || []) {
      const participantes = (evento.participants || [])
        .map((p) => String(p.athlete?.id || ""))
        .filter(Boolean);
      salida.eventos.push({
        id: String(evento.id),
        eventId,
        fecha,
        ligaSlug,
        tipo: evento.type?.text || "",
        idTipo: String(evento.type?.id || ""),
        minuto: evento.clock?.displayValue || "",
        periodo: evento.period?.number ?? null,
        idEquipo: evento.team?.id ? String(evento.team.id) : null,
        idJugador: participantes[0] || null,
        participantes,
        esGol: Boolean(evento.scoringPlay ?? /goal|scored/i.test(evento.type?.text || "")),
        texto: evento.text || "",
      });
    }

    for (const plantilla of resumen.rosters || []) {
      const idEquipo = String(plantilla.team?.id || "");
      for (const puesto of plantilla.roster || []) {
        const idJugador = String(puesto.athlete?.id || "");
        if (!idJugador) continue;

        salida.jugadores.push({
          id: idJugador,
          nombre: puesto.athlete?.displayName || "?",
          posicion: puesto.position?.abbreviation || "",
          idEquipo,
        });

        const stat = (nombre) => {
          const encontrada = (puesto.stats || []).find((s) => s.name === nombre);
          const valor = encontrada ? Number(encontrada.value ?? encontrada.displayValue) : NaN;
          return Number.isFinite(valor) ? valor : 0;
        };
        salida.actuaciones.push({
          eventId,
          idJugador,
          idEquipo,
          fecha,
          ligaSlug,
          titular: Boolean(puesto.starter),
          dorsal: puesto.jersey || "",
          goles: stat("totalGoals"),
          asistencias: stat("goalAssists"),
          tiros: stat("totalShots"),
          tirosPuerta: stat("shotsOnTarget"),
          amarillas: stat("yellowCards"),
          rojas: stat("redCards"),
          faltas: stat("foulsCommitted"),
          atajadas: stat("saves"),
        });
      }
    }
    return salida;
  },

  /** Quita duplicados por id de partido y ordena del mas reciente al mas viejo. */
  combinar(listasDeFilas) {
    const vistos = new Set();
    return listasDeFilas
      .flat()
      .sort((a, b) => b.fecha - a.fecha)
      .filter((fila) => !vistos.has(fila.eventId) && vistos.add(fila.eventId));
  },

  /* ---------- Medias y perfiles ---------- */

  /** Media de una clave ignorando los partidos sin ese dato. Null si no hay. */
  media(filas, clave) {
    const validos = filas.map((f) => f[clave]).filter((v) => typeof v === "number");
    if (!validos.length) return null;
    return validos.reduce((total, v) => total + v, 0) / validos.length;
  },

  /** Cuantos de los partidos cumplen algo, y en que porcentaje. */
  cuota(filas, predicado) {
    const n = filas.length;
    const veces = filas.filter(predicado).length;
    return { veces, n, porcentaje: n ? (veces / n) * 100 : 0 };
  },

  /** Distribucion, recencia, tendencia y cumplimiento de una linea. */
  analizarSerie(filas, selector, linea = null) {
    const valores = filas.map(selector).filter(Number.isFinite);
    const n = valores.length;
    if (!n) return null;
    const ordenar = [...valores].sort((a, b) => a - b);
    const media = valores.reduce((suma, valor) => suma + valor, 0) / n;
    const mitad = Math.floor(n / 2);
    const mediana = n % 2 ? ordenar[mitad] : (ordenar[mitad - 1] + ordenar[mitad]) / 2;
    const desviacion = Math.sqrt(valores.reduce((suma, valor) => suma + (valor - media) ** 2, 0) / n);
    const pesos = valores.map((_, indice) => n - indice);
    const mediaPonderada = valores.reduce((suma, valor, indice) => suma + valor * pesos[indice], 0)
      / pesos.reduce((suma, peso) => suma + peso, 0);
    const corte = Math.max(1, Math.floor(n / 2));
    const recientes = valores.slice(0, corte);
    const anteriores = valores.slice(corte);
    const promedio = (lista) => lista.reduce((suma, valor) => suma + valor, 0) / lista.length;
    const delta = anteriores.length ? promedio(recientes) - promedio(anteriores) : 0;
    const umbral = Math.max(0.15, media * 0.08);
    const tendencia = delta > umbral ? "sube" : delta < -umbral ? "baja" : "estable";
    const cv = media ? desviacion / media : 0;
    const volatilidad = cv < 0.3 ? "baja" : cv < 0.6 ? "media" : "alta";
    let cumplimiento = null;
    if (linea !== null) {
      const veces = valores.filter((valor) => valor > linea).length;
      const porcentaje = (veces / n) * 100;
      cumplimiento = { linea, veces, n, porcentaje, cuotaJusta: porcentaje ? 100 / porcentaje : null };
    }
    return {
      n, media, mediaPonderada, mediana, minimo: ordenar[0], maximo: ordenar[n - 1],
      desviacion, volatilidad, tendencia, delta, cumplimiento,
    };
  },

  ventanasSerie(filas, selector, linea = null, ventanas = [5, 10, 20]) {
    const tamanios = [...new Set(ventanas.map((n) => Math.min(n, filas.length)).filter((n) => n >= 3))];
    return tamanios.map((n) => ({
      ventana: n,
      analisis: this.analizarSerie(filas.slice(0, n), selector, linea),
    })).filter((x) => x.analisis);
  },

  mediaMovil(filas, selector, ventana = 5) {
    const cronologico = [...filas].reverse();
    return cronologico.map((fila, indice) => {
      const tramo = cronologico.slice(Math.max(0, indice - ventana + 1), indice + 1);
      const valores = tramo.map(selector).filter(Number.isFinite);
      return { fecha: fila.fecha, valor: valores.length ? valores.reduce((s, v) => s + v, 0) / valores.length : null };
    }).filter((x) => x.valor !== null);
  },

  intervaloHabitual(filas, selector) {
    const analisis = this.analizarSerie(filas, selector);
    if (!analisis) return null;
    return {
      centro: analisis.media,
      inferior: Math.max(0, analisis.media - analisis.desviacion),
      superior: analisis.media + analisis.desviacion,
      volatilidad: analisis.volatilidad,
    };
  },

  matrizLineas(filas, clave, lineas) {
    return filas.map((fila) => ({
      fila,
      cumple: lineas.map((linea) => Number.isFinite(fila[clave]) && fila[clave] > linea),
    }));
  },

  /* ---------- Rejilla Poisson ----------
     Un unico sitio donde se convierten dos tasas de gol en probabilidades.
     Antes convivian dos calculos distintos: los porcentajes de las tarjetas
     salian de contar frecuencias historicas de cada equipo por separado y el
     marcador probable salia de Poisson, asi que una misma tarjeta podia
     anunciar "más de 2,5 goles · 64 %" y debajo un rango de 1–3 goles. Ahora
     todo — 1X2, lineas, ambos marcan y marcador exacto — sale de aqui. */

  /** Probabilidad de marcar exactamente 0, 1, 2… goles con una tasa dada. */
  distribucionPoisson(lambda, maximo = 12) {
    const valores = [Math.exp(-lambda)];
    for (let goles = 1; goles <= maximo; goles++) valores.push(valores[goles - 1] * lambda / goles);
    return valores;
  },

  /** Cuanta mas varianza tienen los conteos de la que Poisson supone.
      Medido en datos/: los corners tienen varianza 1,87 veces su media y los
      tiros a puerta 1,60 (los goles solo 1,12, y ahi Poisson basta). Parte de
      ese exceso lo explican ya los ratings, asi que el valor util es mayor que
      el bruto; estos estan ajustados con bd/backtest.js. */
  DISPERSION: { corners: 14, tiros: 24, tarjetas: 40 },

  /** Distribucion de un conteo. Sin `dispersion` es Poisson; con ella, una
      binomial negativa de la misma media y mas cola. Ignorar la sobredispersion
      hacia que las lineas por debajo de la media se anunciaran demasiado altas. */
  distribucionConteo(media, maximo = 12, dispersion = null) {
    if (!Number.isFinite(media)) return null;
    if (!Number.isFinite(dispersion) || dispersion <= 0) return this.distribucionPoisson(media, maximo);
    const proporcion = media / (dispersion + media);
    const valores = [Math.exp(dispersion * Math.log(dispersion / (dispersion + media)))];
    for (let k = 1; k <= maximo; k++) {
      valores.push(valores[k - 1] * ((k - 1 + dispersion) / k) * proporcion);
    }
    return valores;
  },

  /** Encoge una proyeccion hacia su linea base. Con muestras de 10 partidos la
      pendiente de calibracion medida sobre datos/ era 0,355: las medias crudas
      separan los partidos casi tres veces mas de lo que la realidad justifica. */
  encoger(valor, base, k = 0.35) {
    if (!Number.isFinite(valor) || !Number.isFinite(base)) return valor;
    return Math.max(0.05, base + (valor - base) * k);
  },

  /** Dos Poisson independientes reparten mal los marcadores de pocos goles:
      dan menos 0-0 y 1-1 de los que ocurren de verdad. La correccion de
      Dixon-Coles retoca esas cuatro casillas. El valor esta ajustado con
      bd/backtest.js; 0 la desactiva. */
  CORRECCION_MARCADORES_BAJOS: -0.06,

  /** Factor de la correccion para una casilla concreta del marcador. */
  _correccionBaja(golesA, golesB, lambdaA, lambdaB, rho) {
    if (!rho) return 1;
    if (golesA === 0 && golesB === 0) return 1 - lambdaA * lambdaB * rho;
    if (golesA === 0 && golesB === 1) return 1 + lambdaA * rho;
    if (golesA === 1 && golesB === 0) return 1 + lambdaB * rho;
    if (golesA === 1 && golesB === 1) return 1 - rho;
    return 1;
  },

  /** Todos los mercados que se derivan de dos tasas independientes. */
  mercadosPoisson(lambdaA, lambdaB, opciones = {}) {
    const {
      maximo = 12,
      rho = this.CORRECCION_MARCADORES_BAJOS,
      dispersion = null,
    } = opciones;
    if (!Number.isFinite(lambdaA) || !Number.isFinite(lambdaB)) return null;
    const a = this.distribucionConteo(lambdaA, maximo, dispersion);
    const b = this.distribucionConteo(lambdaB, maximo, dispersion);
    let victoriaA = 0, empate = 0, victoriaB = 0, ambos = 0, masa = 0;
    let mejor = { a: 0, b: 0, probabilidad: 0 };
    const totales = new Array(maximo * 2 + 1).fill(0);
    const marcadores = [];
    // Rejilla de marcadores exactos hasta 6-6, para el mapa de calor
    const matriz = Array.from({ length: Math.min(7, a.length) }, () => new Array(Math.min(7, b.length)).fill(0));
    for (let golesA = 0; golesA < a.length; golesA++) {
      for (let golesB = 0; golesB < b.length; golesB++) {
        const probabilidad = a[golesA] * b[golesB]
          * this._correccionBaja(golesA, golesB, lambdaA, lambdaB, rho);
        masa += probabilidad;
        totales[golesA + golesB] += probabilidad;
        if (golesA > golesB) victoriaA += probabilidad;
        else if (golesA === golesB) empate += probabilidad;
        else victoriaB += probabilidad;
        if (golesA > 0 && golesB > 0) ambos += probabilidad;
        if (probabilidad > mejor.probabilidad) mejor = { a: golesA, b: golesB, probabilidad };
        if (golesA <= 6 && golesB <= 6) {
          marcadores.push({ marcador: `${golesA}-${golesB}`, probabilidad });
          matriz[golesA][golesB] = probabilidad;
        }
      }
    }
    const pct = (valor) => masa ? (valor / masa) * 100 : 0;
    return {
      victoriaA: pct(victoriaA), empate: pct(empate), victoriaB: pct(victoriaB),
      ambos: pct(ambos),
      marcador: `${mejor.a}-${mejor.b}`, probMarcador: pct(mejor.probabilidad),
      marcadores: marcadores.sort((x, y) => y.probabilidad - x.probabilidad).slice(0, 5)
        .map((m) => ({ ...m, probabilidad: pct(m.probabilidad) })),
      totales: totales.map((p) => pct(p)),
      matriz: matriz.map((fila) => fila.map((p) => pct(p))),
      lambdaA, lambdaB,
    };
  },

  /** Probabilidad de superar una linea a partir de la distribucion del total. */
  probabilidadSobre(totales, linea) {
    if (!totales) return null;
    return totales.reduce((suma, probabilidad, goles) => goles > linea ? suma + probabilidad : suma, 0);
  },

  /** Rango central de goles y reparto por total, para la ficha del partido. */
  distribucionTotales(totales, maximo = 6) {
    const agrupados = new Array(maximo + 1).fill(0);
    totales.forEach((probabilidad, goles) => { agrupados[Math.min(maximo, goles)] += probabilidad; });
    let acumulada = 0;
    const acumuladas = agrupados.map((probabilidad) => (acumulada += probabilidad));
    const cuantil = (pct) => { const i = acumuladas.findIndex((v) => v >= pct); return i === -1 ? maximo : i; };
    return {
      totales: agrupados.map((probabilidad, goles) => ({ goles: goles === maximo ? `${maximo}+` : String(goles), probabilidad })),
      rango: `${cuantil(10)}–${cuantil(90)}`,
    };
  },

  /** Determina si dos rachas viven en un contexto comparable. Una competición
      compartida es el puente más fuerte; rivales comunes y H2H conectan
      muestras de ligas distintas sin asignar ratings inventados a cada liga. */
  comparabilidadMuestras(filasA, filasB, cruces = []) {
    const claveCompeticion = (fila) => String(fila.ligaSlug || fila.competicion || "").trim().toLowerCase();
    const competicionesA = new Set(filasA.map(claveCompeticion).filter(Boolean));
    const competicionesB = new Set(filasB.map(claveCompeticion).filter(Boolean));
    const compartidas = [...competicionesA].filter((clave) => competicionesB.has(clave));
    const claveRival = (fila) => String(fila.idRival || fila.rival || "").trim().toLowerCase();
    const rivalesA = new Set(filasA.map(claveRival).filter(Boolean));
    const rivalesB = new Set(filasB.map(claveRival).filter(Boolean));
    const rivalesComunes = [...rivalesA].filter((clave) => rivalesB.has(clave)).length;
    const h2h = cruces.filter((p) => Number.isFinite(p.golesFavor) && Number.isFinite(p.golesContra)).length;
    const comparableDirecto = compartidas.length > 0;
    const factor = comparableDirecto
      ? 1
      : Math.min(0.85, 0.10 + Math.min(0.50, rivalesComunes * 0.20) + Math.min(0.25, h2h * 0.08));
    const muestra = Math.min(filasA.length, filasB.length);
    const confianzaNumerica = factor * Math.min(1, muestra / 8);
    const confianza = confianzaNumerica >= 0.70 ? "alta" : confianzaNumerica >= 0.40 ? "media" : "baja";
    let motivo = "misma competición reciente";
    if (!comparableDirecto && rivalesComunes) motivo = `${rivalesComunes} ${rivalesComunes === 1 ? "rival común" : "rivales comunes"}${h2h ? ` y ${h2h} H2H` : ""}`;
    else if (!comparableDirecto && h2h) motivo = `${h2h} enfrentamientos directos, sin competición compartida`;
    else if (!comparableDirecto) motivo = "rachas de contextos desconectados";
    return { factor, confianza, confianzaNumerica: confianzaNumerica * 100, motivo, competicionesCompartidas: compartidas.length, rivalesComunes, h2h };
  },

  /** Reparte dos tasas de gol en 1X2, marcador y lineas. Las tasas ya llegan
      calibradas: o del modelo de ratings, o encogidas hacia la linea base de
      la competicion. Aqui no se vuelve a tocar su nivel.

      El H2H sigue disponible como ajuste fino, pero desactivado por defecto:
      medido con bd/backtest.js no mejora el log-loss, y con ratings ya esta
      contada la fuerza de los dos equipos. */
  probabilidadesResultado(lambdaA, lambdaB, opciones = {}) {
    if (!Number.isFinite(lambdaA) || !Number.isFinite(lambdaB)) return null;
    const { cruces = [], pesoMaximoH2H = 0, confianza = null, origen = "medias" } = opciones;

    const h2hValidos = cruces.filter((p) => Number.isFinite(p.golesFavor) && Number.isFinite(p.golesContra));
    const pesoH2H = pesoMaximoH2H > 0 && h2hValidos.length >= 2
      ? Math.min(pesoMaximoH2H, h2hValidos.length * 0.03)
      : 0;
    const ajustar = (tasa, selector) => {
      if (!pesoH2H) return tasa;
      const h2h = this.analizarSerie(h2hValidos, selector)?.mediaPonderada;
      return Math.max(0.05, Math.min(5, tasa * (1 - pesoH2H) + (h2h ?? tasa) * pesoH2H));
    };
    const tasaA = ajustar(lambdaA, (p) => p.golesFavor);
    const tasaB = ajustar(lambdaB, (p) => p.golesContra);

    const mercados = this.mercadosPoisson(tasaA, tasaB);
    return {
      ...mercados,
      h2h: h2hValidos.length,
      pesoH2H: pesoH2H * 100,
      origen,
      confianza: confianza?.etiqueta ?? "media",
      confianzaNumerica: confianza?.porcentaje ?? 50,
      motivoConfianza: confianza?.motivo ?? "",
    };
  },

  /** Traduce cuanto se sabe de los dos equipos en una etiqueta legible. Con
      ratings depende de los partidos observados, no del numero de filas que
      quepan en la muestra: un equipo con 40 partidos en la base es fiable
      aunque solo se pinten 10 en la tabla. */
  confianzaProyeccion(ratings, comparabilidad) {
    if (ratings) {
      const partidos = Math.min(ratings.partidosLocal, ratings.partidosVisitante);
      const porcentaje = ratings.credibilidad * 100;
      return {
        porcentaje,
        etiqueta: porcentaje >= 80 ? "alta" : porcentaje >= 55 ? "media" : "baja",
        motivo: `${partidos} partidos del equipo con menos historial`,
      };
    }
    if (comparabilidad) {
      return {
        porcentaje: comparabilidad.confianzaNumerica,
        etiqueta: comparabilidad.confianza,
        motivo: comparabilidad.motivo,
      };
    }
    return { porcentaje: 40, etiqueta: "baja", motivo: "sin modelo publicado" };
  },

  /** Proyeccion completa de un partido. `ratings` viene de Modelo.proyectar y
      es el camino preferente; sin el se usan las medias ponderadas de la
      muestra, encogidas hacia la linea base para no exagerar las diferencias.

      En los dos casos el resultado sale de las MISMAS dos tasas, de modo que
      el porcentaje de la tarjeta y el marcador probable no puedan discrepar. */
  proyectarPartido(filasA, filasB, opciones = {}) {
    const {
      lineaGoles = 2.5,
      lineaCorners = 9.5,
      filasResultadoA = [],
      filasResultadoB = [],
      cruces = [],
      ratings = null,
      base = null,
      encogimiento = 0.35,
      pesoMaximoH2H = 0,
    } = opciones;

    const ponderada = (filas, selector) => this.analizarSerie(filas, selector)?.mediaPonderada ?? null;
    const combinar = (ataque, defensa) => ataque === null || defensa === null ? null : (ataque + defensa) / 2;
    const contextoA = filasResultadoA.length >= 3 ? filasResultadoA : filasA;
    const contextoB = filasResultadoB.length >= 3 ? filasResultadoB : filasB;

    // Tiros totales: media descriptiva. ESPN no conserva de forma fiable los
    // tiros a puerta concedidos en el historial, asi que el ajuste defensivo
    // solo existe dentro del modelo de ratings.
    const tirosA = combinar(ponderada(filasA, (p) => p.tiros), ponderada(filasB, (p) => p.tirosContra));
    const tirosB = combinar(ponderada(filasB, (p) => p.tiros), ponderada(filasA, (p) => p.tirosContra));

    // --- las dos tasas que gobiernan todos los mercados ---
    let golesA, golesB, cornersA, cornersB, tirosPuertaA, tirosPuertaB, origen;
    let tarjetasA, tarjetasB, fraccionPrimera;
    let comparabilidad = null;
    if (ratings) {
      golesA = ratings.golesLocal;
      golesB = ratings.golesVisitante;
      cornersA = ratings.cornersLocal;
      cornersB = ratings.cornersVisitante;
      tirosPuertaA = ratings.tirosPuertaLocal;
      tirosPuertaB = ratings.tirosPuertaVisitante;
      tarjetasA = ratings.tarjetasLocal;
      tarjetasB = ratings.tarjetasVisitante;
      fraccionPrimera = ratings.fraccionPrimeraParte;
      origen = "ratings";
    } else {
      const mediaGolesA = combinar(ponderada(contextoA, (p) => p.golesFavor), ponderada(contextoB, (p) => p.golesContra));
      const mediaGolesB = combinar(ponderada(contextoB, (p) => p.golesFavor), ponderada(contextoA, (p) => p.golesContra));
      const mediaCornersA = combinar(ponderada(filasA, (p) => p.cornersFavor), ponderada(filasB, (p) => p.cornersContra));
      const mediaCornersB = combinar(ponderada(filasB, (p) => p.cornersFavor), ponderada(filasA, (p) => p.cornersContra));
      // Lineas base por defecto medidas sobre los 33.188 partidos de datos/.
      golesA = this.encoger(mediaGolesA, base?.golesLocal ?? 1.53, encogimiento);
      golesB = this.encoger(mediaGolesB, base?.golesVisitante ?? 1.20, encogimiento);
      cornersA = this.encoger(mediaCornersA, base?.cornersLocal ?? 4.85, encogimiento);
      cornersB = this.encoger(mediaCornersB, base?.cornersVisitante ?? 4.47, encogimiento);
      tirosPuertaA = this.encoger(ponderada(filasA, (p) => p.tirosPuerta), base?.tirosPuertaLocal ?? 4.3, encogimiento);
      tirosPuertaB = this.encoger(ponderada(filasB, (p) => p.tirosPuerta), base?.tirosPuertaVisitante ?? 4.0, encogimiento);
      // Tarjetas: las que ve cada uno cruzadas con las que provoca el rival.
      tarjetasA = this.encoger(combinar(ponderada(filasA, (p) => p.tarjetas), ponderada(filasB, (p) => p.tarjetasContra)),
        base?.tarjetasLocal ?? 2.15, encogimiento);
      tarjetasB = this.encoger(combinar(ponderada(filasB, (p) => p.tarjetas), ponderada(filasA, (p) => p.tarjetasContra)),
        base?.tarjetasVisitante ?? 2.40, encogimiento);
      comparabilidad = this.comparabilidadMuestras(contextoA, contextoB, cruces);
      origen = "medias";
    }
    if (!Number.isFinite(tarjetasA) || !Number.isFinite(tarjetasB)) { tarjetasA = null; tarjetasB = null; }
    fraccionPrimera = fraccionPrimera ?? base?.fraccionPrimeraParte ?? 0.44;

    const confianza = this.confianzaProyeccion(ratings, comparabilidad);
    const resultado = this.probabilidadesResultado(golesA, golesB, { cruces, pesoMaximoH2H, confianza, origen });
    // Sin correccion de marcadores bajos: es un efecto de los goles, no de los
    // corners ni de los remates.
    const mercadoCorners = this.mercadosPoisson(cornersA, cornersB,
      { maximo: 24, rho: 0, dispersion: this.DISPERSION.corners });
    const mercadoTiros = this.mercadosPoisson(tirosPuertaA, tirosPuertaB,
      { maximo: 24, rho: 0, dispersion: this.DISPERSION.tiros });
    const mercadoTarjetas = this.mercadosPoisson(tarjetasA, tarjetasB,
      { maximo: 20, rho: 0, dispersion: this.DISPERSION.tarjetas });
    // Primera parte: las mismas dos tasas de gol, recortadas a la fraccion de
    // goles que la competicion marca antes del descanso (0,43 de media).
    const golesPrimeraA = Number.isFinite(golesA) ? golesA * fraccionPrimera : null;
    const golesPrimeraB = Number.isFinite(golesB) ? golesB * fraccionPrimera : null;
    const primeraParte = this.mercadosPoisson(golesPrimeraA, golesPrimeraB, { maximo: 10, rho: 0 });

    return {
      golesA, golesB, totalGoles: golesA == null || golesB == null ? null : golesA + golesB,
      cornersA, cornersB, totalCorners: cornersA == null || cornersB == null ? null : cornersA + cornersB,
      tirosA, tirosB, totalTiros: tirosA === null || tirosB === null ? null : tirosA + tirosB,
      tirosPuertaA, tirosPuertaB,
      totalTirosPuerta: tirosPuertaA === null || tirosPuertaB === null ? null : tirosPuertaA + tirosPuertaB,
      probGoles: resultado ? this.probabilidadSobre(resultado.totales, lineaGoles) : null,
      probCorners: mercadoCorners ? this.probabilidadSobre(mercadoCorners.totales, lineaCorners) : null,
      probAmbos: resultado ? resultado.ambos : null,
      resultado,
      distribucionCorners: mercadoCorners,
      distribucionTiros: mercadoTiros,
      tarjetasA, tarjetasB,
      totalTarjetas: tarjetasA === null || tarjetasB === null ? null : tarjetasA + tarjetasB,
      distribucionTarjetas: mercadoTarjetas,
      golesPrimeraA, golesPrimeraB, fraccionPrimera,
      primeraParte,
      origen,
      // Cuotas de la casa con las que se mezclaron las tasas (Modelo.proyectar)
      mercado: ratings?.mercado ?? null,
      confianza,
      comparabilidad,
      muestraResultadoA: contextoA.length,
      muestraResultadoB: contextoB.length,
      usaContextoLocal: filasResultadoA.length >= 3,
      usaContextoVisita: filasResultadoB.length >= 3,
      lineaGoles, lineaCorners,
    };
  },

  /** Compara el partido mas reciente de cada equipo contra los mismos rivales. */
  rivalesComunes(filasA, filasB, limite = 30) {
    const ultimos = (filas) => {
      const mapa = new Map();
      for (const fila of filas.slice(0, limite)) {
        const clave = String(fila.idRival || fila.rival || "");
        if (clave && !mapa.has(clave)) mapa.set(clave, fila);
      }
      return mapa;
    };
    const a = ultimos(filasA);
    const b = ultimos(filasB);
    const puntos = (resultado) => resultado === "W" ? 3 : resultado === "D" ? 1 : 0;
    const rivales = [...a.keys()].filter((clave) => b.has(clave)).map((clave) => {
      const filaA = a.get(clave);
      const filaB = b.get(clave);
      return {
        id: clave,
        nombre: filaA.rival || filaB.rival,
        a: filaA,
        b: filaB,
        puntosA: puntos(filaA.resultado),
        puntosB: puntos(filaB.resultado),
      };
    }).sort((x, y) => Math.max(y.a.fecha, y.b.fecha) - Math.max(x.a.fecha, x.b.fecha));
    return {
      rivales,
      puntosA: rivales.reduce((s, r) => s + r.puntosA, 0),
      puntosB: rivales.reduce((s, r) => s + r.puntosB, 0),
    };
  },

  /** Ranking de forma dentro de una competicion. Cada equipo aporta solamente
      sus N partidos mas recientes para que calendarios desiguales sean comparables. */
  rankingCompeticion(datos, limite = 10, categoria = "forma") {
    if (!datos?.partidos) return [];
    const porEquipo = new Map();
    const agregar = (partido, propio, rival, enCasa) => {
      if (partido.estado !== "jugado" || propio.goles === null || rival.goles === null) return;
      const fila = {
        fecha: new Date(partido.fecha), enCasa,
        golesFavor: Number(propio.goles), golesContra: Number(rival.goles),
        resultado: propio.goles > rival.goles ? "W" : propio.goles < rival.goles ? "L" : "D",
        cornersFavor: propio.estadisticas?.corners ?? null,
        cornersContra: rival.estadisticas?.corners ?? null,
        tiros: propio.estadisticas?.tiros ?? null,
        tirosPuerta: propio.estadisticas?.tirosPuerta ?? null,
        tarjetas: Number.isFinite(propio.estadisticas?.amarillas) && Number.isFinite(propio.estadisticas?.rojas)
          ? propio.estadisticas.amarillas + propio.estadisticas.rojas : null,
        goles1t: propio.estadisticas?.goles1t ?? null,
      };
      const clave = String(propio.id);
      if (!porEquipo.has(clave)) porEquipo.set(clave, { equipo: propio, filas: [] });
      porEquipo.get(clave).filas.push(fila);
    };
    for (const partido of datos.partidos) {
      agregar(partido, partido.local, partido.visitante, true);
      agregar(partido, partido.visitante, partido.local, false);
    }
    const promedio = (filas, selector) => {
      const valores = filas.map(selector).filter(Number.isFinite);
      return valores.length ? valores.reduce((s, v) => s + v, 0) / valores.length : null;
    };
    return [...porEquipo.values()].map(({ equipo, filas }) => {
      const muestra = filas.sort((a, b) => b.fecha - a.fecha).slice(0, limite);
      const v = muestra.filter((f) => f.resultado === "W").length;
      const e = muestra.filter((f) => f.resultado === "D").length;
      const gf = muestra.reduce((s, f) => s + f.golesFavor, 0);
      const gc = muestra.reduce((s, f) => s + f.golesContra, 0);
      const conCorners = muestra.filter((f) => Number.isFinite(f.cornersFavor) && Number.isFinite(f.cornersContra));
      const valoresGoles = muestra.map((f) => f.golesFavor);
      const mediaGoles = gf / Math.max(1, muestra.length);
      const desviacionGoles = Math.sqrt(valoresGoles.reduce((s, v) => s + (v - mediaGoles) ** 2, 0) / Math.max(1, valoresGoles.length));
      return {
        id: String(equipo.id), nombre: equipo.nombre, abreviatura: equipo.abreviatura, escudo: equipo.escudo,
        pj: muestra.length, v, e, d: muestra.length - v - e, puntos: v * 3 + e,
        ppp: muestra.length ? (v * 3 + e) / muestra.length : 0, gf, gc, dg: gf - gc,
        corners: promedio(muestra, (f) => f.cornersFavor), tiros: promedio(muestra, (f) => f.tiros),
        tirosPuerta: promedio(muestra, (f) => f.tirosPuerta),
        tarjetas: promedio(muestra, (f) => f.tarjetas),
        goles1t: promedio(muestra, (f) => f.goles1t),
        consistencia: Math.max(0, 100 - desviacionGoles * 30),
        over25: muestra.length ? muestra.filter((f) => f.golesFavor + f.golesContra > 2.5).length * 100 / muestra.length : 0,
        over95Corners: conCorners.length ? conCorners.filter((f) => f.cornersFavor + f.cornersContra > 9.5).length * 100 / conCorners.length : null,
      };
    }).filter((fila) => fila.pj >= Math.min(3, limite))
      .sort((a, b) => {
        const valor = (fila) => ({
          forma: fila.ppp, ataque: fila.gf / fila.pj, defensa: -fila.gc / fila.pj,
          tiros: fila.tiros ?? -1, corners: fila.corners ?? -1, consistencia: fila.consistencia,
          tarjetas: fila.tarjetas ?? -1, primeraParte: fila.goles1t ?? -1,
        })[categoria] ?? fila.ppp;
        return valor(b) - valor(a) || b.dg / b.pj - a.dg / a.pj;
      })
      .map((fila, indice) => ({ ...fila, posicion: indice + 1 }));
  },

  /* ---------- Catalogo de mercados ----------
     Todo lo que el modelo sabe decir de un partido, agrupado por familia y,
     dentro de cada familia, por LINEA. Cada linea trae sus dos direcciones
     —mas de / menos de—, de modo que la interfaz siempre puede enseñar el lado
     que esta por encima del 50 %: son complementarios y suman 100.

     Cada opcion trae su probabilidad, la del ESCENARIO NEUTRAL de esa
     competicion —dos equipos medios— y la diferencia entre las dos. Medir la
     ventaja contra el escenario neutral, y no contra una frecuencia historica
     tabulada mercado a mercado, vale para cualquier linea sin anotarla antes y
     compara peras con peras: ambas cifras salen de la misma rejilla. */

  /** Probabilidad de que UN equipo pase de una linea. */
  probabilidadEquipo(lambda, linea, dispersion = null) {
    if (!Number.isFinite(lambda)) return null;
    const distribucion = this.distribucionConteo(lambda, 25, dispersion);
    const masa = distribucion.reduce((suma, p) => suma + p, 0);
    const porEncima = distribucion.reduce((suma, p, valor) => valor > linea ? suma + p : suma, 0);
    return masa ? (porEncima / masa) * 100 : null;
  },

  /** Lineas por defecto de cada familia. Se pueden sustituir desde fuera. */
  LINEAS: {
    goles: [1.5, 2.5, 3.5],
    corners: [8.5, 9.5, 10.5, 11.5],
    cornersEquipo: [3.5, 4.5, 5.5],
    tiros: [6.5, 7.5, 8.5],
    tirosEquipo: [2.5, 3.5, 4.5],
    tarjetas: [3.5, 4.5, 5.5],
    tarjetasEquipo: [1.5, 2.5],
    primeraParte: [0.5, 1.5],
  },

  /** Escenario de dos equipos medios cuando no hay modelo publicado. */
  REFERENCIA: {
    golesLocal: 1.53, golesVisitante: 1.20,
    cornersLocal: 4.85, cornersVisitante: 4.47,
    tirosPuertaLocal: 4.30, tirosPuertaVisitante: 4.00,
    tarjetasLocal: 2.15, tarjetasVisitante: 2.40,
    fraccionPrimeraParte: 0.44,
  },

  /** Las distribuciones del escenario neutral, una por metrica. */
  _basesNeutras(referencia) {
    const f = referencia.fraccionPrimeraParte ?? this.REFERENCIA.fraccionPrimeraParte;
    const tarjetasL = referencia.tarjetasLocal ?? this.REFERENCIA.tarjetasLocal;
    const tarjetasV = referencia.tarjetasVisitante ?? this.REFERENCIA.tarjetasVisitante;
    return {
      resultado: this.mercadosPoisson(referencia.golesLocal, referencia.golesVisitante),
      corners: this.mercadosPoisson(referencia.cornersLocal, referencia.cornersVisitante,
        { maximo: 24, rho: 0, dispersion: this.DISPERSION.corners }),
      tiros: this.mercadosPoisson(referencia.tirosPuertaLocal, referencia.tirosPuertaVisitante,
        { maximo: 24, rho: 0, dispersion: this.DISPERSION.tiros }),
      tarjetas: this.mercadosPoisson(tarjetasL, tarjetasV,
        { maximo: 20, rho: 0, dispersion: this.DISPERSION.tarjetas }),
      primera: this.mercadosPoisson(referencia.golesLocal * f, referencia.golesVisitante * f, { maximo: 10, rho: 0 }),
      tarjetasLocal: tarjetasL, tarjetasVisitante: tarjetasV,
    };
  },

  /** Construye las familias de mercados de un partido ya proyectado. */
  mercadosDelPartido(proyeccion, neutro = null, opciones = {}) {
    const {
      nombreLocal = "Local",
      nombreVisitante = "Visitante",
      lineas = this.LINEAS,
    } = opciones;
    if (!proyeccion?.resultado) return [];

    // Escenario de referencia: dos equipos medios de esta competicion.
    const referencia = neutro || this.REFERENCIA;
    const base = this._basesNeutras(referencia);

    const opcion = (clave, nombre, probabilidad, probabilidadBase) => {
      if (!Number.isFinite(probabilidad) || !Number.isFinite(probabilidadBase)) return null;
      return {
        clave, nombre,
        probabilidad,
        base: probabilidadBase,
        ventaja: probabilidad - probabilidadBase,
        cuotaJusta: probabilidad > 0 ? 100 / probabilidad : null,
      };
    };

    /** Las dos direcciones de una linea, a partir de la probabilidad de superarla. */
    const parLinea = (prefijo, etiquetaMas, etiquetaMenos, linea, encima, encimaBase) => {
      const mas = opcion(`${prefijo}+${linea}`, etiquetaMas, encima, encimaBase);
      const menos = opcion(`${prefijo}-${linea}`, etiquetaMenos, 100 - encima, 100 - encimaBase);
      return [mas, menos].filter(Boolean);
    };

    const familias = [];
    const agregar = (clave, nombre, nota, grupos) => {
      const conOpciones = grupos
        .map((grupo) => ({ ...grupo, opciones: grupo.opciones.filter(Boolean) }))
        .filter((grupo) => grupo.opciones.length);
      if (!conOpciones.length) return;
      const planas = conOpciones.flatMap((grupo) => grupo.opciones);
      familias.push({
        clave, nombre, nota,
        // `lineas` es null en las familias sin linea (resultado, ambos marcan)
        lineas: conOpciones[0].valor === undefined ? null : conOpciones,
        opciones: planas,
        mejorVentaja: [...planas].sort((a, b) => b.ventaja - a.ventaja)[0],
        mejorProbabilidad: [...planas].sort((a, b) => b.probabilidad - a.probabilidad)[0],
      });
    };

    /* --- resultado --- */
    const r = proyeccion.resultado;
    agregar("resultado", "Resultado", "quién gana el partido", [{
      opciones: [
        opcion("victoriaLocal", `Gana ${nombreLocal}`, r.victoriaA, base.resultado.victoriaA),
        opcion("empate", "Empate", r.empate, base.resultado.empate),
        opcion("victoriaVisitante", `Gana ${nombreVisitante}`, r.victoriaB, base.resultado.victoriaB),
      ],
    }]);

    /* --- linea de goles --- */
    agregar("goles", "Goles", `${this.numeroCorto(proyeccion.totalGoles)} goles esperados`,
      lineas.goles.map((linea) => ({
        valor: linea,
        etiqueta: `Línea ${this.textoLinea(linea)}`,
        opciones: parLinea(
          "goles",
          `Más de ${this.textoLinea(linea)} goles`,
          `Menos de ${this.textoLinea(linea)} goles`,
          linea,
          this.probabilidadSobre(r.totales, linea),
          this.probabilidadSobre(base.resultado.totales, linea),
        ),
      })));

    /* --- ambos marcan --- */
    agregar("ambos", "Ambos marcan", "los dos equipos ven puerta", [{
      opciones: [
        opcion("ambosSi", "Ambos marcan", r.ambos, base.resultado.ambos),
        opcion("ambosNo", "No marcan los dos", 100 - r.ambos, 100 - base.resultado.ambos),
      ],
    }]);

    /* --- corners --- */
    const cor = proyeccion.distribucionCorners;
    if (cor) {
      agregar("corners", "Córners", `${this.numeroCorto(proyeccion.totalCorners)} córners esperados`,
        lineas.corners.map((linea) => ({
          valor: linea,
          etiqueta: `Línea ${this.textoLinea(linea)}`,
          opciones: parLinea(
            "corners",
            `Más de ${this.textoLinea(linea)} córners`,
            `Menos de ${this.textoLinea(linea)} córners`,
            linea,
            this.probabilidadSobre(cor.totales, linea),
            this.probabilidadSobre(base.corners.totales, linea),
          ),
        })));

      agregar("cornersEquipo", "Córners por equipo", "córners de cada lado",
        lineas.cornersEquipo.map((linea) => ({
          valor: linea,
          etiqueta: `Línea ${this.textoLinea(linea)}`,
          opciones: [
            ...parLinea(
              "cornersLocal",
              `${nombreLocal}: más de ${this.textoLinea(linea)} córners`,
              `${nombreLocal}: menos de ${this.textoLinea(linea)} córners`,
              linea,
              this.probabilidadEquipo(proyeccion.cornersA, linea, this.DISPERSION.corners),
              this.probabilidadEquipo(referencia.cornersLocal, linea, this.DISPERSION.corners),
            ),
            ...parLinea(
              "cornersVisitante",
              `${nombreVisitante}: más de ${this.textoLinea(linea)} córners`,
              `${nombreVisitante}: menos de ${this.textoLinea(linea)} córners`,
              linea,
              this.probabilidadEquipo(proyeccion.cornersB, linea, this.DISPERSION.corners),
              this.probabilidadEquipo(referencia.cornersVisitante, linea, this.DISPERSION.corners),
            ),
          ],
        })));
    }

    /* --- tiros a puerta --- */
    const tir = proyeccion.distribucionTiros;
    if (tir) {
      agregar("tiros", "Tiros a puerta", `${this.numeroCorto(proyeccion.totalTirosPuerta)} esperados entre los dos`,
        lineas.tiros.map((linea) => ({
          valor: linea,
          etiqueta: `Línea ${this.textoLinea(linea)}`,
          opciones: parLinea(
            "tiros",
            `Más de ${this.textoLinea(linea)} tiros a puerta`,
            `Menos de ${this.textoLinea(linea)} tiros a puerta`,
            linea,
            this.probabilidadSobre(tir.totales, linea),
            this.probabilidadSobre(base.tiros.totales, linea),
          ),
        })));

      agregar("tirosEquipo", "Tiros por equipo", "remates entre los tres palos de cada lado",
        lineas.tirosEquipo.map((linea) => ({
          valor: linea,
          etiqueta: `Línea ${this.textoLinea(linea)}`,
          opciones: [
            ...parLinea(
              "tirosLocal",
              `${nombreLocal}: más de ${this.textoLinea(linea)} a puerta`,
              `${nombreLocal}: menos de ${this.textoLinea(linea)} a puerta`,
              linea,
              this.probabilidadEquipo(proyeccion.tirosPuertaA, linea, this.DISPERSION.tiros),
              this.probabilidadEquipo(referencia.tirosPuertaLocal, linea, this.DISPERSION.tiros),
            ),
            ...parLinea(
              "tirosVisitante",
              `${nombreVisitante}: más de ${this.textoLinea(linea)} a puerta`,
              `${nombreVisitante}: menos de ${this.textoLinea(linea)} a puerta`,
              linea,
              this.probabilidadEquipo(proyeccion.tirosPuertaB, linea, this.DISPERSION.tiros),
              this.probabilidadEquipo(referencia.tirosPuertaVisitante, linea, this.DISPERSION.tiros),
            ),
          ],
        })));
    }

    /* --- tarjetas --- */
    const tar = proyeccion.distribucionTarjetas;
    if (tar) {
      agregar("tarjetas", "Tarjetas", `${this.numeroCorto(proyeccion.totalTarjetas)} tarjetas esperadas`,
        lineas.tarjetas.map((linea) => ({
          valor: linea,
          etiqueta: `Línea ${this.textoLinea(linea)}`,
          opciones: parLinea("tarjetas",
            `Más de ${this.textoLinea(linea)} tarjetas`, `Menos de ${this.textoLinea(linea)} tarjetas`,
            linea, this.probabilidadSobre(tar.totales, linea), this.probabilidadSobre(base.tarjetas.totales, linea)),
        })));
      agregar("tarjetasEquipo", "Tarjetas por equipo", "amarillas + rojas de cada lado",
        lineas.tarjetasEquipo.map((linea) => ({
          valor: linea,
          etiqueta: `Línea ${this.textoLinea(linea)}`,
          opciones: [
            ...parLinea("tarjetasLocal",
              `${nombreLocal}: más de ${this.textoLinea(linea)} tarjetas`,
              `${nombreLocal}: menos de ${this.textoLinea(linea)} tarjetas`, linea,
              this.probabilidadEquipo(proyeccion.tarjetasA, linea, this.DISPERSION.tarjetas),
              this.probabilidadEquipo(base.tarjetasLocal, linea, this.DISPERSION.tarjetas)),
            ...parLinea("tarjetasVisitante",
              `${nombreVisitante}: más de ${this.textoLinea(linea)} tarjetas`,
              `${nombreVisitante}: menos de ${this.textoLinea(linea)} tarjetas`, linea,
              this.probabilidadEquipo(proyeccion.tarjetasB, linea, this.DISPERSION.tarjetas),
              this.probabilidadEquipo(base.tarjetasVisitante, linea, this.DISPERSION.tarjetas)),
          ],
        })));
    }

    /* --- primera parte --- */
    const pp = proyeccion.primeraParte;
    if (pp) {
      agregar("primeraParte", "1ª parte", `${this.numeroCorto((proyeccion.golesPrimeraA ?? 0) + (proyeccion.golesPrimeraB ?? 0))} goles antes del descanso`,
        lineas.primeraParte.map((linea) => ({
          valor: linea,
          etiqueta: `Línea ${this.textoLinea(linea)}`,
          opciones: parLinea("golesPrimera",
            `1ª parte: más de ${this.textoLinea(linea)} goles`, `1ª parte: menos de ${this.textoLinea(linea)} goles`,
            linea, this.probabilidadSobre(pp.totales, linea), this.probabilidadSobre(base.primera.totales, linea)),
        })));
      agregar("descanso", "Descanso", "quién gana al medio tiempo", [{
        opciones: [
          opcion("descansoLocal", `Descanso: gana ${nombreLocal}`, pp.victoriaA, base.primera.victoriaA),
          opcion("descansoEmpate", "Descanso: empate", pp.empate, base.primera.empate),
          opcion("descansoVisitante", `Descanso: gana ${nombreVisitante}`, pp.victoriaB, base.primera.victoriaB),
        ],
      }]);
    }

    return familias;
  },

  /* ---------- Explorador de lineas ----------
     La version web de la «curva % por línea» de la app Android: para cada
     mercado, la probabilidad de superar TODAS las lineas de su rango, junto a
     la del escenario neutral. Sirve para ver de un vistazo donde esta el filo
     (la ultima linea que aguanta por encima del 50 %) y cuanto se aparta el
     partido de lo normal en su liga en cada tramo. */
  RANGOS: {
    goles: [0.5, 6.5], corners: [5.5, 14.5], tiros: [3.5, 13.5], tarjetas: [1.5, 8.5],
    primeraParte: [0.5, 3.5], cornersEquipo: [1.5, 8.5], tirosEquipo: [0.5, 7.5], tarjetasEquipo: [0.5, 4.5],
  },

  exploradorDeLineas(proyeccion, neutro = null, { nombreLocal = "Local", nombreVisitante = "Visitante" } = {}) {
    if (!proyeccion?.resultado) return [];
    const base = this._basesNeutras(neutro || this.REFERENCIA);
    const referencia = neutro || this.REFERENCIA;
    const lineas = ([desde, hasta]) => {
      const salida = [];
      for (let l = desde; l <= hasta + 1e-9; l += 1) salida.push(Number(l.toFixed(1)));
      return salida;
    };
    const total = (clave, nombre, dist, distBase) => dist && distBase ? {
      clave, nombre,
      puntos: lineas(this.RANGOS[clave]).map((linea) => ({
        linea,
        probabilidad: this.probabilidadSobre(dist.totales, linea),
        base: this.probabilidadSobre(distBase.totales, linea),
      })),
    } : null;
    const equipo = (clave, nombre, lambda, lambdaBase, dispersion, rango) => Number.isFinite(lambda) ? {
      clave, nombre,
      puntos: lineas(this.RANGOS[rango]).map((linea) => ({
        linea,
        probabilidad: this.probabilidadEquipo(lambda, linea, dispersion),
        base: this.probabilidadEquipo(lambdaBase, linea, dispersion),
      })),
    } : null;
    return [
      total("goles", "Goles del partido", proyeccion.resultado, base.resultado),
      total("primeraParte", "Goles en la 1ª parte", proyeccion.primeraParte, base.primera),
      total("corners", "Córners del partido", proyeccion.distribucionCorners, base.corners),
      equipo("cornersLocal", `Córners · ${nombreLocal}`, proyeccion.cornersA, referencia.cornersLocal, this.DISPERSION.corners, "cornersEquipo"),
      equipo("cornersVisitante", `Córners · ${nombreVisitante}`, proyeccion.cornersB, referencia.cornersVisitante, this.DISPERSION.corners, "cornersEquipo"),
      total("tarjetas", "Tarjetas del partido", proyeccion.distribucionTarjetas, base.tarjetas),
      equipo("tarjetasLocal", `Tarjetas · ${nombreLocal}`, proyeccion.tarjetasA, base.tarjetasLocal, this.DISPERSION.tarjetas, "tarjetasEquipo"),
      equipo("tarjetasVisitante", `Tarjetas · ${nombreVisitante}`, proyeccion.tarjetasB, base.tarjetasVisitante, this.DISPERSION.tarjetas, "tarjetasEquipo"),
      total("tiros", "Tiros a puerta del partido", proyeccion.distribucionTiros, base.tiros),
      equipo("tirosLocal", `A puerta · ${nombreLocal}`, proyeccion.tirosPuertaA, referencia.tirosPuertaLocal, this.DISPERSION.tiros, "tirosEquipo"),
      equipo("tirosVisitante", `A puerta · ${nombreVisitante}`, proyeccion.tirosPuertaB, referencia.tirosPuertaVisitante, this.DISPERSION.tiros, "tirosEquipo"),
    ].filter(Boolean).map((mercado) => {
      // El filo: la linea mas alta cuyo «más de» sigue por encima del 50 %,
      // y la mas baja cuyo «menos de» lo esta.
      const sobre = mercado.puntos.filter((p) => p.probabilidad >= 50);
      const bajo = mercado.puntos.filter((p) => p.probabilidad < 50);
      return {
        ...mercado,
        filoMas: sobre.length ? sobre[sobre.length - 1] : null,
        filoMenos: bajo.length ? bajo[0] : null,
      };
    });
  },

  /* ---------- Agregados para graficos ---------- */

  /** Goles y tarjetas por tramo de 15 minutos, desde las incidencias con minuto.
      El descuento de cada parte cae en su ultimo tramo (45+ y 90+). */
  TRAMOS: [[1, 15], [16, 30], [31, 45], [46, 60], [61, 75], [76, 130]],

  incidenciasPorTramo(filas) {
    const conDatos = filas.filter((f) => Array.isArray(f.incidencias));
    const tramos = this.TRAMOS.map(([desde, hasta]) => ({
      desde, hasta, etiqueta: hasta > 90 ? `${desde}-90+` : `${desde}-${hasta}`,
      golesFavor: 0, golesContra: 0, tarjetasPropias: 0, tarjetasRival: 0,
    }));
    const tramoDe = (minuto) => tramos.find((t) => minuto >= t.desde && minuto <= t.hasta)
      || (minuto > 45 && minuto < 46 ? tramos[2] : null);
    for (const fila of conDatos) {
      for (const inc of fila.incidencias) {
        const tramo = tramoDe(inc.minuto);
        if (!tramo) continue;
        const esGol = inc.tipo === "g" || inc.tipo === "p" || inc.tipo === "o";
        if (esGol) tramo[inc.propio ? "golesFavor" : "golesContra"]++;
        else if (inc.tipo === "a" || inc.tipo === "r") tramo[inc.propio ? "tarjetasPropias" : "tarjetasRival"]++;
      }
    }
    return { n: conDatos.length, total: filas.length, tramos };
  },

  /* ---------- Partido a partido con una linea ----------
     La pestaña «Gráficas» de la comparativa (la «Líneas» de la app Android):
     una barra por partido reciente de cada equipo, la linea elegida encima y
     cuantas veces la paso. `partes` reparte los totales del partido entre lo
     propio y lo del rival; `modelo` dice que probabilidad da la proyeccion
     del partido de hoy a esa misma linea, para cada lado. */
  METRICAS_PARTIDO: [
    { clave: "golesTotal", nombre: "Goles del partido", corto: "Goles", unidad: "goles", linea: 2.5, rango: [0.5, 6.5],
      partes: (f) => [f.golesFavor, f.golesContra] },
    { clave: "golesFavor", nombre: "Goles marcados", corto: "Marcados", unidad: "goles", linea: 1.5, rango: [0.5, 4.5],
      valor: (f) => f.golesFavor },
    { clave: "golesContra", nombre: "Goles encajados", corto: "Encajados", unidad: "goles", linea: 0.5, rango: [0.5, 4.5],
      valor: (f) => f.golesContra },
    { clave: "ambos", nombre: "Ambos marcan", corto: "Ambos marcan", unidad: "goles", binaria: true,
      partes: (f) => [f.golesFavor, f.golesContra], pasa: (f) => f.golesFavor > 0 && f.golesContra > 0 },
    { clave: "goles1tTotal", nombre: "Goles en la 1ª parte", corto: "1ª parte", unidad: "goles", linea: 0.5, rango: [0.5, 3.5],
      partes: (f) => [f.goles1t, f.goles1tContra] },
    // Sin pestaña propia: sale como gráfica individual bajo «1ª parte».
    { clave: "goles1tFavor", nombre: "Goles propios en la 1ª parte", corto: "1ª parte propios", unidad: "goles", linea: 0.5, rango: [0.5, 2.5],
      valor: (f) => f.goles1t, oculta: true },
    { clave: "cornersTotal", nombre: "Córners del partido", corto: "Córners", unidad: "córners", linea: 9.5, rango: [5.5, 14.5],
      partes: (f) => [f.cornersFavor, f.cornersContra] },
    { clave: "cornersFavor", nombre: "Córners propios", corto: "Córners propios", unidad: "córners", linea: 4.5, rango: [1.5, 9.5],
      valor: (f) => f.cornersFavor },
    { clave: "cornersContra", nombre: "Córners del rival", corto: "Córners rival", unidad: "córners", linea: 4.5, rango: [1.5, 9.5],
      valor: (f) => f.cornersContra },
    { clave: "tirosPuerta", nombre: "Tiros a puerta propios", corto: "A puerta", unidad: "a puerta", linea: 3.5, rango: [0.5, 9.5],
      valor: (f) => f.tirosPuerta },
    { clave: "tiros", nombre: "Tiros totales propios", corto: "Tiros", unidad: "tiros", linea: 11.5, rango: [4.5, 22.5],
      valor: (f) => f.tiros },
    { clave: "tarjetasTotal", nombre: "Tarjetas del partido", corto: "Tarjetas", unidad: "tarjetas", linea: 4.5, rango: [1.5, 9.5],
      partes: (f) => [f.tarjetas, f.tarjetasContra] },
    { clave: "tarjetas", nombre: "Tarjetas propias", corto: "Tarjetas propias", unidad: "tarjetas", linea: 1.5, rango: [0.5, 5.5],
      valor: (f) => f.tarjetas },
  ],

  /** La métrica de un equipo que acompaña a cada total del partido: bajo
      «Goles del partido» van los goles que marcó cada uno, como en la app
      Android. Null si la métrica ya es de un equipo. */
  INDIVIDUAL_DE: { golesTotal: "golesFavor", ambos: "golesFavor", goles1tTotal: "goles1tFavor",
    cornersTotal: "cornersFavor", tarjetasTotal: "tarjetas" },

  metricaPartido(clave) {
    return this.METRICAS_PARTIDO.find((m) => m.clave === clave) || this.METRICAS_PARTIDO[0];
  },

  /** Cada partido de la muestra con su valor y si paso la linea. Un partido
      sin el dato se enseña vacio y no cuenta: un hueco no es «no pasó». */
  seriePorPartido(filas, clave, linea) {
    const metrica = this.metricaPartido(clave);
    const puntos = filas.map((fila) => {
      const partes = metrica.partes ? metrica.partes(fila) : null;
      const valor = partes
        ? (partes.every(Number.isFinite) ? partes[0] + partes[1] : null)
        : (Number.isFinite(metrica.valor(fila)) ? metrica.valor(fila) : null);
      const pasa = valor === null ? null : metrica.binaria ? metrica.pasa(fila) : valor > linea;
      return { fila, valor, partes: partes?.every(Number.isFinite) ? partes : null, pasa };
    });
    const conDato = puntos.filter((p) => p.valor !== null);
    const veces = conDato.filter((p) => p.pasa).length;
    return {
      metrica, linea, puntos,
      n: conDato.length, veces,
      porcentaje: conDato.length ? (veces * 100) / conDato.length : null,
      media: conDato.length ? conDato.reduce((s, p) => s + p.valor, 0) / conDato.length : null,
    };
  },

  /** Lo que da la proyeccion del partido para la misma metrica y linea.
      `lado` "a" es el local de la proyeccion. Null si el modelo no la cubre
      (los tiros totales no se modelan). */
  probabilidadModeloPartido(proyeccion, clave, linea, lado) {
    if (!proyeccion?.resultado) return null;
    const propio = lado === "a";
    const poisson = (lambda) => this.probabilidadEquipo(lambda, linea);
    const conteo = (lambda, dispersion) => this.probabilidadEquipo(lambda, linea, dispersion);
    const valor = {
      golesTotal: () => this.probabilidadSobre(proyeccion.resultado.totales, linea),
      ambos: () => proyeccion.resultado.ambos,
      goles1tTotal: () => proyeccion.primeraParte ? this.probabilidadSobre(proyeccion.primeraParte.totales, linea) : null,
      goles1tFavor: () => poisson(propio ? proyeccion.golesPrimeraA : proyeccion.golesPrimeraB),
      golesFavor: () => poisson(propio ? proyeccion.golesA : proyeccion.golesB),
      golesContra: () => poisson(propio ? proyeccion.golesB : proyeccion.golesA),
      cornersTotal: () => proyeccion.distribucionCorners ? this.probabilidadSobre(proyeccion.distribucionCorners.totales, linea) : null,
      cornersFavor: () => conteo(propio ? proyeccion.cornersA : proyeccion.cornersB, this.DISPERSION.corners),
      cornersContra: () => conteo(propio ? proyeccion.cornersB : proyeccion.cornersA, this.DISPERSION.corners),
      tirosPuerta: () => conteo(propio ? proyeccion.tirosPuertaA : proyeccion.tirosPuertaB, this.DISPERSION.tiros),
      tarjetasTotal: () => proyeccion.distribucionTarjetas ? this.probabilidadSobre(proyeccion.distribucionTarjetas.totales, linea) : null,
      tarjetas: () => conteo(propio ? proyeccion.tarjetasA : proyeccion.tarjetasB, this.DISPERSION.tarjetas),
    }[clave];
    const resultado = valor ? valor() : null;
    return Number.isFinite(resultado) ? resultado : null;
  },

  /* ---------- Rachas ----------
     Las de la app Android (Más → Rachas): 4+ partidos seguidos o 5 de los
     últimos 6. Cada tipo es una prueba sobre una fila; null = el partido no
     trae el dato (no corta ni alarga la racha). */
  TIPOS_RACHA: [
    { clave: "gana", nombre: "Gana", prueba: (f) => f.resultado === "W" },
    { clave: "noPierde", nombre: "No pierde", prueba: (f) => f.resultado !== "L" },
    { clave: "noGana", nombre: "No gana", prueba: (f) => f.resultado !== "W" },
    { clave: "pierde", nombre: "Pierde", prueba: (f) => f.resultado === "L" },
    { clave: "marca", nombre: "Marca", prueba: (f) => f.golesFavor > 0 },
    { clave: "noMarca", nombre: "No marca", prueba: (f) => f.golesFavor === 0 },
    { clave: "porteriaCero", nombre: "Portería a cero", prueba: (f) => f.golesContra === 0 },
    { clave: "encaja", nombre: "Encaja", prueba: (f) => f.golesContra > 0 },
    { clave: "ambos", nombre: "Ambos marcan", prueba: (f) => f.golesFavor > 0 && f.golesContra > 0 },
    { clave: "mas25", nombre: "Más de 2,5 goles", prueba: (f) => f.golesFavor + f.golesContra > 2.5 },
    { clave: "menos25", nombre: "Menos de 2,5 goles", prueba: (f) => f.golesFavor + f.golesContra < 2.5 },
    { clave: "mas95Corners", nombre: "Más de 9,5 córners", prueba: (f) => Number.isFinite(f.cornersFavor) && Number.isFinite(f.cornersContra) ? f.cornersFavor + f.cornersContra > 9.5 : null },
    { clave: "mas45CornersPropios", nombre: "Más de 4,5 córners propios", prueba: (f) => Number.isFinite(f.cornersFavor) ? f.cornersFavor > 4.5 : null },
  ],

  /** Largo de la racha consecutiva y cuántas de las últimas 6 cumplen.
      `filas` del más reciente al más antiguo. */
  _medirRacha(filas, prueba) {
    let seguidas = 0;
    let cortada = false;
    let ultimas = 0, contadas = 0;
    for (const fila of filas) {
      const r = prueba(fila);
      if (r === null) continue;
      if (contadas < 6) { contadas++; if (r) ultimas++; }
      if (!cortada) { if (r) seguidas++; else cortada = true; }
      if (cortada && contadas >= 6) break;
    }
    return { seguidas, ultimas, contadas };
  },

  /** Rachas activas de un equipo. `continuacion` (modelo.json) dice qué pasó
      en toda la base el partido siguiente a rachas del mismo largo. */
  rachasActivas(filas, { continuacion = null, minimo = 4 } = {}) {
    const salida = [];
    for (const tipo of this.TIPOS_RACHA) {
      const { seguidas, ultimas, contadas } = this._medirRacha(filas, tipo.prueba);
      const consecutiva = seguidas >= minimo;
      const casi = !consecutiva && contadas >= 6 && ultimas >= 5;
      if (!consecutiva && !casi) continue;
      const datos = continuacion?.[tipo.clave];
      const tramo = consecutiva && datos ? datos.largos?.[String(Math.min(8, seguidas))] : null;
      salida.push({
        tipo: tipo.clave, nombre: tipo.nombre, seguidas, ultimas, consecutiva,
        texto: consecutiva ? `${seguidas} seguidos` : `${ultimas} de los últimos 6`,
        normal: datos?.normal ?? null,
        siguio: tramo && tramo.n >= 30 ? (tramo.si * 100) / tramo.n : null,
        casos: tramo?.n ?? 0,
      });
    }
    return salida;
  },

  /** Qué pasó tras cada largo de racha en un histórico completo. `listas`:
      por equipo, sus filas del más ANTIGUO al más reciente. Se recorre una
      vez (bd/generar-modelo.js) y se publica en modelo.json. */
  continuacionDeRachas(listas) {
    const salida = {};
    for (const tipo of this.TIPOS_RACHA) {
      const largos = {};
      let si = 0, n = 0;
      for (const filas of listas) {
        let racha = 0;
        for (const fila of filas) {
          const r = tipo.prueba(fila);
          if (r === null) continue;
          n++; if (r) si++;
          if (racha >= 4) {
            const clave = String(Math.min(8, racha));
            largos[clave] = largos[clave] || { n: 0, si: 0 };
            largos[clave].n++;
            if (r) largos[clave].si++;
          }
          racha = r ? racha + 1 : 0;
        }
      }
      salida[tipo.clave] = { normal: n ? Number(((si * 100) / n).toFixed(1)) : null, largos };
    }
    return salida;
  },

  /** Lo normal en una competicion: la vara de medir de cualquier cifra de
      un partido suyo. Solo con partidos jugados y, en cada mercado, solo con
      los que traen el dato — un hueco no cuenta como «no pasó». */
  perfilCompeticion(datos, { desde = null } = {}) {
    const jugados = (datos?.partidos || []).filter((p) => p.estado === "jugado"
      && Number.isFinite(p.local?.goles) && Number.isFinite(p.visitante?.goles)
      && (!desde || new Date(p.fecha) >= desde));
    if (!jugados.length) return null;
    const pct = (lista, prueba) => lista.length ? (lista.filter(prueba).length * 100) / lista.length : null;
    const med = (lista, valor) => lista.length ? lista.reduce((s, p) => s + valor(p), 0) / lista.length : null;
    const est = (p, lado, campo) => p[lado].estadisticas?.[campo];
    const conCorners = jugados.filter((p) => Number.isFinite(est(p, "local", "corners")) && Number.isFinite(est(p, "visitante", "corners")));
    const tarjetas = (p, lado) => {
      const e = p[lado].estadisticas || {};
      return Number.isFinite(e.amarillas) && Number.isFinite(e.rojas) ? e.amarillas + e.rojas : null;
    };
    const conTarjetas = jugados.filter((p) => tarjetas(p, "local") !== null && tarjetas(p, "visitante") !== null);
    const conPrimera = jugados.filter((p) => Number.isFinite(est(p, "local", "goles1t")) && Number.isFinite(est(p, "visitante", "goles1t")));
    const goles = (p) => p.local.goles + p.visitante.goles;
    const corners = (p) => est(p, "local", "corners") + est(p, "visitante", "corners");
    const totalTarjetas = (p) => tarjetas(p, "local") + tarjetas(p, "visitante");
    const golesPrimera = (p) => est(p, "local", "goles1t") + est(p, "visitante", "goles1t");
    // Distribucion del total de goles (0..6+), para el histograma de la liga
    const reparto = Array.from({ length: 7 }, (_, g) => ({
      goles: g === 6 ? "6+" : String(g),
      porcentaje: pct(jugados, (p) => g === 6 ? goles(p) >= 6 : goles(p) === g),
    }));
    return {
      partidos: jugados.length,
      desde: jugados.reduce((m, p) => p.fecha < m ? p.fecha : m, jugados[0].fecha),
      golesPorPartido: med(jugados, goles),
      over25: pct(jugados, (p) => goles(p) > 2.5),
      ambos: pct(jugados, (p) => p.local.goles > 0 && p.visitante.goles > 0),
      local: pct(jugados, (p) => p.local.goles > p.visitante.goles),
      empate: pct(jugados, (p) => p.local.goles === p.visitante.goles),
      visitante: pct(jugados, (p) => p.local.goles < p.visitante.goles),
      reparto,
      partidosCorners: conCorners.length,
      cornersPorPartido: med(conCorners, corners),
      over95Corners: pct(conCorners, (p) => corners(p) > 9.5),
      partidosTarjetas: conTarjetas.length,
      tarjetasPorPartido: med(conTarjetas, totalTarjetas),
      over45Tarjetas: pct(conTarjetas, (p) => totalTarjetas(p) > 4.5),
      partidosPrimera: conPrimera.length,
      fraccionPrimera: conPrimera.length
        ? conPrimera.reduce((s, p) => s + golesPrimera(p), 0) / Math.max(1, conPrimera.reduce((s, p) => s + goles(p), 0))
        : null,
      over05Primera: pct(conPrimera, (p) => golesPrimera(p) > 0.5),
    };
  },

  /** 2,7 para las notas de cabecera. Null se convierte en un guion. */
  numeroCorto(valor) {
    return Number.isFinite(valor) ? valor.toFixed(1).replace(".", ",") : "–";
  },

  /* ---------- Frecuencia observada ----------
     Cuantas veces habria salido cada mercado en la muestra reciente de los dos
     equipos. No entra en el calculo — la probabilidad viene del modelo — pero
     es lo que permite contrastar una cifra con la tabla, que es como funciona
     el resto de la aplicacion. */

  /** Cómo se resuelve cada clave del catálogo sobre una fila ya jugada.
      Devuelve true, false o null cuando ese partido no tiene el dato. */
  MEDIDORES: {
    victoriaLocal: { lado: "a", prueba: (f) => f.resultado === "W" },
    empate: { lado: "ambos", prueba: (f) => f.resultado === "D" },
    victoriaVisitante: { lado: "b", prueba: (f) => f.resultado === "W" },
    ambosSi: { lado: "ambos", prueba: (f) => f.golesFavor > 0 && f.golesContra > 0 },
    ambosNo: { lado: "ambos", prueba: (f) => !(f.golesFavor > 0 && f.golesContra > 0) },
    // Al descanso: sin goles por mitad en ese partido, no cuenta (null).
    descansoLocal: { lado: "a", prueba: (f) => Logica._descanso(f, (a, b) => a > b) },
    descansoEmpate: { lado: "ambos", prueba: (f) => Logica._descanso(f, (a, b) => a === b) },
    descansoVisitante: { lado: "b", prueba: (f) => Logica._descanso(f, (a, b) => a > b) },
  },

  _descanso(fila, comparar) {
    return Number.isFinite(fila.goles1t) && Number.isFinite(fila.goles1tContra)
      ? comparar(fila.goles1t, fila.goles1tContra) : null;
  },

  /** Total de una métrica en un partido, o null si falta algún lado. */
  _total(fila, propia, contraria) {
    const a = fila[propia];
    const b = fila[contraria];
    return Number.isFinite(a) && Number.isFinite(b) ? a + b : null;
  },

  /** Descompone una clave del catálogo: "cornersLocal+4.5" -> familia
      "cornersLocal", dirección "+" y línea 4,5. Null si no lleva línea. */
  partirClave(clave) {
    const encontrado = /^([A-Za-z]+)([+-])([\d.]+)$/.exec(String(clave));
    if (!encontrado) return null;
    const linea = Number(encontrado[3]);
    return Number.isFinite(linea)
      ? { familia: encontrado[1], direccion: encontrado[2], linea }
      : null;
  },

  /** Veces que un mercado se habría cumplido en los últimos partidos.
      `filasA` es el equipo local y `filasB` el visitante. */
  frecuenciaHistorica(clave, filasA, filasB, muestra = 10) {
    const a = filasA.slice(0, muestra);
    const b = filasB.slice(0, muestra);
    const contar = (filas, prueba) => {
      let veces = 0;
      let n = 0;
      for (const fila of filas) {
        const resultado = prueba(fila);
        if (resultado === null) continue;
        n++;
        if (resultado) veces++;
      }
      return { veces, n };
    };
    const sumar = (x, y) => ({ veces: x.veces + y.veces, n: x.n + y.n });

    const fijo = this.MEDIDORES[clave];
    if (fijo) {
      if (fijo.lado === "a") return contar(a, fijo.prueba);
      if (fijo.lado === "b") return contar(b, fijo.prueba);
      return sumar(contar(a, fijo.prueba), contar(b, fijo.prueba));
    }

    const partes = this.partirClave(clave);
    if (!partes) return null;
    const { familia, direccion, linea } = partes;
    // "menos de" es exactamente el complemento de "mas de"
    const orientar = (superada) => superada === null ? null : (direccion === "+" ? superada : !superada);

    // Totales del partido: cuentan los dos equipos, cada uno con su muestra.
    const totales = {
      goles: (f) => this._total(f, "golesFavor", "golesContra"),
      corners: (f) => this._total(f, "cornersFavor", "cornersContra"),
      tiros: (f) => this._total(f, "tirosPuerta", "tirosPuertaContra"),
      tarjetas: (f) => this._total(f, "tarjetas", "tarjetasContra"),
      golesPrimera: (f) => this._total(f, "goles1t", "goles1tContra"),
    };
    if (familia in totales) {
      const prueba = (f) => {
        const total = totales[familia](f);
        return orientar(total === null ? null : total > linea);
      };
      return sumar(contar(a, prueba), contar(b, prueba));
    }

    // De un solo equipo: solo su propia muestra.
    const propios = {
      cornersLocal: ["a", "cornersFavor"],
      cornersVisitante: ["b", "cornersFavor"],
      tirosLocal: ["a", "tirosPuerta"],
      tirosVisitante: ["b", "tirosPuerta"],
      tarjetasLocal: ["a", "tarjetas"],
      tarjetasVisitante: ["b", "tarjetas"],
    };
    if (familia in propios) {
      const [lado, campo] = propios[familia];
      const prueba = (f) => orientar(Number.isFinite(f[campo]) ? f[campo] > linea : null);
      return contar(lado === "a" ? a : b, prueba);
    }
    return null;
  },

  /** Una oportunidad de la jornada, con todos sus mercados.

      Ordena por VENTAJA sobre el escenario neutral de la competicion, no por
      probabilidad a secas. Un 60 % de "más de 2,5 goles" en una liga que ya
      promedia el 60 % no es un hallazgo: es la media disfrazada. Ordenar por
      probabilidad ademas seleccionaba las predicciones peor calibradas, porque
      las mas extremas son las que mas ruido acumulan.

      Devuelve las dos lecturas por separado —`mejor` por ventaja y
      `mejorProbabilidad` por probabilidad bruta— porque responden a preguntas
      distintas: "dónde se aparta el modelo de lo normal" y "qué es lo más
      seguro que puedo decir de este partido".

      `opciones.ratings` y `opciones.neutro` los aporta Modelo; sin ellos el
      calculo sigue funcionando con las medias encogidas de la muestra. */
  radarPartido(filasA, filasB, muestra = 10, opciones = {}) {
    const {
      ratings = null, neutro = null, base = null,
      nombreLocal = "Local", nombreVisitante = "Visitante",
      lineaGoles = 2.5, lineaCorners = 9.5, ventajaMinima = 5,
    } = opciones;
    const a = filasA.slice(0, muestra);
    const b = filasB.slice(0, muestra);
    if (!ratings && (a.length < 3 || b.length < 3)) return null;

    const casa = a.filter((f) => f.enCasa).slice(0, muestra);
    const visita = b.filter((f) => !f.enCasa).slice(0, muestra);
    const proyeccion = this.proyectarPartido(a, b, {
      lineaGoles, lineaCorners,
      filasResultadoA: casa, filasResultadoB: visita,
      ratings, base,
    });
    const resultado = proyeccion.resultado;
    if (!resultado) return null;

    const familias = this.mercadosDelPartido(proyeccion, neutro, { nombreLocal, nombreVisitante });
    // A cada opcion se le adjunta cuantas veces habria salido en la muestra
    // reciente. Es el contraste que permite no creerse el porcentaje a ciegas.
    for (const familia of familias) {
      for (const opcion of familia.opciones) {
        opcion.historico = this.frecuenciaHistorica(opcion.clave, a, b, muestra);
      }
      familia.mejorVentaja = [...familia.opciones].sort((x, y) => y.ventaja - x.ventaja)[0];
      familia.mejorProbabilidad = [...familia.opciones].sort((x, y) => y.probabilidad - x.probabilidad)[0];
    }
    const todas = familias.flatMap((familia) =>
      familia.opciones.map((opcion) => ({ ...opcion, familia: familia.clave, familiaNombre: familia.nombre })));

    const porVentaja = [...todas].sort((x, y) => y.ventaja - x.ventaja);
    const porProbabilidad = [...todas].sort((x, y) => y.probabilidad - x.probabilidad);
    const conVentaja = porVentaja.filter((x) => x.ventaja >= ventajaMinima);

    return {
      ...proyeccion,
      familias,
      mejor: conVentaja[0] || porVentaja[0] || null,
      mejorProbabilidad: porProbabilidad[0] || null,
      // Lo mejor de cada familia, para que la ficha no enseñe solo un mercado
      destacados: familias.map((familia) => ({ ...familia.mejorVentaja, familia: familia.clave, familiaNombre: familia.nombre })),
      hayVentaja: conVentaja.length > 0,
      confianza: proyeccion.confianza.etiqueta,
      confianzaNumerica: proyeccion.confianza.porcentaje,
      motivoConfianza: proyeccion.confianza.motivo,
      muestraA: a.length,
      muestraB: b.length,
      distribucionGoles: {
        ...this.distribucionTotales(resultado.totales),
        marcadores: resultado.marcadores,
      },
    };
  },

  /** Resuelve cualquier clave del catalogo contra un partido ya jugado
      { golesLocal, golesVisitante, cornersLocal, …, tarjetasLocal, golesPrimeraLocal… }.
      Devuelve true, false o null si el partido no trae el dato. La usan el
      backtest (bd/comun.js) y el seguimiento de picks: una sola regla. */
  resolverClave(clave, p) {
    const hayPrimera = Number.isFinite(p.golesPrimeraLocal) && Number.isFinite(p.golesPrimeraVisitante);
    const fijos = {
      victoriaLocal: p.golesLocal > p.golesVisitante,
      empate: p.golesLocal === p.golesVisitante,
      victoriaVisitante: p.golesLocal < p.golesVisitante,
      ambosSi: p.golesLocal > 0 && p.golesVisitante > 0,
      ambosNo: !(p.golesLocal > 0 && p.golesVisitante > 0),
      descansoLocal: hayPrimera ? p.golesPrimeraLocal > p.golesPrimeraVisitante : null,
      descansoEmpate: hayPrimera ? p.golesPrimeraLocal === p.golesPrimeraVisitante : null,
      descansoVisitante: hayPrimera ? p.golesPrimeraLocal < p.golesPrimeraVisitante : null,
    };
    if (clave in fijos) return fijos[clave];

    const partes = this.partirClave(clave);
    if (!partes) return null;
    const { familia, direccion, linea } = partes;
    const par = (a, b) => Number.isFinite(a) && Number.isFinite(b);
    const hayCorners = par(p.cornersLocal, p.cornersVisitante);
    const hayTiros = par(p.tirosPuertaLocal, p.tirosPuertaVisitante);
    const hayTarjetas = par(p.tarjetasLocal, p.tarjetasVisitante);
    const valores = {
      goles: p.golesLocal + p.golesVisitante,
      golesPrimera: hayPrimera ? p.golesPrimeraLocal + p.golesPrimeraVisitante : null,
      corners: hayCorners ? p.cornersLocal + p.cornersVisitante : null,
      cornersLocal: hayCorners ? p.cornersLocal : null,
      cornersVisitante: hayCorners ? p.cornersVisitante : null,
      tiros: hayTiros ? p.tirosPuertaLocal + p.tirosPuertaVisitante : null,
      tirosLocal: hayTiros ? p.tirosPuertaLocal : null,
      tirosVisitante: hayTiros ? p.tirosPuertaVisitante : null,
      tarjetas: hayTarjetas ? p.tarjetasLocal + p.tarjetasVisitante : null,
      tarjetasLocal: hayTarjetas ? p.tarjetasLocal : null,
      tarjetasVisitante: hayTarjetas ? p.tarjetasVisitante : null,
    };
    const valor = valores[familia];
    if (valor === null || valor === undefined) return null;
    const superada = valor > linea;
    return direccion === "+" ? superada : !superada;
},

  /** Todo lo de una comparativa en JSON, para pegarlo en un chat u otra IA
      (el «Exportar todo en JSON» de la app Android). Falta = null. */
  exportarComparativa(ladoA, ladoB, { cruces = [], proyeccion = null, partido = null, cuotas = null, filtros = {} } = {}) {
    const r = (v, d = 2) => Number.isFinite(v) ? Number(v.toFixed(d)) : null;
    const fila = (f) => ({
      fecha: f.fecha instanceof Date ? f.fecha.toISOString().slice(0, 10) : f.fecha,
      competicion: f.competicion, rival: f.rival, sede: f.enCasa ? "casa" : "fuera",
      resultado: { W: "V", D: "E", L: "D" }[f.resultado] || f.resultado,
      goles: [f.golesFavor, f.golesContra], goles_descanso: Number.isFinite(f.goles1t) ? [f.goles1t, f.goles1tContra] : null,
      corners: Number.isFinite(f.cornersFavor) ? [f.cornersFavor, f.cornersContra] : null,
      tiros: Number.isFinite(f.tiros) ? [f.tiros, f.tirosContra ?? null] : null,
      tiros_puerta: Number.isFinite(f.tirosPuerta) ? [f.tirosPuerta, f.tirosPuertaContra ?? null] : null,
      tarjetas: Number.isFinite(f.tarjetas) ? [f.tarjetas, f.tarjetasContra] : null,
      posesion: r(f.posesion, 1),
    });
    const equipo = (lado) => {
      const p = lado.perfil || this.perfil(lado.filas);
      return {
        nombre: lado.equipo.displayName, id: lado.id,
        resumen: {
          partidos: p.n, victorias: p.victorias, empates: p.empates, derrotas: p.derrotas,
          puntos_por_partido: r(p.puntosPorPartido), goles_favor: r(p.golesFavor), goles_contra: r(p.golesContra),
          corners_favor: r(p.cornersFavor), corners_contra: r(p.cornersContra), tiros: r(p.tiros),
          tiros_contra: r(p.tirosContra), tiros_puerta: r(p.tirosPuerta), posesion: r(p.posesion, 1),
          tarjetas: r(p.tarjetas), tarjetas_contra: r(p.tarjetasContra),
          porterias_a_cero: p.porteriasCero, ambos_marcan: p.ambosMarcan,
        },
        partidos: lado.filas.map(fila),
      };
    };
    let modelo = null;
    if (proyeccion?.resultado) {
      const res = proyeccion.resultado;
      const lineas = (dist, desde, hasta) => {
        if (!dist) return null;
        const salida = {};
        for (let l = desde; l <= hasta; l++) salida[`mas_${l}_5`] = r(this.probabilidadSobre(dist.totales, l + 0.5), 1);
        return salida;
      };
      modelo = {
        origen: proyeccion.origen, confianza: proyeccion.confianza?.etiqueta ?? null,
        mezclado_con_la_casa: Boolean(proyeccion.mercado),
        resultado_1x2: { local: r(res.victoriaA, 1), empate: r(res.empate, 1), visitante: r(res.victoriaB, 1) },
        marcadores_probables: (res.marcadores || []).map((m) => ({ marcador: m.marcador, probabilidad: r(m.probabilidad, 1) })),
        medias_esperadas: {
          goles: [r(proyeccion.golesA), r(proyeccion.golesB)], corners: [r(proyeccion.cornersA), r(proyeccion.cornersB)],
          tiros_puerta: [r(proyeccion.tirosPuertaA), r(proyeccion.tirosPuertaB)], tarjetas: [r(proyeccion.tarjetasA), r(proyeccion.tarjetasB)],
          goles_primera_parte: [r(proyeccion.golesPrimeraA), r(proyeccion.golesPrimeraB)],
        },
        ambos_marcan: r(res.ambos, 1),
        goles: lineas(res, 0, 5), corners: lineas(proyeccion.distribucionCorners, 6, 13),
        tarjetas: lineas(proyeccion.distribucionTarjetas, 2, 7), tiros_puerta: lineas(proyeccion.distribucionTiros, 4, 12),
        primera_parte: lineas(proyeccion.primeraParte, 0, 2),
        modelo_solo_sin_casa: proyeccion.mercado
          ? { goles: [r(proyeccion.mercado.golesModeloLocal), r(proyeccion.mercado.golesModeloVisitante)] } : null,
      };
    }
    const c = cuotas && typeof Mercado !== "undefined" ? Mercado.normalizar(cuotas) : null;
    return {
      formato: 1, generado: new Date().toISOString(), fuente: "MatchData (datos de ESPN y football-data.co.uk)",
      partido: partido ? {
        id: partido.eventId, fecha: partido.fecha instanceof Date ? partido.fecha.toISOString() : partido.fecha,
        nota: "el equipo A juega en casa",
      } : null,
      filtros,
      cuotas_de_la_casa: c ? { proveedor: c.fuente || null, x12: c.x12, mas_menos: c.ou } : null,
      equipo_a: equipo(ladoA), equipo_b: equipo(ladoB),
      enfrentamientos_directos: cruces.map(fila),
      modelo,
    };
  },

  /** Combinada: probabilidad conjunta (producto: partidos distintos son
      independientes), cuota justa, cuota de la casa si todas la tienen y una
      lectura prudente que resta 4 puntos a cada selección (la app Android:
      las señales de 60–80 % prometen unos puntos de más). */
  combinada(selecciones) {
    if (!selecciones.length) return null;
    const conjunta = selecciones.reduce((p, s) => p * (s.probabilidad / 100), 1);
    const prudente = selecciones.reduce((p, s) => p * Math.max(0.01, (s.probabilidad - 4) / 100), 1);
    const cuotas = selecciones.map((s) => s.cuota);
    const casa = cuotas.every((c) => Number.isFinite(c)) ? cuotas.reduce((p, c) => p * c, 1) : null;
    return {
      n: selecciones.length,
      probabilidad: conjunta * 100, prudente: prudente * 100,
      cuotaJusta: 1 / conjunta, cuotaPrudente: 1 / prudente, cuotaCasa: casa,
    };
  },

  /** 2.5 -> "2,5". Las lineas se escriben con coma en toda la interfaz. */
  /** Tres letras que distinguen al equipo: «Real Madrid» MAD, «Real Betis» BET,
      «Manchester City» MCI, «Manchester United» MUN. Sin las siglas de club. */
  abreviarEquipo(nombre) {
    const GENERICAS = new Set(["real", "fc", "cf", "ac", "afc", "as", "sc", "cd", "ud", "sd", "rc", "rcd", "ca", "club",
      "de", "del", "la", "el", "los", "las", "sv", "vfb", "vfl", "tsg", "fsv", "ss", "us", "cp", "fk", "sk", "if", "bk"]);
    const palabras = String(nombre || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .split(/[\s.\-']+/).filter((p) => /[a-z]/i.test(p));
    const utiles = palabras.filter((p) => !GENERICAS.has(p.toLowerCase()) && !/^\d/.test(p));
    const base = utiles.length ? utiles : palabras;
    if (!base.length) return "?";
    const texto = base.length >= 2 && base[0].length > 3 ? base[0][0] + base[1].slice(0, 2) : base[0].slice(0, 3);
    return texto.toUpperCase();
  },

  textoLinea(valor) {
    return String(valor).replace(".", ",");
  },

  /** Perfil completo de un equipo sobre los partidos dados. */
  perfil(filas) {
    const n = filas.length;
    const cuenta = (predicado) => filas.filter(predicado).length;
    const victorias = cuenta((f) => f.resultado === "W");
    const empates = cuenta((f) => f.resultado === "D");
    return {
      n,
      victorias,
      empates,
      derrotas: cuenta((f) => f.resultado === "L"),
      puntosPorPartido: n ? (victorias * 3 + empates) / n : 0,
      golesFavor: this.media(filas, "golesFavor"),
      golesContra: this.media(filas, "golesContra"),
      cornersFavor: this.media(filas, "cornersFavor"),
      cornersContra: this.media(filas, "cornersContra"),
      tiros: this.media(filas, "tiros"),
      tirosContra: this.media(filas, "tirosContra"),
      tirosPuerta: this.media(filas, "tirosPuerta"),
      posesion: this.media(filas, "posesion"),
      tarjetas: this.media(filas, "tarjetas"),
      tarjetasContra: this.media(filas, "tarjetasContra"),
      porteriasCero: cuenta((f) => f.golesContra === 0),
      ambosMarcan: cuenta((f) => f.golesFavor > 0 && f.golesContra > 0),
    };
  },

  /** Promedios y conteos de tiros de un jugador. */
  resumenJugador(partidos) {
    const n = partidos.length;
    const suma = (clave) => partidos.reduce((total, p) => total + p[clave], 0);
    const conteo = (predicado) => partidos.filter(predicado).length;
    return {
      n,
      promedioTiros: n ? suma("tiros") / n : 0,
      promedioPuerta: n ? suma("tirosPuerta") / n : 0,
      goles: suma("goles"),
      asistencias: suma("asistencias"),
      conUnTiro: conteo((p) => p.tiros >= 1),
      conUnTiroPuerta: conteo((p) => p.tirosPuerta >= 1),
      conDosPuerta: conteo((p) => p.tirosPuerta >= 2),
      conGol: conteo((p) => p.goles >= 1),
    };
  },

  /** Calidad del remate y comportamiento reciente frente a una línea.
      Usa únicamente totales publicados por ESPN; no intenta inferir xG. */
  perfilTirosJugador(partidos, clave = "tiros", linea = 1.5) {
    const totalTiros = partidos.reduce((suma, p) => suma + p.tiros, 0);
    const totalPuerta = partidos.reduce((suma, p) => suma + p.tirosPuerta, 0);
    const goles = partidos.reduce((suma, p) => suma + p.goles, 0);
    let rachaLinea = 0;
    for (const partido of partidos) {
      if (partido[clave] <= linea) break;
      rachaLinea++;
    }
    const valores = partidos.map((p) => p[clave]);
    return {
      precision: totalTiros ? (totalPuerta / totalTiros) * 100 : 0,
      conversion: totalTiros ? (goles / totalTiros) * 100 : 0,
      golesPorTiroPuerta: totalPuerta ? (goles / totalPuerta) * 100 : 0,
      rachaLinea,
      sinRematar: partidos.filter((p) => p.tiros === 0).length,
      distribucion: {
        cero: valores.filter((v) => v === 0).length,
        uno: valores.filter((v) => v === 1).length,
        dos: valores.filter((v) => v === 2).length,
        tresMas: valores.filter((v) => v >= 3).length,
      },
    };
  },

  /** Balance y goles de un equipo. */
  resumenEquipo(partidos) {
    const n = partidos.length;
    const suma = (clave) => partidos.reduce((total, p) => total + p[clave], 0);
    return {
      n,
      victorias: partidos.filter((p) => p.resultado === "W").length,
      empates: partidos.filter((p) => p.resultado === "D").length,
      derrotas: partidos.filter((p) => p.resultado === "L").length,
      mediaFavor: n ? suma("golesFavor") / n : 0,
      mediaContra: n ? suma("golesContra") / n : 0,
      mediaTotal: n ? (suma("golesFavor") + suma("golesContra")) / n : 0,
      porteriasCero: partidos.filter((p) => p.golesContra === 0).length,
    };
  },

  /** Medias de corners sobre los partidos que si tienen datos. */
  resumenCorners(filas) {
    const conDatos = filas.filter((f) => f.cornersFavor !== null);
    const n = conDatos.length;
    const suma = (selector) => conDatos.reduce((total, f) => total + selector(f), 0);
    return {
      n,
      sinDatos: filas.length - n,
      mediaFavor: n ? suma((f) => f.cornersFavor) / n : 0,
      mediaContra: n ? suma((f) => f.cornersContra) / n : 0,
      mediaTotal: n ? suma((f) => f.cornersFavor + f.cornersContra) / n : 0,
      conDiezMas: conDatos.filter((f) => f.cornersFavor + f.cornersContra >= 10).length,
    };
  },

  /** Racha actual: partidos seguidos (desde el mas reciente) con el mismo signo. */
  racha(filas) {
    if (!filas.length) return null;
    const gana = (f) => f.resultado === "W";
    const pierde = (f) => f.resultado === "L";

    const contarMientras = (predicado) => {
      let veces = 0;
      for (const fila of filas) {
        if (!predicado(fila)) break;
        veces++;
      }
      return veces;
    };

    const victorias = contarMientras(gana);
    if (victorias >= 2) return { tipo: "victorias", veces: victorias };
    const derrotas = contarMientras(pierde);
    if (derrotas >= 2) return { tipo: "derrotas", veces: derrotas };
    const sinPerder = contarMientras((f) => !pierde(f));
    if (sinPerder >= 3) return { tipo: "sinPerder", veces: sinPerder };
    return null;
  },

  /* ---------- Comparativa ---------- */

  /** Metricas que se enfrentan. `mejor` dice que lado gana: "alto" = mas es
      mejor, "bajo" = menos es mejor, null = solo informativo.
      Se redondea ANTES de comparar para que el ganador marcado coincida
      siempre con los numeros que se ven en pantalla. */
  metricasComparadas(perfilA, perfilB) {
    const definiciones = [
      { clave: "puntosPorPartido", etiqueta: "Puntos por partido", mejor: "alto", decimales: 2 },
      { clave: "golesFavor", etiqueta: "Goles a favor", mejor: "alto", decimales: 2 },
      { clave: "golesContra", etiqueta: "Goles en contra", mejor: "bajo", decimales: 2 },
      { clave: "cornersFavor", etiqueta: "Córners a favor", mejor: "alto", decimales: 1 },
      { clave: "cornersContra", etiqueta: "Córners concedidos", mejor: "bajo", decimales: 1 },
      { clave: "tiros", etiqueta: "Tiros", mejor: "alto", decimales: 1 },
      { clave: "tirosPuerta", etiqueta: "Tiros a puerta", mejor: "alto", decimales: 1 },
      { clave: "posesion", etiqueta: "Posesión (%)", mejor: null, decimales: 1 },
      { clave: "tarjetas", etiqueta: "Tarjetas", mejor: null, decimales: 1 },
    ];
    return definiciones
      .filter(({ clave }) => perfilA[clave] !== null && perfilB[clave] !== null)
      .map((definicion) => {
        const redondear = (valor) => Number(valor.toFixed(definicion.decimales));
        const a = redondear(perfilA[definicion.clave]);
        const b = redondear(perfilB[definicion.clave]);
        let gana = null; // "a" | "b" | null (empate o metrica informativa)
        if (definicion.mejor === "alto" && a !== b) gana = a > b ? "a" : "b";
        if (definicion.mejor === "bajo" && a !== b) gana = a < b ? "a" : "b";
        return { ...definicion, a, b, gana };
      });
  },

  /** Enfrentamientos directos entre los dos equipos, desde las filas de A. */
  enfrentamientos(filasA, idB) {
    return filasA.filter((f) => f.idRival === String(idB));
  },

  /* ---------- Lecturas automaticas ----------
     Frases derivadas de los datos ya calculados. Cada una dice cuantas
     veces de cuantas, para que se pueda contrastar con la tabla. */

  lecturasJugador(partidos, resumen) {
    const lecturas = [];
    const { n } = resumen;
    if (!n) return lecturas;

    const pct = (veces) => Math.round((veces / n) * 100);
    lecturas.push({
      tono: resumen.conUnTiroPuerta / n >= 0.7 ? "bueno" : "neutro",
      texto: `Tiró a puerta en ${resumen.conUnTiroPuerta} de ${n} partidos (${pct(resumen.conUnTiroPuerta)}%).`,
    });
    if (resumen.conDosPuerta) {
      lecturas.push({
        tono: "neutro",
        texto: `Hizo 2 o más tiros a puerta en ${resumen.conDosPuerta} de ${n} (${pct(resumen.conDosPuerta)}%).`,
      });
    }
    const mejor = partidos.reduce((a, b) => (b.tiros > a.tiros ? b : a), partidos[0]);
    lecturas.push({
      tono: "neutro",
      texto: `Su tope fueron ${mejor.tiros} tiros vs ${mejor.rival}.`,
    });
    if (resumen.conGol) {
      lecturas.push({
        tono: "bueno",
        texto: `Marcó en ${resumen.conGol} de ${n} partidos (${resumen.goles} goles en total).`,
      });
    }
    return lecturas;
  },

  lecturasEquipo(filas, resumen) {
    const lecturas = [];
    const { n } = resumen;
    if (!n) return lecturas;

    const racha = this.racha(filas);
    if (racha) {
      const frases = {
        victorias: { texto: `Racha de ${racha.veces} victorias seguidas.`, tono: "bueno" },
        derrotas: { texto: `Racha de ${racha.veces} derrotas seguidas.`, tono: "malo" },
        sinPerder: { texto: `${racha.veces} partidos seguidos sin perder.`, tono: "bueno" },
      };
      lecturas.push(frases[racha.tipo]);
    }

    const masDeDosGoles = this.cuota(filas, (f) => f.golesFavor + f.golesContra >= 3);
    lecturas.push({
      tono: masDeDosGoles.porcentaje >= 60 ? "bueno" : "neutro",
      texto: `Más de 2,5 goles en ${masDeDosGoles.veces} de ${n} partidos (${Math.round(masDeDosGoles.porcentaje)}%).`,
    });

    const ambos = this.cuota(filas, (f) => f.golesFavor > 0 && f.golesContra > 0);
    lecturas.push({
      tono: "neutro",
      texto: `Ambos equipos marcaron en ${ambos.veces} de ${n} (${Math.round(ambos.porcentaje)}%).`,
    });

    if (resumen.porteriasCero) {
      lecturas.push({
        tono: "bueno",
        texto: `Dejó la portería a cero en ${resumen.porteriasCero} de ${n} partidos.`,
      });
    }

    const conPrimera = filas.filter((f) => Number.isFinite(f.goles1t) && Number.isFinite(f.goles1tContra));
    if (conPrimera.length >= 3) {
      const marcaPrimero = this.cuota(conPrimera, (f) => f.goles1t + f.goles1tContra > 0);
      lecturas.push({
        tono: "neutro",
        texto: `Hubo gol antes del descanso en ${marcaPrimero.veces} de ${conPrimera.length} (${Math.round(marcaPrimero.porcentaje)}%).`,
      });
    }
    const conTarjetas = filas.filter((f) => Number.isFinite(f.tarjetas) && Number.isFinite(f.tarjetasContra));
    if (conTarjetas.length >= 3) {
      const muchas = this.cuota(conTarjetas, (f) => f.tarjetas + f.tarjetasContra > 4.5);
      lecturas.push({
        tono: "neutro",
        texto: `Más de 4,5 tarjetas en ${muchas.veces} de ${conTarjetas.length} (${Math.round(muchas.porcentaje)}%).`,
      });
    }
    return lecturas;
  },

  lecturasCorners(filas, resumen) {
    const lecturas = [];
    const conDatos = filas.filter((f) => f.cornersFavor !== null);
    if (!conDatos.length) return lecturas;
    const n = conDatos.length;

    const total = (f) => f.cornersFavor + f.cornersContra;
    for (const linea of [8.5, 9.5, 10.5]) {
      const cuota = this.cuota(conDatos, (f) => total(f) > linea);
      lecturas.push({
        tono: cuota.porcentaje >= 60 ? "bueno" : cuota.porcentaje <= 40 ? "malo" : "neutro",
        texto: `Más de ${String(linea).replace(".", ",")} córners totales en ${cuota.veces} de ${n} (${Math.round(cuota.porcentaje)}%).`,
      });
    }
    const cincoPropios = this.cuota(conDatos, (f) => f.cornersFavor >= 5);
    lecturas.push({
      tono: "neutro",
      texto: `Sacó 5 o más córners en ${cincoPropios.veces} de ${n} (${Math.round(cincoPropios.porcentaje)}%).`,
    });
    return lecturas;
  },

  lecturasComparacion(ladoA, ladoB, metricas, cruces) {
    const lecturas = [];
    const ganadasA = metricas.filter((m) => m.gana === "a").length;
    const ganadasB = metricas.filter((m) => m.gana === "b").length;
    const nombreA = ladoA.equipo.displayName;
    const nombreB = ladoB.equipo.displayName;

    if (ganadasA !== ganadasB) {
      const lider = ganadasA > ganadasB ? nombreA : nombreB;
      lecturas.push({
        tono: "acento",
        texto: `${lider} gana ${Math.max(ganadasA, ganadasB)} de las ${metricas.length} métricas comparadas.`,
      });
    } else {
      lecturas.push({ tono: "neutro", texto: `Igualdad: ${ganadasA} métricas para cada uno.` });
    }

    const golesEsperados = (ladoA.perfil.golesFavor ?? 0) + (ladoB.perfil.golesContra ?? 0);
    const golesEsperadosB = (ladoB.perfil.golesFavor ?? 0) + (ladoA.perfil.golesContra ?? 0);
    lecturas.push({
      tono: "neutro",
      texto: `Sumando el ataque de uno y la defensa del otro salen ${Formato.numero((golesEsperados + golesEsperadosB) / 2, 1)} goles por partido.`,
    });

    const cornersA = ladoA.perfil.cornersFavor;
    const cornersB = ladoB.perfil.cornersFavor;
    if (cornersA !== null && cornersB !== null) {
      lecturas.push({
        tono: "neutro",
        texto: `Entre los dos promedian ${Formato.numero(cornersA + cornersB, 1)} córners a favor por partido.`,
      });
    }

    if (cruces.length) {
      const victoriasA = cruces.filter((c) => c.resultado === "W").length;
      const empatesCruce = cruces.filter((c) => c.resultado === "D").length;
      const victoriasB = cruces.length - victoriasA - empatesCruce;
      const encabezado = cruces.length === 1
        ? "En su único cruce reciente"
        : `En sus ${cruces.length} cruces recientes`;
      const marcador = [
        `${victoriasA} para ${nombreA}`,
        `${empatesCruce} ${empatesCruce === 1 ? "empate" : "empates"}`,
        `${victoriasB} para ${nombreB}`,
      ].join(", ");
      lecturas.push({ tono: "acento", texto: `${encabezado}: ${marcador}.` });
    }
    return lecturas;
  },
};
