"use strict";

/* ============================================================
   App — controlador: estado y flujo

   Cada modo es una pagina con su PROPIO estado: lo que se busco, los
   filtros y el resultado. Antes todos compartian un formulario, y un
   «Solo local» elegido para un equipo seguia activo —sin verse— en el
   siguiente, en los córners y en la comparativa. Ahora:
   - cambiar de modo no arrastra nada de otro modo;
   - una busqueda nueva empieza con los filtros por defecto (salvo la
     muestra, que es una preferencia y no una propiedad del resultado);
   - los filtros solo aparecen cuando hay un resultado que filtrar.
   ============================================================ */

/** Filtros por defecto de cada modo. */
const FILTROS = {
  tiros: { muestra: 10, competicion: "todos", metrica: "tiros", linea: 1.5 },
  partidos: { muestra: 10, sede: "todos", competicion: "todos", linea: 2.5 },
  corners: { muestra: 10, sede: "todos", competicion: "todos", linea: 9.5 },
  comparar: { muestra: 10, sede: "todos", competicion: "todos" },
  hoy: { muestra: 10 },
  picks: {},
  rankings: {},
};

const OPCIONES = {
  muestra: [5, 10, 15, 20].map((n) => [n, String(n), `Últimos ${n} partidos`]),
  sede: [["todos", "Todos"], ["local", "Local"], ["visita", "Visita"]],
  sedeDuelo: [["todos", "Todos"], ["partido", "Como en el partido", "El primero en casa, el segundo fuera"], ["local", "Los dos en casa"], ["visita", "Los dos fuera"]],
  metrica: [["tiros", "Tiros"], ["tirosPuerta", "A puerta"]],
  lineas: {
    tiros: [[0.5, "1+"], [1.5, "2+"], [2.5, "3+"], [3.5, "4+"]],
    tirosPuerta: [[0.5, "1+"], [1.5, "2+"], [2.5, "3+"], [3.5, "4+"]],
    partidos: [[1.5, "+1,5"], [2.5, "+2,5"], [3.5, "+3,5"]],
    corners: [[8.5, "+8,5"], [9.5, "+9,5"], [10.5, "+10,5"], [11.5, "+11,5"]],
  },
};

const MODOS = ["hoy", "comparar", "partidos", "corners", "tiros", "picks", "rankings"];

const App = {
  estado: {
    modo: null,
    // Una entrada por modo: { consulta, filtros, datos, mensaje }
    paginas: Object.fromEntries(MODOS.map((modo) => [modo, {
      consulta: "", filtros: { ...FILTROS[modo] }, datos: null, mensaje: null,
    }])),
    agenda: null,
    agendaDia: 0,            // 0 = hoy, 1 = mañana
    agendas: {},             // agendas normalizadas por fecha; evita repetir peticiones
    agendaLiga: "todas",
    radar: {},               // resultados por fecha, calculados desde JSON local
    modelo: null,            // ratings de ataque y defensa (datos/modelo.json)
    radarMercado: "destaca",
    radarLinea: null,
    radarSolo50: true,
    radarSinContraCasa: false,
    combinada: [],           // selecciones { eventId, opcion, r }: una por partido
    rachas: {},              // por fecha: rachas activas de los equipos que juegan
    rachaTipo: "todas",
    rachaSoloSiguen: false,
    rankings: null,
    // Comparativa: pestaña y apartado de la proyeccion
    vistaComparar: "resumen",
    vistaProyeccion: "resultado",
    lineaGoles: 2.5,
    lineaCorners: 9.5,
    mercadoLineas: "goles",
    // Pestaña «Gráficas»: métrica elegida y la línea de cada métrica
    graficaMetrica: "golesTotal",
    graficaLineas: {},
  },

  get pagina() {
    return this.estado.paginas[this.estado.modo];
  },

  init() {
    // Los ratings pesan ~180 kB y los necesita cualquier proyeccion: se piden
    // al arrancar para que ni el radar ni el comparador tengan que esperarlos.
    Promise.all([FuenteLocal.indice(), FuenteLocal.modelo()]).then(([indice, modelo]) => {
      this.estado.modelo = modelo;
      UI.mostrarFuente(indice, modelo);
      UI.mostrarCifrasPortada(indice, modelo);
    });
    for (const boton of document.querySelectorAll("[data-modo]")) {
      boton.addEventListener("click", () => this.irA(boton.dataset.modo));
    }
    document.getElementById("ir-inicio").addEventListener("click", (evento) => {
      evento.preventDefault();
      this.irA(null);
    });
    UI.refs.formulario().addEventListener("submit", (evento) => {
      evento.preventDefault();
      this.buscar(UI.refs.entrada().value.trim());
    });
    // Cada modo tiene su direccion (#comparar, #hoy…): el boton Atras del
    // navegador y los enlaces compartidos funcionan.
    window.addEventListener("hashchange", () => this.seleccionarModo(this.modoDeLaUrl()));
    this.seleccionarModo(this.modoDeLaUrl());
  },

  modoDeLaUrl() {
    const modo = location.hash.replace("#", "");
    return MODOS.includes(modo) ? modo : null;
  },

  irA(modo) {
    const destino = modo ? `#${modo}` : location.pathname + location.search;
    if (modo ? location.hash !== destino : location.hash) history.pushState(null, "", destino);
    this.seleccionarModo(modo);
  },

  seleccionarModo(modo) {
    if (this.estado.modo === modo && modo !== null) return;
    this.estado.modo = modo;
    UI.activarModo(modo);
    UI.limpiar();
    UI.ocultarFiltros();
    UI.mostrarEstado("");
    window.scrollTo({ top: 0 });
    if (!modo) return;
    const pagina = this.pagina;
    UI.refs.entrada().value = pagina.consulta;
    UI.renderEjemplos(modo, (texto) => {
      UI.refs.entrada().value = texto;
      this.buscar(texto);
    });
    if (pagina.mensaje) UI.mostrarEstado(pagina.mensaje.texto, pagina.mensaje);
    if (modo === "hoy") this.cargarAgenda(this.estado.agendaDia);
    else if (modo === "rankings") this.cargarRankings();
    else if (modo === "picks") this.cargarPicks();
    else this.render();
  },

  /** Mensaje de estado de un modo. Solo se pinta si ese modo sigue abierto:
      una busqueda lenta no escribe encima de otra pantalla. */
  avisar(modo, texto, opciones = {}) {
    this.estado.paginas[modo].mensaje = texto ? { texto, ...opciones } : null;
    if (this.estado.modo === modo) UI.mostrarEstado(texto, opciones);
  },

  /* ---------- Filtros ---------- */

  /** Lo que se puede filtrar de un resultado. Las competiciones salen de los
      partidos ya cargados: nunca se ofrece una que no tenga partidos. */
  definicionesFiltros(modo, datos) {
    if (!datos) return null;
    const filas = modo === "tiros" ? datos.filas
      : modo === "comparar" ? (() => {
        const enB = new Set(datos.b.filas.map((fila) => fila.competicion));
        return datos.a.filas.filter((fila) => enB.has(fila.competicion));
      })()
        : datos.filas;
    const competiciones = [...new Set(filas.map((f) => f.competicion).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, "es"));
    const competicion = {
      clave: "competicion", etiqueta: "Competición", tipo: "select",
      opciones: [["todos", "Todas"], ...competiciones.map((c) => [c, c])],
    };
    const muestra = { clave: "muestra", etiqueta: "Partidos", opciones: OPCIONES.muestra };
    if (modo === "tiros") {
      const metrica = this.pagina.filtros.metrica;
      return [muestra,
        { clave: "metrica", etiqueta: "Mercado", opciones: OPCIONES.metrica },
        { clave: "linea", etiqueta: metrica === "tirosPuerta" ? "A puerta" : "Tiros", opciones: OPCIONES.lineas[metrica] },
        competicion];
    }
    if (modo === "comparar") {
      return [muestra, { clave: "sede", etiqueta: "Sede", opciones: OPCIONES.sedeDuelo }, competicion];
    }
    return [muestra,
      { clave: "sede", etiqueta: "Sede", opciones: OPCIONES.sede },
      { clave: "linea", etiqueta: "Línea", opciones: OPCIONES.lineas[modo] },
      competicion];
  },

  cambiarFiltros(cambios) {
    const filtros = this.pagina.filtros;
    Object.assign(filtros, cambios);
    // Cada mercado de tiros tiene su propia linea por defecto
    if ("metrica" in cambios && !("linea" in cambios)) filtros.linea = filtros.metrica === "tirosPuerta" ? 0.5 : 1.5;
    for (const clave of ["muestra", "linea"]) if (clave in cambios) filtros[clave] = Number(filtros[clave]);
    this.render();
  },

  filtrarPorSede(filas, lado = null) {
    const filtro = this.pagina.filtros.sede || "todos";
    if (filtro === "local") return filas.filter((fila) => fila.enCasa);
    if (filtro === "visita") return filas.filter((fila) => !fila.enCasa);
    if (filtro === "partido" && lado === "a") return filas.filter((fila) => fila.enCasa);
    if (filtro === "partido" && lado === "b") return filas.filter((fila) => !fila.enCasa);
    return filas;
  },

  filtrarCompeticion(filas) {
    const competicion = this.pagina.filtros.competicion || "todos";
    return competicion === "todos" ? filas : filas.filter((fila) => fila.competicion === competicion);
  },

  filtrar(filas, { sede = true, lado = null } = {}) {
    const porCompeticion = this.filtrarCompeticion(filas);
    return sede ? this.filtrarPorSede(porCompeticion, lado) : porCompeticion;
  },

  /* ---------- Ligas ---------- */

  async cargarRankings(slug = null, limite = 10, categoria = null) {
    const indice = await FuenteLocal.indice();
    if (!indice) {
      this.avisar("rankings", "No se encontró el índice JSON publicado.", { error: true });
      return;
    }
    const competiciones = Object.entries(indice.competiciones || {})
      .map(([clave, dato]) => ({ slug: clave, nombre: dato.nombre || clave }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    const anterior = this.estado.rankings;
    const elegido = slug || anterior?.slug || (competiciones.some((c) => c.slug === "mex.1") ? "mex.1" : competiciones[0]?.slug);
    const categoriaElegida = categoria || anterior?.categoria || "forma";
    // Volver a la pestaña no recalcula: lo ya calculado se pinta tal cual
    if (!slug && !categoria && anterior && !anterior.cargando && anterior.slug === elegido && anterior.limite === limite) {
      this.render();
      return;
    }
    this.estado.rankings = { ...(anterior || {}), competiciones, slug: elegido, limite, categoria: categoriaElegida, filas: [], cargando: true };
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

  /* ---------- Picks ---------- */

  /** Pinta los picks y resuelve en segundo plano los que ya se jugaron. */
  async cargarPicks() {
    this.estado.picksResolviendo = true;
    this.render();
    try {
      const resueltos = await Picks.resolverPendientes();
      this.estado.picksMensaje = resueltos ? `${resueltos} ${resueltos === 1 ? "pick resuelto" : "picks resueltos"} ahora mismo.` : "";
    } catch (error) {
      this.estado.picksMensaje = `No se pudieron resolver los pendientes: ${error.message}`;
    }
    this.estado.picksResolviendo = false;
    this.render();
  },

  /* ---------- Agenda y radar ---------- */

  async generarRadar(ligaId = "todas") {
    const fecha = this.fechaLocalYmd(this.estado.agendaDia);
    const ligas = (this.estado.agenda || []).filter((liga) => ligaId === "todas" || liga.id === ligaId);
    // Cada ejecución representa exactamente el filtro actual. No conservar
    // resultados de la competición analizada anteriormente.
    this.estado.radar[fecha] = { cargando: true, resultados: {} };
    this.render();
    const muestra = this.estado.paginas.hoy.filtros.muestra;
    const modelo = this.estado.modelo || await FuenteLocal.modelo();
    this.estado.modelo = modelo;
    const resultados = {};
    await Promise.all(ligas.flatMap((liga) => liga.partidos.map(async (partido) => {
      const [filasA, filasB] = await Promise.all([
        FuenteLocal.partidosDeEquipo(partido.local.id),
        FuenteLocal.partidosDeEquipo(partido.visitante.id),
      ]);
      const contexto = this.contextoModelo(modelo, liga.slug, partido.local.id, partido.visitante.id, partido.cuotas);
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
        eventId: String(partido.eventId), fecha: partido.fecha, ligaSlug: liga.slug,
        idLocal: String(partido.local.id), idVisitante: String(partido.visitante.id),
        nombreLocal: partido.local.displayName, nombreVisitante: partido.visitante.displayName,
        cuotas: partido.cuotas || null,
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

  /** Rachas activas de los equipos de la agenda (todas las ligas o la elegida). */
  async generarRachas(ligaId = "todas") {
    const fecha = this.fechaLocalYmd(this.estado.agendaDia);
    const ligas = (this.estado.agenda || []).filter((liga) => ligaId === "todas" || liga.id === ligaId);
    this.estado.rachas[fecha] = { cargando: true, items: [] };
    this.render();
    const modelo = this.estado.modelo || await FuenteLocal.modelo();
    const items = [];
    await Promise.all(ligas.flatMap((liga) => liga.partidos
      .filter((partido) => partido.estado === "pre")
      .flatMap((partido) => [[partido.local, partido.visitante, true], [partido.visitante, partido.local, false]]
        .map(async ([equipo, rival, enCasa]) => {
          const filas = await FuenteLocal.partidosDeEquipo(equipo.id);
          if (!Array.isArray(filas) || filas.length < 6) return;
          const sinAmistosos = filas.filter((f) => !/friendly/.test(f.ligaSlug || ""));
          for (const racha of Logica.rachasActivas(sinAmistosos, { continuacion: modelo?.rachas })) {
            items.push({ ...racha, equipo, rival, enCasa, partido, liga });
          }
        }))));
    items.sort((a, b) => (b.siguio ?? 0) - (b.normal ?? 0) - ((a.siguio ?? 0) - (a.normal ?? 0)) || b.seguidas - a.seguidas);
    this.estado.rachas[fecha] = { cargando: false, items, liga: ligaId };
    this.render();
  },

  /** Lo que el modelo aporta a una proyeccion: las tasas ya calibradas de los
      dos equipos y el escenario neutral de la competicion, que es la vara con
      la que se mide la ventaja de cada mercado. Sin modelo devuelve todo a null
      y Logica cae en las medias encogidas de la muestra. */
  contextoModelo(modelo, ligaSlug, idLocal, idVisitante, cuotas = null) {
    if (!modelo || typeof Modelo === "undefined") return { ratings: null, neutro: null, base: null };
    const neutro = Modelo.neutro(modelo, ligaSlug);
    return {
      // Con cuotas de la casa (agenda de ESPN) el modelo se mezcla con ellas
      ratings: Modelo.proyectar(modelo, { ligaSlug, idLocal, idVisitante, cuotas }),
      neutro,
      base: neutro,
    };
  },

  fechaLocalYmd(desplazamiento = 0) {
    const fecha = new Date();
    fecha.setDate(fecha.getDate() + desplazamiento);
    return [fecha.getFullYear(), String(fecha.getMonth() + 1).padStart(2, "0"), String(fecha.getDate()).padStart(2, "0")].join("");
  },

  async cargarAgenda(dia = 0) {
    const etiqueta = dia === 1 ? "mañana" : "hoy";
    const fecha = this.fechaLocalYmd(dia);
    this.estado.agendaDia = dia;
    if (this.estado.agendas[fecha]) {
      this.estado.agenda = this.estado.agendas[fecha];
      this.render();
      return;
    }
    UI.limpiar();
    UI.mostrarEsqueleto();
    this.avisar("hoy", `Consultando los partidos de ${etiqueta}…`, { cargando: true });
    try {
      const { resultado: ligas, fallos } = await this.midiendo(() => Datos.partidosDelDia(fecha));
      if (!ligas) {
        this.avisarVacio("hoy", fallos, `ESPN no devolvió la agenda de ${etiqueta}.`);
        return;
      }
      this.estado.agendas[fecha] = ligas;
      this.estado.agenda = ligas;
      const total = ligas.reduce((suma, liga) => suma + liga.partidos.length, 0);
      this.avisar("hoy", total ? "" : `No hay partidos de fútbol publicados para ${etiqueta}.`);
      this.render();
    } catch (error) {
      if (this.estado.modo === "hoy") UI.limpiar();
      this.avisar("hoy", `Error al cargar la agenda: ${error.message}`, { error: true });
    }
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
    const pagina = this.estado.paginas.comparar;
    pagina.consulta = `${partido.local.displayName} vs ${partido.visitante.displayName}`;
    // El partido de hoy fija la sede: el local en casa y el visitante fuera
    pagina.filtros = { ...FILTROS.comparar, muestra: pagina.filtros.muestra, sede: "partido" };
    pagina.datos = null;
    this.estado.vistaComparar = "proyeccion";
    this.irA("comparar");
    UI.refs.boton().disabled = true;
    this.avisar("comparar", "Identificando los equipos y cargando su forma reciente…", { cargando: true });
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
      await this.compararEquipos(local, visitante, { ligaSlug: liga.slug, cuotas: partido.cuotas || null, partido });
    } catch (error) {
      this.avisar("comparar", `No se pudo analizar el partido: ${error.message}`, { error: true });
    } finally {
      UI.refs.boton().disabled = false;
    }
  },

  /* ---------- Busqueda ---------- */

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
  avisarVacio(modo, fallos, mensajeSinDatos) {
    if (this.estado.modo === modo) UI.limpiar();
    this.avisar(modo, fallos > 0
      ? "No se pudo conectar con ESPN (puede estar limitando las peticiones). Inténtalo de nuevo en unos minutos."
      : mensajeSinDatos, { error: true });
  },

  buscar(texto) {
    if (!texto || !this.estado.modo) return;
    const modo = this.estado.modo;
    const pagina = this.pagina;
    pagina.consulta = texto;
    // Una búsqueda nueva empieza limpia: los filtros eran del resultado anterior
    pagina.filtros = { ...FILTROS[modo], muestra: pagina.filtros.muestra };
    if (modo === "comparar") this.estado.vistaComparar = "resumen";
    UI.ocultarFiltros();
    if (modo === "comparar") return this.compararDesdeTexto(texto);
    return this.buscarComo(texto, CONFIG.modos[modo].tipo);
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
    const modo = this.estado.modo;
    UI.limpiar();
    UI.refs.boton().disabled = true;
    this.avisar(modo, `Buscando "${nombre}"…`, { cargando: true });
    try {
      const candidatos = await this.candidatosDe(nombre, tipo);
      if (!candidatos.length) {
        const que = tipo === "player" ? "jugador" : "equipo";
        this.avisar(modo, `No se encontró ningún ${que} con el nombre "${nombre}".`, { error: true });
        return;
      }
      if (candidatos.length === 1) {
        await this.elegir(candidatos[0], modo);
        return;
      }
      this.avisar(modo, "Hay varios resultados: elige uno.");
      if (this.estado.modo === modo) UI.renderCandidatos(candidatos, tipo, (candidato) => this.elegir(candidato, modo));
    } catch (error) {
      this.avisar(modo, `Error al buscar: ${error.message}`, { error: true });
    } finally {
      UI.refs.boton().disabled = false;
    }
  },

  /** Muestra la lista de candidatos y resuelve con el que elija el usuario. */
  elegirEntre(candidatos, etiqueta) {
    if (candidatos.length === 1) return Promise.resolve(candidatos[0]);
    this.avisar("comparar", `Varios resultados para "${etiqueta}": elige uno.`);
    return new Promise((resolver) => {
      UI.renderCandidatos(candidatos, "team", (candidato) => {
        UI.refs.candidatos().replaceChildren();
        resolver(candidato);
      });
    });
  },

  elegir(candidato, modo = this.estado.modo) {
    return modo === "tiros" ? this.elegirJugador(candidato) : this.elegirEquipo(candidato, modo);
  },

  /* ---------- Jugador ---------- */

  async elegirJugador(candidato) {
    const id = Logica.idDesdeUid(candidato.uid, "a");
    if (!id) {
      this.avisar("tiros", "No se pudo obtener el id de este jugador.", { error: true });
      return;
    }
    if (this.estado.modo === "tiros") { UI.limpiar(); UI.mostrarEsqueleto(); }
    this.avisar("tiros", `Descargando partidos de ${candidato.displayName}…`, { cargando: true });
    try {
      const jugador = { id, nombre: candidato.displayName, idEquipo: null };
      const { resultado: filas, fallos } = await this.midiendo(() => DatosJugadores.partidos(jugador));
      if (!filas?.length) {
        this.avisarVacio("tiros", fallos, "ESPN no tiene estadísticas de partidos para este jugador.");
        return;
      }
      this.estado.paginas.tiros.datos = { candidato, id, filas };
      this.avisar("tiros", "");
      if (this.estado.modo === "tiros") this.render();
    } catch (error) {
      if (this.estado.modo === "tiros") UI.limpiar();
      this.avisar("tiros", `Error al descargar los partidos: ${error.message}`, { error: true });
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

  async elegirEquipo(candidato, modo) {
    const lado = this.ladoDeEquipo(candidato);
    if (!lado) {
      this.avisar(modo, "No se pudo obtener el id de este equipo.", { error: true });
      return;
    }
    if (this.estado.modo === modo) { UI.limpiar(); UI.mostrarEsqueleto(); }
    try {
      const { resultado, fallos } = await this.midiendo(() =>
        Datos.partidosDeEquipos([lado], {
          minimo: CONFIG.ventana.precargaEquipos,
          alAvanzar: (tramo) => this.avisar(modo,
            `Descargando partidos de ${candidato.displayName}… (${tramo === 1 ? "últimos meses" : `ampliando a ${tramo * CONFIG.ventana.meses} meses`})`,
            { cargando: true }),
        }));
      const [filas] = resultado.listas;
      if (!filas.length) {
        this.avisarVacio(modo, fallos, "ESPN no tiene partidos recientes para este equipo.");
        return;
      }
      this.estado.paginas[modo].datos = { ...lado, filas };
      this.avisar(modo, "");
      if (this.estado.modo === modo) this.render();
    } catch (error) {
      if (this.estado.modo === modo) UI.limpiar();
      this.avisar(modo, `Error al descargar los partidos: ${error.message}`, { error: true });
    }
  },

  /* ---------- Comparar ---------- */

  async compararDesdeTexto(texto) {
    const partes = Logica.partirDuelo(texto);
    if (!partes) {
      this.avisar("comparar", 'Escribe los dos equipos separados por «vs», por ejemplo: "América vs Tigres".', { error: true });
      return;
    }
    const [nombreA, nombreB] = partes;
    UI.limpiar();
    UI.refs.boton().disabled = true;
    try {
      this.avisar("comparar", `Buscando "${nombreA}" y "${nombreB}"…`, { cargando: true });
      const [candidatosA, candidatosB] = await Promise.all([
        this.candidatosDe(nombreA, "team"),
        this.candidatosDe(nombreB, "team"),
      ]);
      const sinResultados = !candidatosA.length ? nombreA : !candidatosB.length ? nombreB : null;
      if (sinResultados) {
        this.avisar("comparar", `No se encontró ningún equipo con el nombre "${sinResultados}".`, { error: true });
        return;
      }
      // Si hay ambigüedad se elige primero un equipo y luego el otro
      const equipoA = await this.elegirEntre(candidatosA, nombreA);
      const equipoB = await this.elegirEntre(candidatosB, nombreB);
      await this.compararEquipos(equipoA, equipoB);
    } catch (error) {
      this.avisar("comparar", `Error al comparar: ${error.message}`, { error: true });
    } finally {
      UI.refs.boton().disabled = false;
    }
  },

  async compararEquipos(equipoA, equipoB, { ligaSlug = null, cuotas = null, partido = null } = {}) {
    // Los amistosos no dicen nada del rendimiento: fuera de la comparativa
    const ladoA = this.ladoDeEquipo(equipoA, { conAmistosos: false });
    const ladoB = this.ladoDeEquipo(equipoB, { conAmistosos: false });
    if (!ladoA || !ladoB) {
      this.avisar("comparar", "No se pudo obtener el id de uno de los equipos.", { error: true });
      return;
    }
    if (this.estado.modo === "comparar") UI.mostrarEsqueleto();
    this.avisar("comparar", `Comparando ${equipoA.displayName} y ${equipoB.displayName}…`, { cargando: true });
    const { resultado, fallos } = await this.midiendo(async () => {
      const [recientes, cruces] = await Promise.all([
        Datos.partidosDeEquipos([ladoA, ladoB], { minimo: CONFIG.ventana.precargaEquipos }),
        Datos.enfrentamientosHistoricos(ladoA, ladoB, { temporadas: 6 }),
      ]);
      return { recientes, cruces };
    });
    const [filasA, filasB] = resultado.recientes.listas;
    if (!filasA.length || !filasB.length) {
      const vacio = !filasA.length ? equipoA.displayName : equipoB.displayName;
      this.avisarVacio("comparar", fallos, `ESPN no tiene partidos recientes de ${vacio}.`);
      return;
    }
    this.estado.paginas.comparar.datos = {
      a: { ...ladoA, filas: filasA },
      b: { ...ladoB, filas: filasB },
      // La competicion fija la linea base de goles y la ventaja de campo
      ligaSlug: ligaSlug || equipoA.defaultLeagueSlug || null,
      cruces: resultado.cruces,
      // Sólo si se llegó desde la agenda: cuotas de la casa y el partido de hoy
      cuotas, partido,
    };
    this.avisar("comparar", "");
    if (this.estado.modo === "comparar") this.render();
  },

  /* ---------- Render ---------- */

  /** La proyeccion del partido con los mismos filtros que la pestaña
      Proyección: es la que da «el modelo» en las gráficas. */
  proyeccionDuelo(duelo) {
    const cuantos = this.pagina.filtros.muestra;
    const filasA = this.filtrar(duelo.a.filas, { lado: "a" }).slice(0, cuantos);
    const filasB = this.filtrar(duelo.b.filas, { lado: "b" }).slice(0, cuantos);
    const contexto = this.contextoModelo(this.estado.modelo, duelo.ligaSlug, duelo.a.id, duelo.b.id, duelo.cuotas);
    return Logica.proyectarPartido(filasA, filasB, {
      ...contexto,
      filasResultadoA: this.filtrarCompeticion(duelo.a.filas).filter((f) => f.enCasa).slice(0, cuantos),
      filasResultadoB: this.filtrarCompeticion(duelo.b.filas).filter((f) => !f.enCasa).slice(0, cuantos),
    });
  },

  /** La proyeccion del duelo, con sus propios apartados y lineas. */
  panelProyeccion(duelo) {
    const cuantos = this.pagina.filtros.muestra;
    const lado = (datos, letra) => {
      const filas = this.filtrar(datos.filas, { lado: letra }).slice(0, cuantos);
      return { ...datos, filas, perfil: Logica.perfil(filas) };
    };
    const localesA = this.filtrarCompeticion(duelo.a.filas).filter((fila) => fila.enCasa).slice(0, cuantos);
    const visitasB = this.filtrarCompeticion(duelo.b.filas).filter((fila) => !fila.enCasa).slice(0, cuantos);
    const cruces = this.filtrarCompeticion(duelo.cruces || []);
    const crucesMismaSede = cruces.filter((fila) => fila.enCasa);
    const contexto = this.contextoModelo(this.estado.modelo, duelo.ligaSlug, duelo.a.id, duelo.b.id, duelo.cuotas);
    return Vistas.proyeccion(lado(duelo.a, "a"), lado(duelo.b, "b"), {
      lineaGoles: this.estado.lineaGoles,
      lineaCorners: this.estado.lineaCorners,
      vista: this.estado.vistaProyeccion,
      filasResultadoA: localesA,
      filasResultadoB: visitasB,
      cruces: crucesMismaSede.length >= 2 ? crucesMismaSede : cruces,
      ...contexto,
      calibracion: this.estado.modelo?.calibracion || null,
      mercadoLineas: this.estado.mercadoLineas,
      alCambiarMercadoLineas: (clave) => { this.estado.mercadoLineas = clave; this.render(); },
      alCambiarVista: (vista) => { this.estado.vistaProyeccion = vista; this.render(); },
      alCambiarLineaGoles: (linea) => { this.estado.lineaGoles = Number(linea); this.render(); },
      alCambiarLineaCorners: (linea) => { this.estado.lineaCorners = Number(linea); this.render(); },
    });
  },

  render() {
    const { modo } = this.estado;
    if (!modo) return;
    const pagina = this.pagina;
    const datos = pagina.datos;

    if (["tiros", "partidos", "corners", "comparar"].includes(modo)) {
      const definiciones = this.definicionesFiltros(modo, datos);
      // Una competicion elegida que ya no existe en este resultado se descarta
      const competicion = definiciones?.find((d) => d.clave === "competicion");
      if (competicion && !competicion.opciones.some(([clave]) => clave === pagina.filtros.competicion)) {
        pagina.filtros.competicion = "todos";
      }
      UI.pintarFiltros(definiciones, pagina.filtros, FILTROS[modo], (cambios) => this.cambiarFiltros(cambios));
    }
    if (!datos && !["hoy", "rankings", "picks"].includes(modo)) return;

    const { muestra: cuantos, linea } = pagina.filtros;
    if (modo === "tiros") {
      Vistas.jugador(datos.candidato, datos.id, this.filtrar(datos.filas, { sede: false }).slice(0, cuantos), {
        linea, metrica: pagina.filtros.metrica,
      });
    } else if (modo === "partidos") {
      Vistas.partidos(datos.equipo, this.filtrar(datos.filas).slice(0, cuantos), { linea });
    } else if (modo === "corners") {
      Vistas.corners(datos.equipo, this.filtrar(datos.filas).slice(0, cuantos), { linea });
    } else if (modo === "comparar") {
      // Recortar y recalcular: cambiar el número de partidos no vuelve a descargar
      const conPerfil = (lado, letra) => {
        const filas = this.filtrar(lado.filas, { lado: letra }).slice(0, cuantos);
        // filasTodas conserva la descarga completa: los enfrentamientos directos
        // se buscan ahí, no solo entre los partidos mostrados
        return { ...lado, filas, filasTodas: lado.filas, perfil: Logica.perfil(filas) };
      };
      Vistas.comparacion(
        conPerfil(datos.a, "a"),
        conPerfil(datos.b, "b"),
        this.filtrar(datos.cruces || [], { lado: "a" }),
        pagina.filtros.sede,
        {
          pestana: this.estado.vistaComparar,
          alCambiarPestana: (pestana) => { this.estado.vistaComparar = pestana; this.render(); },
          proyeccion: () => this.panelProyeccion(datos),
          graficas: () => Vistas.graficasDuelo(conPerfil(datos.a, "a"), conPerfil(datos.b, "b"), {
            proyeccion: this.proyeccionDuelo(datos),
            metrica: this.estado.graficaMetrica,
            lineas: this.estado.graficaLineas,
            alCambiar: ({ metrica, lineas }) => { this.estado.graficaMetrica = metrica; this.estado.graficaLineas = lineas; },
          }),
          exportar: () => Logica.exportarComparativa(conPerfil(datos.a, "a"), conPerfil(datos.b, "b"), {
            cruces: this.filtrar(datos.cruces || [], { lado: "a" }),
            proyeccion: this.proyeccionDuelo(datos),
            partido: datos.partido, cuotas: datos.cuotas,
            filtros: { ...pagina.filtros },
          }),
        },
      );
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
          rachas: this.estado.rachas[fecha] || {},
          alGenerarRachas: (liga) => this.generarRachas(liga),
          rachaTipo: this.estado.rachaTipo,
          rachaSoloSiguen: this.estado.rachaSoloSiguen,
          alCambiarRachas: (cambios) => { Object.assign(this.estado, cambios); this.render(); },
          combinada: this.estado.combinada,
          alCombinar: (opcion, r) => {
            // Una por partido: marcar otra del mismo partido la sustituye
            const resto = this.estado.combinada.filter((s) => s.eventId !== r.eventId);
            const ya = this.estado.combinada.some((s) => s.eventId === r.eventId && s.opcion.clave === opcion.clave);
            this.estado.combinada = ya ? resto : [...resto, { eventId: r.eventId, opcion, r }].slice(-6);
            this.render();
          },
          alVaciarCombinada: () => { this.estado.combinada = []; this.render(); },
          alGuardarCombinada: () => {
            for (const s of this.estado.combinada) {
              Picks.guardar({ ...s.opcion, casa: Mercado.lecturaDeOpcion(s.opcion.clave, s.r)?.casa }, s.r,
                { nota: `Combinada de ${this.estado.combinada.length}` });
            }
            this.render();
          },
          muestra: pagina.filtros.muestra,
          alCambiarMuestra: (n) => { pagina.filtros.muestra = Number(n); },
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
          sinContraCasa: this.estado.radarSinContraCasa,
          alCambiarContraCasa: (activo) => { this.estado.radarSinContraCasa = activo; this.render(); },
          esPick: (eventId, clave) => Picks.esta(eventId, clave),
          alGuardarPick: (opcion, r) => Picks.guardar({ ...opcion, casa: Mercado.lecturaDeOpcion(opcion.clave, r)?.casa }, r, { muestra: this.estado.radar[fecha]?.muestra }),
        },
      );
    } else if (modo === "picks") {
      Vistas.picks(Picks.todos(), {
        resolviendo: this.estado.picksResolviendo,
        mensaje: this.estado.picksMensaje,
        filtro: this.estado.picksFiltro || "todos",
        alCambiarFiltro: (filtro) => { this.estado.picksFiltro = filtro; this.render(); },
        alQuitar: (id) => { Picks.quitar(id); this.render(); },
        alResolver: () => this.cargarPicks(),
        alImportar: (texto) => {
          try {
            const n = Picks.importar(texto);
            this.estado.picksMensaje = `${n} ${n === 1 ? "pick importado" : "picks importados"}.`;
          } catch (error) {
            this.estado.picksMensaje = `No se pudo importar: ${error.message}`;
          }
          this.render();
        },
      });
    } else if (modo === "rankings" && this.estado.rankings) {
      Vistas.rankings(this.estado.rankings, (slug, limite, categoria) => this.cargarRankings(slug, limite, categoria));
    }
  },
};

if (typeof document !== "undefined") App.init();
