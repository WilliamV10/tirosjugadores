"use strict";

/* ============================================================
   App — controlador: estado y flujo
   ============================================================ */
const App = {
  estado: {
    modo: null,             // "tiros" | "partidos" | "corners" | "comparar" | "hoy" | "rankings"
    jugador: null,          // { candidato, id, filas }
    equipo: null,           // { equipo, id, filas }
    duelo: null,            // { a: lado, b: lado }
    agenda: null,           // ligas y partidos del día visible
    agendaDia: 0,           // 0 = hoy, 1 = mañana
    agendas: {},            // agendas normalizadas por fecha; evita repetir peticiones
    agendaLiga: "todas",
    radar: {},              // resultados por fecha, calculados desde JSON local
    modelo: null,           // ratings de ataque y defensa (datos/modelo.json)
    radarMercado: "destaca", // pestaña de mercado abierta en el radar
    radarLinea: null,       // línea elegida dentro de esa pestaña
    radarSolo50: true,      // enseñar solo lo que tiene más del 50 % de pasar
    rankings: null,
    vistaProyeccion: "resultado",
    mercadoLineas: "goles",   // mercado abierto en el explorador de líneas
    calibracionFamilia: null, // mercado abierto en el gráfico de calibración
  },

  init() {
    // Los ratings pesan ~140 kB y los necesita cualquier proyeccion: se piden
    // al arrancar para que ni el radar ni el comparador tengan que esperarlos.
    Promise.all([FuenteLocal.indice(), FuenteLocal.modelo()]).then(([indice, modelo]) => {
      this.estado.modelo = modelo;
      UI.mostrarFuente(indice, modelo);
    });
    for (const boton of UI.refs.modos().querySelectorAll(".modo")) {
      boton.addEventListener("click", () => this.seleccionarModo(boton.dataset.modo));
    }
    UI.refs.formulario().addEventListener("submit", (evento) => {
      evento.preventDefault();
      this.buscar(UI.refs.entrada().value.trim());
    });
    // Los filtros trabajan exclusivamente sobre los datos ya cargados.
    // Cambiarlos nunca debe provocar una nueva peticion a ESPN.
    UI.refs.selector().addEventListener("change", () => this.render());
    UI.refs.selectorSede().addEventListener("change", () => this.render());
    UI.refs.selectorCompeticion().addEventListener("change", () => this.render());
    UI.refs.selectorLinea().addEventListener("change", () => this.render());
    UI.refs.selectorMetricaTiros().addEventListener("change", () => {
      UI.configurarLineas("tiros");
      this.render();
    });
    UI.refs.botonProyeccion().addEventListener("click", () => {
      if (!this.estado.duelo) return;
      this.actualizarTabsProyeccion();
      this.renderProyeccion();
      UI.refs.modalProyeccion().showModal();
    });
    UI.refs.cerrarProyeccion().addEventListener("click", () => UI.refs.modalProyeccion().close());
    for (const select of [UI.refs.selectorProyeccionGoles(), UI.refs.selectorProyeccionCorners()]) {
      select.addEventListener("change", () => this.renderProyeccion());
    }
    for (const tab of UI.refs.tabsProyeccion()) {
      tab.addEventListener("click", () => {
        this.estado.vistaProyeccion = tab.dataset.vista;
        this.actualizarTabsProyeccion();
        this.renderProyeccion();
      });
    }
    UI.refs.modalProyeccion().addEventListener("click", (evento) => {
      if (evento.target === UI.refs.modalProyeccion()) UI.refs.modalProyeccion().close();
    });
  },

  seleccionarModo(modo) {
    if (this.estado.modo === modo) return;
    this.estado.modo = modo;
    UI.activarModo(modo);
    UI.refs.botonProyeccion().disabled = modo !== "comparar" || !this.estado.duelo;
    UI.renderEjemplos(modo, (texto) => {
      UI.refs.entrada().value = texto;
      this.buscar(texto);
    });
    UI.mostrarEstado("");
    UI.limpiar();
    if (modo === "hoy") this.cargarPartidosHoy();
    else if (modo === "rankings") this.cargarRankings();
    else this.render(); // si ya hay datos en cache para este modo, se pintan directamente
  },

  async cargarRankings(slug = null, limite = 10, categoria = null) {
    const indice = await FuenteLocal.indice();
    if (!indice) {
      UI.mostrarEstado("No se encontró el índice JSON publicado.", { error: true });
      return;
    }
    const competiciones = Object.entries(indice.competiciones || {})
      .map(([clave, dato]) => ({ slug: clave, nombre: dato.nombre || clave }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    const elegido = slug || this.estado.rankings?.slug || (competiciones.some((c) => c.slug === "mex.1") ? "mex.1" : competiciones[0]?.slug);
    const categoriaElegida = categoria || this.estado.rankings?.categoria || "forma";
    this.estado.rankings = { competiciones, slug: elegido, limite, categoria: categoriaElegida, filas: [], cargando: true };
    this.render();
    const [datos, modelo] = await Promise.all([
      FuenteLocal.datosCompeticion(elegido),
      this.estado.modelo ? Promise.resolve(this.estado.modelo) : FuenteLocal.modelo(),
    ]);
    this.estado.modelo = modelo;
    // «Lo normal» de la liga se mide sobre los últimos doce meses: tres años
    // mezclarían ascensos, descensos y cambios de reglamento.
    const haceUnAnio = new Date(Date.now() - 365 * 864e5);
    const recientes = new Set((datos?.partidos || [])
      .filter((p) => p.estado === "jugado" && new Date(p.fecha) >= haceUnAnio)
      .flatMap((p) => [String(p.local.id), String(p.visitante.id)]));
    const filas = Logica.rankingCompeticion(datos, limite, categoriaElegida);
    const fuerza = modelo && typeof Modelo !== "undefined"
      ? filas.filter((r) => recientes.has(r.id)).map((r) => {
        const f = Modelo.fuerzaEquipo(modelo, r.id, elegido);
        return f ? { id: r.id, nombre: r.nombre, ...f } : null;
      }).filter(Boolean)
      : [];
    this.estado.rankings = {
      competiciones, slug: elegido, limite, categoria: categoriaElegida,
      filas, cargando: false,
      perfil: Logica.perfilCompeticion(datos, { desde: haceUnAnio }),
      fuerza,
      mediaGoles: modelo && typeof Modelo !== "undefined" ? Modelo.baseGoles(modelo, elegido) : null,
      calibracion: modelo?.calibracion || null,
    };
    this.render();
  },

  async generarRadar(ligaId = "todas") {
    const fecha = this.fechaLocalYmd(this.estado.agendaDia);
    const ligas = (this.estado.agenda || []).filter((liga) => ligaId === "todas" || liga.id === ligaId);
    // Cada ejecución representa exactamente el filtro actual. No conservar
    // resultados de la competición analizada anteriormente.
    this.estado.radar[fecha] = { cargando: true, resultados: {} };
    this.render();
    const muestra = Number(UI.refs.selector().value) || 10;
    const modelo = this.estado.modelo || await FuenteLocal.modelo();
    this.estado.modelo = modelo;
    const resultados = {};
    await Promise.all(ligas.flatMap((liga) => liga.partidos.map(async (partido) => {
      const [filasA, filasB] = await Promise.all([
        FuenteLocal.partidosDeEquipo(partido.local.id),
        FuenteLocal.partidosDeEquipo(partido.visitante.id),
      ]);
      const contexto = this.contextoModelo(modelo, liga.slug, partido.local.id, partido.visitante.id);
      contexto.nombreLocal = partido.local.displayName;
      contexto.nombreVisitante = partido.visitante.displayName;
      // Con ratings basta con conocer a los dos equipos; las filas solo aportan
      // las medias descriptivas de tiros que se enseñan en la ficha.
      const hayMuestra = Array.isArray(filasA) && Array.isArray(filasB);
      const calculo = contexto.ratings || hayMuestra
        ? Logica.radarPartido(filasA || [], filasB || [], muestra, contexto)
        : null;
      const cabecera = {
        partido: `${partido.local.displayName} vs ${partido.visitante.displayName}`,
        competicion: liga.nombre,
      };
      resultados[String(partido.eventId)] = calculo
        ? { ...calculo, ...cabecera }
        : { mejor: null, confianza: "sin muestra", ...cabecera };
    })));
    // Se guarda la muestra con la que se calculó: si el usuario cambia el
    // selector después, la cabecera debe seguir diciendo la verdad.
    this.estado.radar[fecha] = { cargando: false, resultados, muestra, liga: ligaId, calibracion: modelo?.calibracion || null };
    this.render();
  },

  /** Lo que el modelo aporta a una proyeccion: las tasas ya calibradas de los
      dos equipos y el escenario neutral de la competicion, que es la vara con
      la que se mide la ventaja de cada mercado. Sin modelo devuelve todo a null
      y Logica cae en las medias encogidas de la muestra. */
  contextoModelo(modelo, ligaSlug, idLocal, idVisitante) {
    if (!modelo || typeof Modelo === "undefined") return { ratings: null, neutro: null, base: null };
    const neutro = Modelo.neutro(modelo, ligaSlug);
    return {
      ratings: Modelo.proyectar(modelo, { ligaSlug, idLocal, idVisitante }),
      neutro,
      base: neutro,
    };
  },

  fechaLocalYmd(desplazamiento = 0) {
    const fecha = new Date();
    fecha.setDate(fecha.getDate() + desplazamiento);
    return [fecha.getFullYear(), String(fecha.getMonth() + 1).padStart(2, "0"), String(fecha.getDate()).padStart(2, "0")].join("");
  },

  async cargarPartidosHoy() {
    return this.cargarAgenda(0);
  },

  async cargarAgenda(dia = 0) {
    const etiqueta = dia === 1 ? "mañana" : "hoy";
    const fecha = this.fechaLocalYmd(dia);
    this.estado.agendaDia = dia;
    if (this.estado.agendas[fecha]) {
      this.estado.agenda = this.estado.agendas[fecha];
      UI.mostrarEstado("");
      this.render();
      this.subirAAgenda();
      return;
    }
    UI.limpiar();
    UI.mostrarEsqueleto();
    UI.mostrarEstado(`Consultando los partidos de ${etiqueta}…`, { cargando: true });
    try {
      const { resultado: ligas, peticiones, fallos } = await this.midiendo(() => Datos.partidosDelDia(fecha));
      if (!ligas) {
        this.avisarVacio(fallos, `ESPN no devolvió la agenda de ${etiqueta}.`);
        return;
      }
      this.estado.agendas[fecha] = ligas;
      this.estado.agenda = ligas;
      const total = ligas.reduce((suma, liga) => suma + liga.partidos.length, 0);
      if (!total) {
        UI.mostrarEstado(`No hay partidos de fútbol publicados para ${etiqueta}.`);
        this.render();
        this.subirAAgenda();
        return;
      }
      this.anunciarCoste(total, peticiones);
      this.render();
      this.subirAAgenda();
    } catch (error) {
      UI.limpiar();
      UI.mostrarEstado(`Error al cargar la agenda: ${error.message}`, { error: true });
    }
  },

  subirAAgenda() {
    // Al sustituir contenido, algunos navegadores móviles conservan el anclaje inferior.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const resultados = UI.refs.resultados();
      const destino = resultados.getBoundingClientRect().top + window.scrollY - 76;
      window.scrollTo({ top: Math.max(0, destino), behavior: "auto" });
    }));
  },

  async analizarPartidoHoy(partido, liga) {
    const respaldo = (equipo) => ({
      uid: equipo.uid,
      displayName: equipo.displayName,
      abbreviation: equipo.abbreviation,
      defaultLeagueSlug: liga.slug,
      subtitle: liga.nombre,
      image: { default: equipo.logo },
    });
    this.seleccionarModo("comparar");
    UI.refs.selectorSede().value = "partido";
    UI.refs.entrada().value = `${partido.local.displayName} vs ${partido.visitante.displayName}`;
    UI.refs.boton().disabled = true;
    UI.refs.botonProyeccion().disabled = true;
    UI.mostrarEstado("Identificando los equipos y cargando su forma reciente…", { cargando: true });
    try {
      // La agenda indica la competición del partido, pero no siempre la liga
      // habitual del club (p. ej. Leagues Cup). La búsqueda aporta esa liga
      // principal y evita analizar únicamente el torneo del encuentro.
      const resolver = async (equipo) => {
        const local = await FuenteLocal.candidatoPorId(equipo.id);
        if (local) return local;
        const candidatos = await this.candidatosDe(equipo.displayName, "team");
        return candidatos.find((c) => Logica.idDesdeUid(c.uid, "t") === equipo.id)
          || candidatos[0]
          || respaldo(equipo);
      };
      const [local, visitante] = await Promise.all([resolver(partido.local), resolver(partido.visitante)]);
      await this.compararEquipos(local, visitante, { ligaSlug: liga.slug });
    } catch (error) {
      UI.mostrarEstado(`No se pudo analizar el partido: ${error.message}`, { error: true });
    } finally {
      UI.refs.boton().disabled = false;
    }
  },

  /** Ejecuta una tarea contando lo que costó: peticiones hechas y fallos de red. */
  async midiendo(tarea) {
    const peticionesAntes = Cache.peticiones;
    const fallosAntes = Cache.fallos;
    const resultado = await tarea();
    return {
      resultado,
      peticiones: Cache.peticiones - peticionesAntes,
      fallos: Cache.fallos - fallosAntes,
    };
  },

  /** Un resultado vacío puede ser "no hay datos" o "no se pudo conectar":
      hay que decir cuál de los dos, porque el remedio es distinto. */
  avisarVacio(fallos, mensajeSinDatos) {
    UI.limpiar();
    if (fallos > 0) {
      UI.mostrarEstado(
        "No se pudo conectar con ESPN (puede estar limitando las peticiones). Inténtalo de nuevo en unos minutos.",
        { error: true },
      );
    } else {
      UI.mostrarEstado(mensajeSinDatos, { error: true });
    }
  },

  buscar(texto) {
    if (!texto) return;
    if (this.estado.modo === "comparar") return this.compararDesdeTexto(texto);
    return this.buscarComo(texto, CONFIG.modos[this.estado.modo].tipo);
  },

  /** Busca, traduce el nombre si hace falta ("españa" -> "spain") y prioriza:
      la coincidencia exacta gana, y en equipos se ocultan femeninos y
      juveniles a menos que se hayan pedido. */
  async candidatosDe(nombre, tipo) {
    const esEquipo = tipo === "team";
    const consulta = esEquipo ? Logica.aliasDeBusqueda(nombre) : nombre;
    const locales = esEquipo ? await FuenteLocal.buscarEquipos(consulta) : null;
    const encontrados = locales?.length ? locales : await Api.buscar(consulta, tipo);
    return Logica.priorizarCandidatos(encontrados, consulta, { filtrarCategorias: esEquipo });
  },

  async buscarComo(nombre, tipo) {
    UI.limpiar();
    UI.refs.boton().disabled = true;
    UI.mostrarEstado(`Buscando "${nombre}"…`, { cargando: true });
    try {
      const candidatos = await this.candidatosDe(nombre, tipo);
      if (!candidatos.length) {
        const que = tipo === "player" ? "jugador" : "equipo";
        UI.mostrarEstado(`No se encontró ningún ${que} con el nombre "${nombre}".`, { error: true });
        return;
      }
      if (candidatos.length === 1) {
        await this.elegir(candidatos[0]);
        return;
      }
      UI.mostrarEstado("Se encontraron varios resultados — elige uno:");
      UI.renderCandidatos(candidatos, tipo, (candidato) => this.elegir(candidato));
    } catch (error) {
      UI.mostrarEstado(`Error al buscar: ${error.message}`, { error: true });
    } finally {
      UI.refs.boton().disabled = false;
    }
  },

  /** Muestra la lista de candidatos y resuelve con el que elija el usuario. */
  elegirEntre(candidatos, etiqueta) {
    if (candidatos.length === 1) return Promise.resolve(candidatos[0]);
    UI.mostrarEstado(`Varios resultados para "${etiqueta}" — elige uno:`);
    return new Promise((resolver) => {
      UI.renderCandidatos(candidatos, "team", (candidato) => {
        UI.refs.candidatos().replaceChildren();
        resolver(candidato);
      });
    });
  },

  elegir(candidato) {
    return this.estado.modo === "tiros" ? this.elegirJugador(candidato) : this.elegirEquipo(candidato);
  },

  /* ---------- Jugador ---------- */

  async elegirJugador(candidato) {
    const id = Logica.idDesdeUid(candidato.uid, "a");
    if (!id) {
      UI.mostrarEstado("No se pudo obtener el id de este jugador.", { error: true });
      return;
    }
    UI.limpiar();
    UI.mostrarEsqueleto();
    UI.mostrarEstado(`Descargando partidos de ${candidato.displayName}…`, { cargando: true });
    try {
      const jugador = { id, nombre: candidato.displayName, idEquipo: null };
      const { resultado: filas, peticiones, fallos } = await this.midiendo(() => DatosJugadores.partidos(jugador));
      if (!filas) {
        this.avisarVacio(fallos, "ESPN no tiene partidos registrados para este jugador.");
        return;
      }
      if (!filas.length) {
        this.avisarVacio(fallos, "ESPN no tiene estadísticas de partidos para este jugador.");
        return;
      }
      this.estado.jugador = { candidato, id, filas };
      this.anunciarCoste(filas.length, peticiones, "espn");
      this.render();
    } catch (error) {
      UI.limpiar();
      UI.mostrarEstado(`Error al descargar los partidos: ${error.message}`, { error: true });
    }
  },

  /* ---------- Equipo ---------- */

  /** { equipo, id, ligas } — lo que necesita la capa de datos. */
  ladoDeEquipo(candidato, { conAmistosos = true } = {}) {
    const id = Logica.idDesdeUid(candidato.uid, "t");
    if (!id) return null;
    const ligas = Logica.ligasDeEquipo(candidato.defaultLeagueSlug)
      .filter((liga) => conAmistosos || !liga.includes("friendly"));
    return { equipo: candidato, id, ligas };
  },

  /** Partidos que hay que traer como mínimo: los que se van a mostrar. */
  minimoPedido() {
    return Number(UI.refs.selector().value) || 10;
  },

  /** Se precarga una sola vez un conjunto amplio. Así los filtros posteriores
      son instantáneos y no dependen de la red. */
  minimoDescarga() {
    return CONFIG.ventana.precargaEquipos;
  },

  filtroSedeActivo() {
    return UI.refs.selectorSede()?.value || "todos";
  },

  filtrarPorSede(filas, lado = null) {
    const filtro = this.filtroSedeActivo();
    if (filtro === "local") return filas.filter((fila) => fila.enCasa);
    if (filtro === "visita") return filas.filter((fila) => !fila.enCasa);
    if (filtro === "partido" && lado === "a") return filas.filter((fila) => fila.enCasa);
    if (filtro === "partido" && lado === "b") return filas.filter((fila) => !fila.enCasa);
    return filas;
  },

  filtrarCompeticion(filas) {
    const competicion = UI.refs.selectorCompeticion().value;
    return competicion === "todos" ? filas : filas.filter((fila) => fila.competicion === competicion);
  },

  filtrar(filas, { sede = true, lado = null } = {}) {
    const porCompeticion = this.filtrarCompeticion(filas);
    return sede ? this.filtrarPorSede(porCompeticion, lado) : porCompeticion;
  },

  async elegirEquipo(candidato) {
    const lado = this.ladoDeEquipo(candidato);
    if (!lado) {
      UI.mostrarEstado("No se pudo obtener el id de este equipo.", { error: true });
      return;
    }
    UI.limpiar();
    UI.mostrarEsqueleto();
    try {
      const { resultado, peticiones, fallos } = await this.midiendo(() =>
        Datos.partidosDeEquipos([lado], {
          minimo: this.minimoDescarga(),
          alAvanzar: (tramo) => UI.mostrarEstado(
            `Descargando partidos de ${candidato.displayName}… (${tramo === 1 ? "últimos meses" : `ampliando a ${tramo * CONFIG.ventana.meses} meses`})`,
            { cargando: true },
          ),
        })
      );
      const [filas] = resultado.listas;
      if (!filas.length) {
        this.avisarVacio(fallos, "ESPN no tiene partidos recientes para este equipo.");
        return;
      }
      this.estado.equipo = { ...lado, filas, tramosUsados: resultado.tramosUsados };
      this.anunciarCoste(filas.length, peticiones);
      this.render();
    } catch (error) {
      UI.limpiar();
      UI.mostrarEstado(`Error al descargar los partidos: ${error.message}`, { error: true });
    }
  },

  /* ---------- Comparar ---------- */

  async compararDesdeTexto(texto) {
    const partes = Logica.partirDuelo(texto);
    if (!partes) {
      UI.mostrarEstado('Escribe los dos equipos separados por «vs», por ejemplo: "América vs Tigres".', { error: true });
      return;
    }
    const [nombreA, nombreB] = partes;
    UI.refs.botonProyeccion().disabled = true;
    UI.limpiar();
    UI.refs.boton().disabled = true;
    try {
      UI.mostrarEstado(`Buscando "${nombreA}" y "${nombreB}"…`, { cargando: true });
      const [candidatosA, candidatosB] = await Promise.all([
        this.candidatosDe(nombreA, "team"),
        this.candidatosDe(nombreB, "team"),
      ]);
      const sinResultados = !candidatosA.length ? nombreA : !candidatosB.length ? nombreB : null;
      if (sinResultados) {
        UI.mostrarEstado(`No se encontró ningún equipo con el nombre "${sinResultados}".`, { error: true });
        return;
      }
      // Si hay ambigüedad se elige primero un equipo y luego el otro
      const equipoA = await this.elegirEntre(candidatosA, nombreA);
      const equipoB = await this.elegirEntre(candidatosB, nombreB);
      await this.compararEquipos(equipoA, equipoB);
    } catch (error) {
      UI.mostrarEstado(`Error al comparar: ${error.message}`, { error: true });
    } finally {
      UI.refs.boton().disabled = false;
    }
  },

  async compararEquipos(equipoA, equipoB, { ligaSlug = null } = {}) {
    // Los amistosos no dicen nada del rendimiento: fuera de la comparativa
    const ladoA = this.ladoDeEquipo(equipoA, { conAmistosos: false });
    const ladoB = this.ladoDeEquipo(equipoB, { conAmistosos: false });
    if (!ladoA || !ladoB) {
      UI.mostrarEstado("No se pudo obtener el id de uno de los equipos.", { error: true });
      return;
    }

    UI.mostrarEsqueleto();
    const { resultado, peticiones, fallos } = await this.midiendo(async () => {
      const [recientes, cruces] = await Promise.all([
        Datos.partidosDeEquipos([ladoA, ladoB], {
          minimo: this.minimoDescarga(),
          alAvanzar: (tramo) => UI.mostrarEstado(
            `Comparando ${equipoA.displayName} y ${equipoB.displayName}… (forma reciente)`,
            { cargando: true },
          ),
        }),
        Datos.enfrentamientosHistoricos(ladoA, ladoB, { temporadas: 6 }),
      ]);
      return { recientes, cruces };
    });
    const [filasA, filasB] = resultado.recientes.listas;
    if (!filasA.length || !filasB.length) {
      const vacio = !filasA.length ? equipoA.displayName : equipoB.displayName;
      this.avisarVacio(fallos, `ESPN no tiene partidos recientes de ${vacio}.`);
      return;
    }

      this.estado.duelo = {
      a: { ...ladoA, filas: filasA },
      b: { ...ladoB, filas: filasB },
      // La competicion fija la linea base de goles y la ventaja de campo
      ligaSlug: ligaSlug || equipoA.defaultLeagueSlug || null,
      cruces: resultado.cruces,
      tramosUsados: resultado.recientes.tramosUsados,
    };
    UI.refs.botonProyeccion().disabled = false;
    this.anunciarCoste(filasA.length + filasB.length, peticiones, resultado.recientes.origen);
    this.render();
  },

  /** Deja claro lo que costó: peticiones reales y cuántas se ahorraron. */
  anunciarCoste(partidos, peticiones, origen = null) {
    if (origen === "json") {
      UI.mostrarEstado(`${partidos} partidos servidos desde JSON publicado, sin pedir nada a ESPN.`);
    } else if (!peticiones) {
      UI.mostrarEstado(`${partidos} partidos servidos desde caché de sesión, sin pedir nada a ESPN.`);
    } else {
      UI.mostrarEstado(`${partidos} partidos con ${peticiones} ${peticiones === 1 ? "petición" : "peticiones"} a ESPN.`);
    }
  },

  /* ---------- Render ---------- */

  renderProyeccion() {
    const { duelo } = this.estado;
    if (!duelo) return;
    const cuantos = Number(UI.refs.selector().value);
    const lado = (datos, letra) => {
      const filas = this.filtrar(datos.filas, { lado: letra }).slice(0, cuantos);
      return { ...datos, filas, perfil: Logica.perfil(filas) };
    };
    const soloCompeticion = (filas) => this.filtrarCompeticion(filas);
    const localesA = soloCompeticion(duelo.a.filas).filter((fila) => fila.enCasa).slice(0, cuantos);
    const visitasB = soloCompeticion(duelo.b.filas).filter((fila) => !fila.enCasa).slice(0, cuantos);
    const cruces = soloCompeticion(duelo.cruces || []);
    const crucesMismaSede = cruces.filter((fila) => fila.enCasa);
    const contexto = this.contextoModelo(this.estado.modelo, duelo.ligaSlug, duelo.a.id, duelo.b.id);
    contexto.nombreLocal = duelo.a.equipo.displayName;
    contexto.nombreVisitante = duelo.b.equipo.displayName;
    const panel = Vistas.panelProyeccion(lado(duelo.a, "a"), lado(duelo.b, "b"), {
      lineaGoles: Number(UI.refs.selectorProyeccionGoles().value),
      lineaCorners: Number(UI.refs.selectorProyeccionCorners().value),
      vista: this.estado.vistaProyeccion,
      filasResultadoA: localesA,
      filasResultadoB: visitasB,
      cruces: crucesMismaSede.length >= 2 ? crucesMismaSede : cruces,
      ...contexto,
      calibracion: this.estado.modelo?.calibracion || null,
      mercadoLineas: this.estado.mercadoLineas,
      alCambiarMercadoLineas: (clave) => { this.estado.mercadoLineas = clave; this.renderProyeccion(); },
    });
    UI.refs.contenidoProyeccion().replaceChildren(panel);
  },

  actualizarTabsProyeccion() {
    const vista = this.estado.vistaProyeccion;
    for (const tab of UI.refs.tabsProyeccion()) {
      const activo = tab.dataset.vista === vista;
      tab.classList.toggle("activo", activo);
      tab.setAttribute("aria-selected", String(activo));
    }
    UI.refs.controlLineaGoles().hidden = vista !== "goles";
    UI.refs.controlLineaCorners().hidden = vista !== "corners";
  },

  render() {
    const { modo, jugador, equipo, duelo } = this.estado;
    const cuantos = Number(UI.refs.selector().value);

    const disponibles = modo === "tiros" && jugador ? jugador.filas
      : (modo === "partidos" || modo === "corners") && equipo ? equipo.filas
        : modo === "comparar" && duelo ? (() => {
          const enB = new Set(duelo.b.filas.map((fila) => fila.competicion));
          return duelo.a.filas.filter((fila) => enB.has(fila.competicion));
        })() : [];
    if (disponibles.length) UI.actualizarCompeticiones(disponibles);

    const linea = Number(UI.refs.selectorLinea().value);
    if (modo === "tiros" && jugador) {
      Vistas.jugador(jugador.candidato, jugador.id, this.filtrar(jugador.filas, { sede: false }).slice(0, cuantos), {
        linea,
        metrica: UI.refs.selectorMetricaTiros().value,
      });
    } else if (modo === "partidos" && equipo) {
      Vistas.partidos(equipo.equipo, this.filtrar(equipo.filas).slice(0, cuantos), { linea });
    } else if (modo === "corners" && equipo) {
      Vistas.corners(equipo.equipo, this.filtrar(equipo.filas).slice(0, cuantos), { linea });
    } else if (modo === "comparar" && duelo) {
      // Recortar y recalcular: cambiar el número de partidos no vuelve a descargar
      const conPerfil = (lado, letra) => {
        const filas = this.filtrar(lado.filas, { lado: letra }).slice(0, cuantos);
        // filasTodas conserva la descarga completa: los enfrentamientos directos
        // se buscan ahí, no solo entre los partidos mostrados
        return { ...lado, filas, filasTodas: lado.filas, perfil: Logica.perfil(filas) };
      };
      Vistas.comparacion(
        conPerfil(duelo.a, "a"),
        conPerfil(duelo.b, "b"),
        this.filtrar(duelo.cruces || [], { lado: "a" }),
        this.filtroSedeActivo(),
      );
      if (UI.refs.modalProyeccion().open) this.renderProyeccion();
    } else if (modo === "hoy" && this.estado.agenda) {
      const fecha = this.fechaLocalYmd(this.estado.agendaDia);
      Vistas.hoy(
        this.estado.agenda,
        (partido, liga) => this.analizarPartidoHoy(partido, liga),
        {
          dia: this.estado.agendaDia,
          alCambiarDia: (dia) => this.cargarAgenda(dia),
          ligaSeleccionada: this.estado.agendaLiga,
          alCambiarLiga: (liga) => { this.estado.agendaLiga = liga; },
          radar: this.estado.radar[fecha] || {},
          alGenerarRadar: (liga) => this.generarRadar(liga),
          mercado: this.estado.radarMercado,
          linea: this.estado.radarLinea,
          soloProbables: this.estado.radarSolo50,
          // Cambiar de mercado, línea o filtro solo repinta: los cálculos ya
          // están en memoria y no se vuelve a pedir nada.
          alCambiarMercado: (clave) => {
            this.estado.radarMercado = clave;
            this.estado.radarLinea = null; // cada familia tiene sus propias líneas
            this.render();
          },
          alCambiarLinea: (valor) => { this.estado.radarLinea = valor; this.render(); },
          alCambiarFiltro: (activo) => { this.estado.radarSolo50 = activo; this.render(); },
        },
      );
    } else if (modo === "rankings" && this.estado.rankings) {
      Vistas.rankings(this.estado.rankings, (slug, limite, categoria) => this.cargarRankings(slug, limite, categoria));
    }
  },
};

if (typeof document !== "undefined") App.init();
