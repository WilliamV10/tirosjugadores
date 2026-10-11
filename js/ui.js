"use strict";

/* ============================================================
   UI — piezas de interfaz reutilizables
   Regla: siempre textContent (nunca innerHTML con datos de la API).
   ============================================================ */
const UI = {
  /** Crea un elemento: el("div", { class: "x" }, [hijos o textos]). */
  el(etiqueta, atributos = {}, hijos = []) {
    const nodo = document.createElement(etiqueta);
    for (const [clave, valor] of Object.entries(atributos)) nodo.setAttribute(clave, valor);
    for (const hijo of hijos) nodo.append(hijo); // string -> nodo de texto (seguro)
    return nodo;
  },

  /** Icono SVG a partir de una lista de trazados. */
  icono(trazados, tamaño = 16) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", tamaño);
    svg.setAttribute("height", tamaño);
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.9");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    for (const d of trazados) {
      const trazado = document.createElementNS("http://www.w3.org/2000/svg", "path");
      trazado.setAttribute("d", d);
      svg.append(trazado);
    }
    return svg;
  },

  refs: {
    cuerpo: () => document.body,
    portada: () => document.getElementById("portada"),
    portadaCifras: () => document.getElementById("portada-cifras"),
    pagina: () => document.getElementById("pagina"),
    paginaTitulo: () => document.getElementById("pagina-titulo"),
    paginaDesc: () => document.getElementById("pagina-desc"),
    modos: () => document.getElementById("modos"),
    formulario: () => document.getElementById("formulario"),
    entrada: () => document.getElementById("entrada-nombre"),
    boton: () => document.getElementById("boton-buscar"),
    ejemplos: () => document.getElementById("ejemplos"),
    filtros: () => document.getElementById("filtros"),
    estado: () => document.getElementById("estado"),
    fuenteDatos: () => document.getElementById("fuente-datos"),
    candidatos: () => document.getElementById("candidatos"),
    resultados: () => document.getElementById("resultados"),
    tooltip: () => document.getElementById("tooltip"),
  },

  /* ---------- Estado de la pagina ---------- */

  mostrarEstado(mensaje, { error = false, cargando = false } = {}) {
    const nodo = this.refs.estado();
    nodo.textContent = mensaje;
    nodo.classList.toggle("error", error);
    nodo.classList.toggle("cargando", cargando);
    nodo.hidden = !mensaje;
  },

  /** Indicador de frescura de los datos en la barra superior. */
  mostrarFuente(indice, modelo = null) {
    const nodo = this.refs.fuenteDatos();
    if (!nodo) return;
    const texto = nodo.querySelector(".fuente-texto");
    if (!indice) {
      texto.textContent = "Sin datos publicados · ESPN en vivo";
      nodo.title = "No se pudo cargar datos/indice.json";
      nodo.classList.add("aviso");
      return;
    }
    const fecha = new Date(indice.generadoEn);
    const valida = !Number.isNaN(fecha.getTime());
    // Los ratings se generan en un segundo paso (bd/generar-modelo.js). Si se
    // reexportan los datos y se olvida, las proyecciones seguirían usando los
    // ratings viejos sin decirlo: aquí se dice.
    const desfasado = modelo?.generadoEn && indice.generadoEn
      && new Date(modelo.generadoEn) < new Date(indice.generadoEn);
    texto.textContent = valida
      ? `Datos del ${fecha.toLocaleDateString("es-ES", { day: "numeric", month: "short" })}${desfasado ? " · modelo desfasado" : ""}`
      : "Datos publicados";
    nodo.classList.toggle("aviso", Boolean(desfasado));
    nodo.title = desfasado
      ? `Los ratings son del ${new Date(modelo.generadoEn).toLocaleString("es-ES")}, anteriores a estos datos. Ejecuta: node bd/generar-modelo.js`
      : `Actualizado el ${valida ? fecha.toLocaleString("es-ES") : "–"} · ${Object.keys(indice.competiciones || {}).length} competiciones`;
  },

  /** Cifras reales de la base en la portada, en lugar de un gráfico de adorno. */
  mostrarCifrasPortada(indice, modelo = null) {
    const nodo = this.refs.portadaCifras();
    if (!nodo || !indice) return;
    const partidos = Object.values(indice.competiciones || {})
      .reduce((suma, c) => suma + (c.temporadas || []).reduce((s, t) => s + (t.partidos || 0), 0), 0);
    const cifras = [
      [partidos.toLocaleString("es-ES"), "partidos en la base"],
      [Object.keys(indice.equipos || {}).length.toLocaleString("es-ES"), "equipos"],
      [String(Object.keys(indice.competiciones || {}).length), "competiciones"],
    ];
    const acierto = modelo?.calibracion?.partidos;
    if (acierto) cifras.push([acierto.toLocaleString("es-ES"), "partidos de prueba del modelo"]);
    nodo.replaceChildren(...cifras.map(([valor, etiqueta]) => this.el("div", {}, [
      this.el("dt", {}, [etiqueta]), this.el("dd", {}, [valor]),
    ])));
  },

  limpiar() {
    this.refs.candidatos().replaceChildren();
    this.refs.resultados().replaceChildren();
  },

  /** Bloques grises mientras llegan los datos: la página no salta al cargar. */
  mostrarEsqueleto() {
    const bloque = (clase) => this.el("div", { class: `esqueleto ${clase}` });
    this.refs.resultados().replaceChildren(
      bloque("esqueleto-ficha"),
      this.el("div", { class: "tiles" }, [bloque("esqueleto-tile"), bloque("esqueleto-tile"), bloque("esqueleto-tile"), bloque("esqueleto-tile")]),
      bloque("esqueleto-grafico"),
    );
  },

  /** Abre la pagina de un modo (o la portada si modo es null). */
  activarModo(modo) {
    const ajustes = modo ? CONFIG.modos[modo] : null;
    this.refs.cuerpo().dataset.modo = modo || "";
    this.refs.portada().hidden = Boolean(modo);
    this.refs.pagina().hidden = !modo;
    for (const boton of this.refs.modos().querySelectorAll(".modo")) {
      const activo = boton.dataset.modo === modo;
      boton.classList.toggle("activo", activo);
      if (activo) boton.setAttribute("aria-current", "page");
      else boton.removeAttribute("aria-current");
    }
    if (!ajustes) return;
    this.refs.paginaTitulo().textContent = ajustes.titulo;
    this.refs.paginaDesc().textContent = ajustes.descripcion;
    // Hoy y Ligas tienen sus propios controles dentro de la vista
    const conBuscador = Boolean(ajustes.placeholder);
    // Su vista ya trae título y controles propios: la cabecera sobraría
    this.refs.pagina().querySelector(".pagina-cabecera").hidden = !conBuscador;
    this.refs.formulario().hidden = !conBuscador;
    this.refs.ejemplos().hidden = !conBuscador;
    this.refs.entrada().placeholder = ajustes.placeholder;
  },

  /* ---------- Controles ---------- */

  /** Control segmentado: un grupo de botones del que solo uno esta activo.
      Se ve de un vistazo que opcion manda, cosa que un <select> esconde. */
  segmentado({ etiqueta, opciones, valor, alCambiar, compacto = false }) {
    const grupo = this.el("div", {
      class: `segmentado${compacto ? " compacto" : ""}`, role: "radiogroup", "aria-label": etiqueta,
    }, opciones.map(([clave, texto, titulo]) => {
      const activo = String(clave) === String(valor);
      const boton = this.el("button", {
        type: "button", role: "radio", "aria-checked": String(activo),
        class: activo ? "activo" : "", ...(titulo ? { title: titulo } : {}),
      }, [texto]);
      boton.addEventListener("click", () => { if (!activo) alCambiar(clave); });
      return boton;
    }));
    return grupo;
  },

  /** Pestañas de una vista. Fila unica que se desplaza en horizontal en el
      movil, en vez de partirse en dos filas. */
  pestanas(items, activa, alCambiar, { etiqueta = "Secciones", clase = "" } = {}) {
    const fila = this.el("div", { class: `pestanas ${clase}`.trim(), role: "tablist", "aria-label": etiqueta },
      items.map(([clave, texto]) => {
        const activo = clave === activa;
        const boton = this.el("button", {
          type: "button", role: "tab", "aria-selected": String(activo), class: activo ? "activa" : "",
        }, [texto]);
        boton.addEventListener("click", () => { if (!activo) alCambiar(clave); });
        return boton;
      }));
    // La pestaña activa siempre a la vista, aunque la fila se desplace
    requestAnimationFrame(() => fila.querySelector(".activa")?.scrollIntoView?.({ block: "nearest", inline: "nearest" }));
    return fila;
  },

  /** Barra de filtros de un resultado. `definiciones`: [{ clave, etiqueta,
      tipo: "segmentado" | "select", opciones }]. Lo que se aparta de lo que
      trae el modo por defecto se marca y se puede restablecer de un toque. */
  pintarFiltros(definiciones, valores, defecto, alCambiar) {
    const contenedor = this.refs.filtros();
    if (!definiciones?.length) {
      contenedor.hidden = true;
      contenedor.replaceChildren();
      return;
    }
    const cambiados = definiciones.filter((d) => String(valores[d.clave]) !== String(defecto[d.clave]));
    const control = (d) => {
      if (d.tipo === "select") {
        const select = this.el("select", { "aria-label": d.etiqueta }, d.opciones.map(([clave, texto]) =>
          this.el("option", { value: clave }, [texto])));
        select.value = String(valores[d.clave]);
        select.addEventListener("change", () => alCambiar({ [d.clave]: select.value }));
        return select;
      }
      return this.segmentado({
        etiqueta: d.etiqueta, opciones: d.opciones, valor: valores[d.clave],
        alCambiar: (valor) => alCambiar({ [d.clave]: valor }),
      });
    };
    const grupos = definiciones.map((d) => this.el("div", {
      class: `filtro${cambiados.includes(d) ? " cambiado" : ""}`,
    }, [this.el("span", { class: "filtro-etiqueta" }, [d.etiqueta]), control(d)]));
    const restablecer = this.el("button", { type: "button", class: "filtro-restablecer" }, [
      `Restablecer${cambiados.length ? ` (${cambiados.length})` : ""}`,
    ]);
    restablecer.disabled = !cambiados.length;
    restablecer.addEventListener("click", () =>
      alCambiar(Object.fromEntries(definiciones.map((d) => [d.clave, defecto[d.clave]]))));
    contenedor.replaceChildren(this.el("div", { class: "filtros-grupos" }, grupos), restablecer);
    contenedor.hidden = false;
  },

  ocultarFiltros() {
    this.pintarFiltros(null);
  },

  /** Atajos de ejemplo bajo el buscador, para no empezar con la página vacía. */
  renderEjemplos(modo, alPulsar) {
    const botones = CONFIG.modos[modo].ejemplos.map((texto) => {
      const boton = this.el("button", { type: "button", class: "ejemplo" }, [texto]);
      boton.addEventListener("click", () => alPulsar(texto));
      return boton;
    });
    this.refs.ejemplos().replaceChildren(
      this.el("span", { class: "ejemplos-etiqueta" }, ["Prueba con"]),
      ...botones,
    );
  },

  /* ---------- Piezas basicas ---------- */

  /** Foto/escudo con inicial de reserva si la imagen no carga. */
  avatar(url, nombre, { escudo = false, grande = false } = {}) {
    const clases = ["avatar", escudo ? "escudo" : "", grande ? "grande" : ""].filter(Boolean);
    const contenedor = this.el("span", { class: clases.join(" ") });
    const reserva = () => contenedor.replaceChildren(
      this.el("span", { class: "monograma" }, [(nombre || "?").trim().charAt(0).toUpperCase()])
    );
    if (url) {
      const imagen = this.el("img", { src: url, alt: "", loading: "lazy" });
      imagen.addEventListener("error", reserva);
      contenedor.append(imagen);
    } else {
      reserva();
    }
    return contenedor;
  },

  renderCandidatos(candidatos, tipo, alElegir) {
    const lista = candidatos.map((candidato) => {
      const url = tipo === "player"
        ? Formato.fotoJugador(Logica.idDesdeUid(candidato.uid, "a"))
        : candidato.image?.default;
      return this.el("button", { type: "button" }, [
        this.avatar(url, candidato.displayName, { escudo: tipo === "team" }),
        this.el("span", { class: "cand-texto" }, [
          this.el("span", {}, [candidato.displayName]),
          this.el("span", { class: "sub" }, [Formato.subtitulo(candidato.subtitle)]),
        ]),
        this.el("span", { class: "liga" }, [candidato.description || ""]),
      ]);
    });
    lista.forEach((boton, i) => boton.addEventListener("click", () => alElegir(candidatos[i])));
    this.refs.candidatos().replaceChildren(...lista);
  },

  /** Tarjeta con cabecera (titulo + algo a la derecha) y contenido. */
  tarjeta(titulo, contenido, { derecha = null, clase = "" } = {}) {
    const piezas = [];
    if (titulo || derecha) {
      piezas.push(this.el("div", { class: "tarjeta-cabecera" }, [
        this.el("h2", {}, [titulo || ""]),
        ...(derecha ? [derecha] : []),
      ]));
    }
    piezas.push(...(Array.isArray(contenido) ? contenido : [contenido]));
    return this.el("div", { class: `tarjeta ${clase}`.trim() }, piezas);
  },

  fichaCabecera({ avatarUrl, escudo, nombre, descripcion, etiqueta = null, derecha = [] }) {
    const titulo = [this.el("span", { class: "ficha-nombre" }, [nombre])];
    if (etiqueta) titulo.push(this.el("span", { class: "insignia" }, [etiqueta]));
    return this.el("div", { class: "tarjeta ficha" }, [
      this.avatar(avatarUrl, nombre, { escudo, grande: true }),
      this.el("div", { class: "ficha-texto" }, [
        this.el("div", { class: "ficha-titulo" }, titulo),
        this.el("div", { class: "ficha-desc" }, [descripcion]),
      ]),
      this.el("div", { class: "ficha-derecha" }, derecha),
    ]);
  },

  rapido(valor, etiqueta) {
    return this.el("div", { class: "rapido" }, [
      this.el("div", { class: "rapido-valor" }, [String(valor)]),
      this.el("div", { class: "rapido-etiqueta" }, [etiqueta]),
    ]);
  },

  /** Racha de forma: fichas V/E/D de los ultimos partidos (izq = mas viejo). */
  tiraForma(partidos, cuantos = 5) {
    const fichas = [...partidos.slice(0, cuantos)].reverse().map((p) => {
      const res = Formato.resultado(p.resultado);
      return this.el("span", {
        class: `chip ${res.clase}`,
        title: `${res.nombre} vs ${p.rival} (${p.golesFavor}-${p.golesContra})`,
      }, [res.texto]);
    });
    return this.el("div", { class: "forma" }, [
      this.el("span", { class: "forma-etiqueta" }, ["Forma"]),
      ...fichas,
    ]);
  },

  /** Fila de tiles. Cada uno: { etiqueta, valor, contexto, proporcion?, tono? } */
  tiles(definiciones) {
    const tile = ({ etiqueta, valor, contexto, proporcion = null, tono = "" }) => {
      const hijos = [
        this.el("div", { class: "etiqueta" }, [etiqueta]),
        this.el("div", { class: "valor" }, [valor]),
        this.el("div", { class: "contexto" }, [contexto]),
      ];
      if (proporcion !== null) {
        hijos.push(this.el("div", { class: "meter" }, [
          this.el("div", { class: "relleno", style: `width:${Math.round(proporcion * 100)}%` }),
        ]));
      }
      return this.el("div", { class: `tile ${tono}`.trim() }, hijos);
    };
    return this.el("div", { class: "tiles" }, definiciones.map(tile));
  },

  /** Tarjeta de lecturas: lo que dicen los datos, en frases contrastables. */
  tarjetaLecturas(lecturas) {
    if (!lecturas.length) return [];
    const marca = {
      bueno: ["M20 6L9 17l-5-5"],
      malo: ["M18 6L6 18", "M6 6l12 12"],
      acento: ["M12 2l2.4 7.4H22l-6 4.6 2.3 7.4-6.3-4.6L5.7 21.4 8 14 2 9.4h7.6z"],
      neutro: ["M5 12h14"],
    };
    const filas = lecturas.map(({ texto, tono }) =>
      this.el("li", { class: `lectura ${tono}` }, [
        this.el("span", { class: "lectura-marca" }, [this.icono(marca[tono] || marca.neutro, 14)]),
        this.el("span", {}, [texto]),
      ])
    );
    return [this.tarjeta("Lo que dicen los datos", this.el("ul", { class: "lecturas" }, filas))];
  },

  /* ---------- Celdas de tabla ---------- */

  /** Celda numerica; los ceros se atenuan para que destaque lo demas. */
  celdaNum(valor, extra = "") {
    const clase = `num${extra ? ` ${extra}` : ""}`;
    if (valor === 0) return this.el("td", { class: clase }, [this.el("span", { class: "cero" }, ["0"])]);
    return this.el("td", { class: clase }, [String(valor)]);
  },

  /** Celda con mini-barra proporcional al maximo de la columna. */
  celdaBarra(valor, maximo) {
    return this.el("td", { class: "num destacado" }, [
      this.el("span", { class: "celda-barra" }, [
        this.el("span", { class: "pista" }, [
          this.el("span", { class: "relleno", style: `width:${(valor / Math.max(1, maximo)) * 100}%;display:block` }),
        ]),
        String(valor),
      ]),
    ]);
  },

  celdaSede(enCasa) {
    return this.el("td", {}, [
      this.el("span", { class: "sede", title: enCasa ? "En casa" : "Fuera" }, [enCasa ? "C" : "F"]),
    ]);
  },

  celdaResultado(codigo) {
    const res = Formato.resultado(codigo);
    return this.el("td", {}, [this.el("span", { class: `chip ${res.clase}`, title: res.nombre }, [res.texto])]);
  },

  valorOrdenacion(texto) {
    const limpio = String(texto ?? "").trim().replace(/\s+/g, " ");
    if (/^-?\d+(?:[.,]\d+)?%?$/.test(limpio)) {
      return { tipo: "numero", valor: Number(limpio.replace("%", "").replace(",", ".")) };
    }
    return { tipo: "texto", valor: limpio };
  },

  compararCeldas(a, b, direccion = 1) {
    const va = this.valorOrdenacion(a);
    const vb = this.valorOrdenacion(b);
    if (va.tipo === "numero" && vb.tipo === "numero") return (va.valor - vb.valor) * direccion;
    return va.valor.localeCompare(vb.valor, "es", { numeric: true, sensitivity: "base" }) * direccion;
  },

  activarOrdenTabla(cabeceras, obtenerFilas, aplicarFilas) {
    let columnaActiva = -1;
    let direccion = 1;
    cabeceras.forEach((th, indice) => {
      const etiqueta = th.textContent;
      th.classList.add("ordenable");
      th.tabIndex = 0;
      th.setAttribute("role", "button");
      th.setAttribute("aria-label", `Ordenar por ${etiqueta}`);
      const ordenar = () => {
        direccion = columnaActiva === indice ? -direccion : 1;
        columnaActiva = indice;
        for (const otro of cabeceras) {
          otro.classList.remove("orden-asc", "orden-desc");
          otro.removeAttribute("aria-sort");
        }
        th.classList.add(direccion === 1 ? "orden-asc" : "orden-desc");
        th.setAttribute("aria-sort", direccion === 1 ? "ascending" : "descending");
        aplicarFilas(indice, direccion, obtenerFilas());
      };
      th.addEventListener("click", ordenar);
      th.addEventListener("keydown", (evento) => {
        if (evento.key === "Enter" || evento.key === " ") { evento.preventDefault(); ordenar(); }
      });
    });
  },

  /** Tabla completa: cabeceras (texto o {texto, num:true}) + filas ya creadas. */
  tabla(cabeceras, filas, { clase = "" } = {}) {
    const celdasCabecera = cabeceras.map((c) => {
      const { texto, num } = typeof c === "string" ? { texto: c, num: false } : c;
      return this.el("th", num ? { class: "num" } : {}, [texto]);
    });
    const encabezado = this.el("tr", {}, celdasCabecera);
    const cuerpo = this.el("tbody", {}, filas);
    this.activarOrdenTabla(celdasCabecera, () => [...cuerpo.children], (indice, direccion, actuales) => {
      actuales.sort((a, b) => this.compararCeldas(a.children[indice]?.textContent, b.children[indice]?.textContent, direccion));
      cuerpo.replaceChildren(...actuales);
    });
    return this.el("div", { class: "tabla-envoltura" }, [
      this.el("table", clase ? { class: clase } : {}, [
        this.el("thead", {}, [encabezado]),
        cuerpo,
      ]),
    ]);
  },

  /** Tabla paginada reutilizable. Recibe los datos originales y una fábrica
      de filas para crear únicamente los nodos visibles de cada página. */
  tablaPaginada(cabeceras, datos, crearFila, { clase = "", porPagina = 5, etiqueta = "registros" } = {}) {
    const celdasCabecera = cabeceras.map((c) => {
      const { texto, num } = typeof c === "string" ? { texto: c, num: false } : c;
      return this.el("th", num ? { class: "num" } : {}, [texto]);
    });
    const encabezado = this.el("tr", {}, celdasCabecera);
    let datosOrdenados = [...datos];
    const cuerpo = this.el("tbody");
    const tabla = this.el("div", { class: "tabla-envoltura" }, [
      this.el("table", clase ? { class: clase } : {}, [this.el("thead", {}, [encabezado]), cuerpo]),
    ]);
    const anterior = this.el("button", { type: "button", class: "paginador-flecha", "aria-label": "Página anterior" }, ["‹"]);
    const siguiente = this.el("button", { type: "button", class: "paginador-flecha", "aria-label": "Página siguiente" }, ["›"]);
    const paginas = this.el("div", { class: "paginador-paginas" });
    const informacion = this.el("span", { class: "paginador-info" });
    const totalPaginas = Math.max(1, Math.ceil(datos.length / porPagina));
    const controles = this.el("div", { class: "paginador-controles" }, [anterior, paginas, siguiente]);
    controles.hidden = totalPaginas <= 1;
    let pagina = 0;

    const render = () => {
      const inicio = pagina * porPagina;
      const fin = Math.min(inicio + porPagina, datos.length);
      cuerpo.replaceChildren(...datosOrdenados.slice(inicio, fin).map(crearFila));
      informacion.textContent = datos.length ? `${inicio + 1}–${fin} de ${datos.length} ${etiqueta}` : `0 ${etiqueta}`;
      anterior.disabled = pagina === 0;
      siguiente.disabled = pagina >= totalPaginas - 1;
      paginas.replaceChildren(...Array.from({ length: totalPaginas }, (_, indice) => {
        const boton = this.el("button", {
          type: "button",
          class: indice === pagina ? "paginador-pagina activo" : "paginador-pagina",
          "aria-label": `Ir a la página ${indice + 1}`,
          "aria-current": indice === pagina ? "page" : "false",
        }, [String(indice + 1)]);
        boton.addEventListener("click", () => { pagina = indice; render(); });
        return boton;
      }));
    };
    this.activarOrdenTabla(celdasCabecera, () => datosOrdenados, (indice, direccion, actuales) => {
      datosOrdenados = [...actuales].sort((a, b) => {
        const filaA = crearFila(a);
        const filaB = crearFila(b);
        return this.compararCeldas(filaA.children[indice]?.textContent, filaB.children[indice]?.textContent, direccion);
      });
      pagina = 0;
      render();
    });
    anterior.addEventListener("click", () => { if (pagina > 0) { pagina--; render(); } });
    siguiente.addEventListener("click", () => { if (pagina < totalPaginas - 1) { pagina++; render(); } });
    const navegacion = this.el("nav", { class: "paginador", "aria-label": `Paginación de ${etiqueta}` }, [
      informacion,
      controles,
    ]);
    render();
    return this.el("div", { class: "tabla-paginada" }, [tabla, navegacion]);
  },

  /* ---------- Grafico de columnas apiladas (generico) ----------
     filas: [{ fecha, azul, claro, tooltip: { titulo, sub, lineas } }]
     El azul es la metrica principal (abajo), el claro la secundaria (arriba). */
  tarjetaGrafico({ titulo, leyendaAzul, leyendaClaro, media, etiquetaMedia, filas }) {
    const cronologico = [...filas].reverse(); // izquierda = mas viejo, derecha = mas reciente
    const maximo = Math.max(1, ...cronologico.map((f) => f.azul + f.claro));
    const techo = Math.ceil(maximo / 2) * 2; // eje con numeros limpios (pares)

    const grafico = this.el("div", { class: "grafico" });

    // Gridlines horizontales con su tick; los pasos siempre dividen el techo
    const pasos = techo <= 4 ? techo : (techo % 4 === 0 ? 4 : techo % 3 === 0 ? 3 : 2);
    for (let i = 0; i <= pasos; i++) {
      const valor = (techo / pasos) * i;
      grafico.append(this.el("div", {
        class: valor === 0 ? "gridline base" : "gridline",
        style: `bottom:${(valor / techo) * 100}%`,
      }, [this.el("span", { class: "tick" }, [String(valor)])]));
    }

    // Linea de referencia con la media
    if (media !== null && cronologico.length > 1) {
      const altura = Math.min(100, (media / techo) * 100);
      grafico.append(
        this.el("div", { class: "linea-media", style: `bottom:${altura}%` }),
        this.el("span", { class: "etiqueta-media", style: `bottom:calc(${altura}% + 3px)` }, [etiquetaMedia]),
      );
    }

    const columnas = this.el("div", { class: "columnas" });
    const saltarEtiquetas = cronologico.length > 12; // con muchas columnas, fecha si / fecha no
    cronologico.forEach((fila, i) => {
      const pila = this.el("div", { class: "pila" });
      if (fila.claro > 0) {
        pila.append(this.el("div", { class: "segmento seg-clara", style: `height:${(fila.claro / techo) * 100}%` }));
      }
      if (fila.azul > 0) {
        const clase = fila.claro > 0 ? "segmento seg-azul" : "segmento seg-azul tope";
        pila.append(this.el("div", { class: clase, style: `height:${(fila.azul / techo) * 100}%` }));
      }

      const hit = this.el("div", {
        class: "hit", tabindex: "0", role: "img",
        "aria-label": `${fila.tooltip.titulo}. ${fila.tooltip.sub}`,
      });
      this.conectarTooltip(hit, fila.tooltip);

      const ocultarFecha = saltarEtiquetas && (cronologico.length - 1 - i) % 2 !== 0;
      const total = fila.azul + fila.claro;
      columnas.append(this.el("div", { class: "columna" }, [
        this.el("span", { class: "valor-columna", style: `bottom:calc(${(total / techo) * 100}% + 7px)` }, [String(total)]),
        pila,
        hit,
        this.el("div", { class: ocultarFecha ? "etiqueta-x oculta" : "etiqueta-x" }, [Formato.fechaCorta(fila.fecha)]),
      ]));
    });
    grafico.append(columnas);

    const leyenda = this.el("div", { class: "leyenda" }, [
      this.el("span", { class: "clave" }, [this.el("span", { class: "muestra azul" }), leyendaAzul]),
      this.el("span", { class: "clave" }, [this.el("span", { class: "muestra clara" }), leyendaClaro]),
    ]);

    return this.tarjeta(titulo, grafico, { derecha: leyenda, clase: "grafico-envoltura" });
  },

  conectarTooltip(hit, contenido) {
    const tooltip = this.refs.tooltip();
    const fila = ([clase, valor, etiqueta]) =>
      this.el("div", { class: "fila" }, [
        this.el("span", { class: `clave-linea ${clase}` }),
        this.el("strong", {}, [String(valor)]),
        this.el("span", {}, [etiqueta]),
      ]);
    const mostrar = () => {
      tooltip.replaceChildren(
        this.el("div", { class: "titulo" }, [contenido.titulo]),
        this.el("div", { class: "sub" }, [contenido.sub]),
        ...contenido.lineas.map(fila),
      );
      tooltip.style.display = "block";
    };
    const mover = (evento) => {
      const margen = 12;
      const ancho = tooltip.offsetWidth, alto = tooltip.offsetHeight;
      let x = evento.clientX + margen, y = evento.clientY - alto - margen;
      if (x + ancho > window.innerWidth - 8) x = evento.clientX - ancho - margen;
      if (y < 8) y = evento.clientY + margen;
      tooltip.style.left = `${x}px`;
      tooltip.style.top = `${y}px`;
    };
    const ocultar = () => { tooltip.style.display = "none"; };

    hit.addEventListener("pointerenter", mostrar);
    hit.addEventListener("pointermove", mover);
    hit.addEventListener("pointerleave", ocultar);
    hit.addEventListener("focus", () => {
      mostrar();
      const caja = hit.getBoundingClientRect();
      mover({ clientX: caja.left + caja.width / 2, clientY: caja.top });
    });
    hit.addEventListener("blur", ocultar);
  },
};
