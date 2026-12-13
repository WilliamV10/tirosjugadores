"use strict";

/* ============================================================
   Vistas — arma cada pantalla con las piezas de UI
   ============================================================ */
const Vistas = {
  pintar(...piezas) {
    UI.refs.resultados().replaceChildren(...piezas.flat());
  },

  panelSerie(titulo, analisis, etiquetaLinea) {
    if (!analisis) return [];
    const c = analisis.cumplimiento;
    const tendencia = {
      sube: ["↗", "Ascendente", "bueno"],
      baja: ["↘", "Descendente", "malo"],
      estable: ["→", "Estable", "neutro"],
    }[analisis.tendencia];
    const items = [
      c ? { etiqueta: etiquetaLinea, valor: Formato.porcentaje(c.porcentaje), detalle: `${c.veces} de ${c.n} partidos`, tono: c.porcentaje >= 60 ? "bueno" : "" } : null,
      c ? { etiqueta: "Cuota justa", valor: c.cuotaJusta ? Formato.numero(c.cuotaJusta) : "–", detalle: "sin margen de casa" } : null,
      { etiqueta: "Media ponderada", valor: Formato.numero(analisis.mediaPonderada), detalle: `simple ${Formato.numero(analisis.media)}` },
      { etiqueta: "Tendencia", valor: `${tendencia[0]} ${tendencia[1]}`, detalle: `${analisis.delta >= 0 ? "+" : ""}${Formato.numero(analisis.delta)} vs tramo anterior`, tono: tendencia[2] },
      { etiqueta: "Mediana y rango", valor: Formato.numero(analisis.mediana), detalle: `${Formato.numero(analisis.minimo)}–${Formato.numero(analisis.maximo)}` },
      { etiqueta: "Volatilidad", valor: analisis.volatilidad, detalle: `desv. ${Formato.numero(analisis.desviacion)}`, tono: analisis.volatilidad === "alta" ? "malo" : analisis.volatilidad === "baja" ? "bueno" : "" },
    ].filter(Boolean);
    return UI.tarjeta(titulo, UI.el("div", { class: "analisis-grid" }, items.map((item) =>
      UI.el("div", { class: `analisis-dato ${item.tono || ""}`.trim() }, [
        UI.el("span", { class: "analisis-etiqueta" }, [item.etiqueta]),
        UI.el("strong", {}, [item.valor]),
        UI.el("small", {}, [item.detalle]),
      ])
    )), { clase: "analisis-panel" });
  },

  panelProyeccion(ladoA, ladoB, opciones = {}) {
    const p = Logica.proyectarPartido(ladoA.filas, ladoB.filas, opciones);
    const vista = opciones.vista || "goles";
    const numero = (valor) => valor === null ? "–" : Formato.numero(valor);
    const porcentaje = (valor) => valor === null ? "–" : Formato.porcentaje(valor);
    const frecuencia = (valor) => valor === null
      ? "sin datos"
      : `${porcentaje(valor)} · justa ${valor ? Formato.numero(100 / valor) : "–"}`;
    const cuotaResultado = (valor) => valor ? `cuota justa ${Formato.numero(100 / valor)}` : "sin cuota calculable";
    const dato = (etiqueta, valor, detalle, clase = "") => UI.el("div", { class: `proyeccion-dato ${clase}`.trim() }, [
      UI.el("span", {}, [etiqueta]), UI.el("strong", {}, [valor]), UI.el("small", {}, [detalle]),
    ]);
    // Con ratings el 1X2 siempre se puede mostrar: la fuerza de los dos equipos
    // esta medida en la misma escala aunque jueguen en ligas distintas. Sin
    // ellos se sigue ocultando cuando las rachas no son comparables.
    const resultadoConcluyente = p.resultado && (p.origen === "ratings" || p.confianza.etiqueta !== "baja");
    const grupos = {
      resultado: resultadoConcluyente ? [
        dato(`Gana · ${ladoA.equipo.displayName}`, porcentaje(p.resultado.victoriaA), cuotaResultado(p.resultado.victoriaA), "a"),
        dato("Empate", porcentaje(p.resultado.empate), cuotaResultado(p.resultado.empate), "central"),
        dato(`Gana · ${ladoB.equipo.displayName}`, porcentaje(p.resultado.victoriaB), cuotaResultado(p.resultado.victoriaB), "b"),
        dato("Marcador más probable", p.resultado.marcador, `${porcentaje(p.resultado.probMarcador)} individual`, "central"),
      ] : p.resultado ? [
        dato("Resultado 1X2", "No concluyente", "las muestras no permiten comparar fuerza absoluta", "central"),
        dato(`Gana · ${ladoA.equipo.displayName}`, "–", "sin porcentaje fiable", "a"),
        dato("Empate", "–", "sin porcentaje fiable", "central"),
        dato(`Gana · ${ladoB.equipo.displayName}`, "–", "sin porcentaje fiable", "b"),
      ] : [dato("Resultado", "–", "No hay suficientes goles registrados", "central")],
      goles: [
        dato(`Goles · ${ladoA.equipo.displayName}`, numero(p.golesA), "ataque A + defensa B", "a"),
        dato("Total de goles", numero(p.totalGoles), `+${String(p.lineaGoles).replace(".", ",")}: ${frecuencia(p.probGoles)}`, "central"),
        dato(`Goles · ${ladoB.equipo.displayName}`, numero(p.golesB), "ataque B + defensa A", "b"),
        dato("Ambos marcan", porcentaje(p.probAmbos), frecuencia(p.probAmbos), "central"),
      ],
      corners: [
        dato(`Córners · ${ladoA.equipo.displayName}`, numero(p.cornersA),
          p.origen === "ratings" ? `+4,5: ${porcentaje(Logica.probabilidadEquipo(p.cornersA, 4.5, Logica.DISPERSION.corners))}` : "saca A + concede B", "a"),
        dato("Total de córners", numero(p.totalCorners), `+${String(p.lineaCorners).replace(".", ",")}: ${frecuencia(p.probCorners)}`, "central"),
        dato(`Córners · ${ladoB.equipo.displayName}`, numero(p.cornersB),
          p.origen === "ratings" ? `+4,5: ${porcentaje(Logica.probabilidadEquipo(p.cornersB, 4.5, Logica.DISPERSION.corners))}` : "saca B + concede A", "b"),
      ],
      tiros: [
        dato(`Tiros · ${ladoA.equipo.displayName}`, numero(p.tirosA), "realizados + concedidos", "a"),
        dato("Total de tiros", numero(p.totalTiros), "media de la muestra", "central"),
        dato(`Tiros · ${ladoB.equipo.displayName}`, numero(p.tirosB), "realizados + concedidos", "b"),
        dato(`A puerta · ${ladoA.equipo.displayName}`, numero(p.tirosPuertaA),
          p.origen === "ratings" ? `+3,5: ${porcentaje(Logica.probabilidadEquipo(p.tirosPuertaA, 3.5, Logica.DISPERSION.tiros))}` : "media ponderada propia", "a"),
        dato("Total a puerta", numero(p.totalTirosPuerta),
          p.distribucionTiros ? `+7,5: ${porcentaje(Logica.probabilidadSobre(p.distribucionTiros.totales, 7.5))}` : "suma de ambos", "central"),
        dato(`A puerta · ${ladoB.equipo.displayName}`, numero(p.tirosPuertaB),
          p.origen === "ratings" ? `+3,5: ${porcentaje(Logica.probabilidadEquipo(p.tirosPuertaB, 3.5, Logica.DISPERSION.tiros))}` : "media ponderada propia", "b"),
      ],
    };
    const nombreA = ladoA.equipo.displayName;
    const nombreB = ladoB.equipo.displayName;
    const pp = p.primeraParte;
    grupos.primera = pp ? [
      dato(`1ª parte · ${nombreA}`, numero(p.golesPrimeraA), `${Formato.porcentaje(p.fraccionPrimera * 100)} de sus goles esperados`, "a"),
      dato("Goles antes del descanso", numero(p.golesPrimeraA + p.golesPrimeraB),
        `+0,5: ${frecuencia(Logica.probabilidadSobre(pp.totales, 0.5))} · +1,5: ${porcentaje(Logica.probabilidadSobre(pp.totales, 1.5))}`, "central"),
      dato(`1ª parte · ${nombreB}`, numero(p.golesPrimeraB), "misma fracción de la liga", "b"),
      dato("Al descanso", `${porcentaje(pp.victoriaA)} · ${porcentaje(pp.empate)} · ${porcentaje(pp.victoriaB)}`,
        `gana ${nombreA} · empate · gana ${nombreB}`, "central"),
    ] : [dato("1ª parte", "–", "sin proyección de goles", "central")];
    const tar = p.distribucionTarjetas;
    grupos.tarjetas = tar ? [
      dato(`Tarjetas · ${nombreA}`, numero(p.tarjetasA),
        `+1,5: ${porcentaje(Logica.probabilidadEquipo(p.tarjetasA, 1.5, Logica.DISPERSION.tarjetas))} · +2,5: ${porcentaje(Logica.probabilidadEquipo(p.tarjetasA, 2.5, Logica.DISPERSION.tarjetas))}`, "a"),
      dato("Total de tarjetas", numero(p.totalTarjetas),
        `+3,5: ${porcentaje(Logica.probabilidadSobre(tar.totales, 3.5))} · +4,5: ${frecuencia(Logica.probabilidadSobre(tar.totales, 4.5))}`, "central"),
      dato(`Tarjetas · ${nombreB}`, numero(p.tarjetasB),
        `+1,5: ${porcentaje(Logica.probabilidadEquipo(p.tarjetasB, 1.5, Logica.DISPERSION.tarjetas))} · +2,5: ${porcentaje(Logica.probabilidadEquipo(p.tarjetasB, 2.5, Logica.DISPERSION.tarjetas))}`, "b"),
    ] : [dato("Tarjetas", "–", "sin incidencias con minuto para estos equipos", "central")];
    grupos.lineas = [];
    const items = grupos[vista] || grupos.goles;
    const titulos = {
      resultado: "Probabilidades estimadas 1X2", goles: "Proyección de goles", primera: "Primera parte",
      corners: "Proyección de córners", tarjetas: "Proyección de tarjetas", tiros: "Proyección de tiros",
      lineas: "Explorador de líneas",
    };
    // Piezas graficas de cada vista, debajo de las cifras
    const extras = [];
    // Lo que dice la casa frente al modelo solo, cuando hay cuotas (agenda de ESPN)
    if ((vista === "resultado" || vista === "goles") && p.mercado) {
      const m = p.mercado;
      const cuota = (v) => Number.isFinite(v) ? Formato.numero(v, 2) : "–";
      const lecturas = vista === "resultado"
        ? [["victoriaLocal", `1 · ${nombreA}`], ["empate", "X"], ["victoriaVisitante", `2 · ${nombreB}`]]
        : [[`goles+${m.linea}`, `Más de ${Logica.textoLinea(m.linea ?? 2.5)}`], [`goles-${m.linea}`, `Menos de ${Logica.textoLinea(m.linea ?? 2.5)}`]];
      const filas = lecturas.map(([clave, etiqueta]) => {
        const l = Mercado.lecturaDeOpcion(clave, p);
        const publicado = vista === "resultado"
          ? { victoriaLocal: p.resultado.victoriaA, empate: p.resultado.empate, victoriaVisitante: p.resultado.victoriaB }[clave]
          : (clave.includes("+") ? Logica.probabilidadSobre(p.resultado.totales, m.linea) : 100 - Logica.probabilidadSobre(p.resultado.totales, m.linea));
        return l ? UI.el("tr", {}, [
          UI.el("td", {}, [etiqueta]),
          UI.el("td", { class: "num" }, [cuota(l.cuota)]),
          UI.el("td", { class: "num" }, [porcentaje(l.casa)]),
          UI.el("td", { class: "num" }, [porcentaje(l.modelo)]),
          UI.el("td", { class: "num destacado" }, [porcentaje(publicado)]),
          UI.el("td", { class: l.coincide ? "sube" : "baja" }, [l.coincide ? "coincide" : "no lo ve"]),
        ]) : null;
      }).filter(Boolean);
      if (filas.length) {
        extras.push(UI.el("h3", { class: "subtitulo-grafico" }, [`La casa (${m.cuotas?.fuente || "cuotas"}) frente al modelo`]),
          UI.tabla(["", { texto: "Cuota", num: true }, { texto: "Casa", num: true }, { texto: "Modelo solo", num: true }, { texto: "Publicado", num: true }, "Lectura"], filas),
          UI.el("p", { class: "nota" }, [`«Casa» es la probabilidad sin el margen (${Number.isFinite(m.margen1x2) ? Formato.numero(m.margen1x2 * 100, 1) + " %" : "–"} en el 1X2). «Publicado» mezcla el modelo con la casa: es la cifra de toda la ficha. Medido sobre años de cuotas de cierre, la casa acierta el reparto de fuerzas mejor que cualquier modelo de forma; cuando el modelo solo ve mucho más que ella, suele equivocarse el modelo.`]));
      }
    }
    if (vista === "resultado" && resultadoConcluyente) {
      extras.push(UI.el("h3", { class: "subtitulo-grafico" }, ["Marcador exacto"]),
        Graficos.mapaMarcadores(p.resultado.matriz, { nombreA, nombreB }));
    }
    const histogramaDe = (totales, maximo, unidad) => {
      const agrupados = new Array(maximo + 1).fill(0);
      totales.forEach((prob, valor) => { agrupados[Math.min(maximo, valor)] += prob; });
      return Graficos.histograma(agrupados.map((valor, i) => ({
        etiqueta: i === maximo ? `${i}+` : String(i), titulo: `${i === maximo ? `${i} o más` : i} ${unidad}`, valor,
      })), { nombre: "escenarios" });
    };
    if (vista === "goles" && p.resultado) {
      extras.push(UI.el("h3", { class: "subtitulo-grafico" }, ["Reparto del total de goles"]), histogramaDe(p.resultado.totales, 7, "goles"));
    }
    if (vista === "tarjetas" && tar) {
      extras.push(UI.el("h3", { class: "subtitulo-grafico" }, ["Reparto del total de tarjetas"]), histogramaDe(tar.totales, 10, "tarjetas"));
    }
    if (vista === "corners" && p.distribucionCorners) {
      extras.push(UI.el("h3", { class: "subtitulo-grafico" }, ["Reparto del total de córners"]), histogramaDe(p.distribucionCorners.totales, 16, "córners"));
    }
    if (vista === "lineas") {
      extras.push(Graficos.exploradorLineas(
        Logica.exploradorDeLineas(p, opciones.neutro, { nombreLocal: nombreA, nombreVisitante: nombreB }),
        { seleccion: opciones.mercadoLineas, alCambiar: opciones.alCambiarMercadoLineas },
      ));
    }
    const barraResultado = vista === "resultado" && resultadoConcluyente
      ? UI.el("div", {
        class: "resultado-barra",
        role: "img",
        "aria-label": `${porcentaje(p.resultado.victoriaA)} victoria local, ${porcentaje(p.resultado.empate)} empate y ${porcentaje(p.resultado.victoriaB)} victoria visitante`,
      }, [
        UI.el("span", { class: "resultado-segmento a", style: `width:${p.resultado.victoriaA}%` }, [porcentaje(p.resultado.victoriaA)]),
        UI.el("span", { class: "resultado-segmento empate", style: `width:${p.resultado.empate}%` }, [porcentaje(p.resultado.empate)]),
        UI.el("span", { class: "resultado-segmento b", style: `width:${p.resultado.victoriaB}%` }, [porcentaje(p.resultado.victoriaB)]),
      ])
      : null;
    const contextoResultado = vista === "resultado" && p.resultado
      ? (p.origen === "ratings"
        ? `Ratings de ataque y defensa · confianza ${p.confianza.etiqueta} (${Formato.porcentaje(p.confianza.porcentaje)}): ${p.confianza.motivo}. Todos los porcentajes de esta ficha salen de las mismas dos tasas: ${Formato.numero(p.golesA)} y ${Formato.numero(p.golesB)} goles esperados.`
        : `Sin modelo publicado: medias de la muestra encogidas hacia la media histórica. Confianza ${p.confianza.etiqueta} (${Formato.porcentaje(p.confianza.porcentaje)}): ${p.confianza.motivo} · ${ladoA.equipo.displayName}: ${p.muestraResultadoA} ${p.usaContextoLocal ? "como local" : "generales"} · ${ladoB.equipo.displayName}: ${p.muestraResultadoB} ${p.usaContextoVisita ? "como visitante" : "generales"}.`)
      : null;
    return UI.tarjeta(titulos[vista] || titulos.goles, [
      ...(barraResultado ? [barraResultado] : []),
      ...(items.length ? [UI.el("div", { class: `proyeccion-grid vista-${vista}` }, items)] : []),
      ...extras,
      UI.el("p", { class: "nota" }, [contextoResultado || (vista === "lineas"
        ? "Cada línea sale de la misma rejilla que el resto de la ficha; el gris es un partido entre dos equipos medios de esta competición."
        : "Estimación transparente basada en los partidos filtrados; no es xG ni garantiza un resultado.")]),
      ...this.notaCalibracion(opciones.calibracion, vista),
      ...(vista === "resultado" ? [UI.el("p", { class: "nota advertencia-modelo" }, [
        p.origen !== "ratings" && p.confianza.etiqueta === "baja"
          ? "Las rachas pertenecen a contextos poco comparables y no hay ratings publicados para estos equipos. El modelo oculta el 1X2 porque una racha ganadora en una liga distinta no demuestra superioridad absoluta."
          : "No considera alineaciones, lesiones, sanciones, árbitro, descanso ni motivación competitiva. Es una referencia estadística, no una recomendación de apuesta."])] : []),
    ], { clase: "proyeccion-panel" });
  },

  /** Paso 6 del plan: en vez de una advertencia genérica, el acierto real
      medido por bd/backtest.js sobre la última temporada. */
  notaCalibracion(calibracion, vista) {
    // Sólo hay curva medida para los mercados que el backtest evalúa. La vista
    // de tiros no tiene ninguna, y enseñarle la del 1X2 sería engañoso.
    // Primero la curva por familia (generar-modelo.js desde el 26-09-2026);
    // si el modelo publicado es anterior, las cuatro curvas de siempre.
    const familia = { resultado: "resultado", goles: "goles", primera: "primeraParte", corners: "corners", tarjetas: "tarjetas", tiros: "tiros" }[vista];
    const curva = calibracion?.familias?.[familia]?.curva
      || calibracion?.curvas?.[{ resultado: "resultado", goles: "goles", corners: "corners" }[vista]];
    if (!curva?.length) return [];
    const tramos = curva.filter((punto) => punto.n >= 100).slice(-3);
    if (!tramos.length) return [];
    const texto = tramos
      .map((punto) => `${Math.round(punto.anuncia)} % → ${Math.round(punto.acierta)} %`)
      .join(" · ");
    return [UI.el("p", { class: "nota calibracion" }, [
      `Comprobado sobre ${calibracion.partidos.toLocaleString("es-ES")} partidos desde ${calibracion.desde}: cuando el modelo anuncia estos porcentajes, acierta estos otros — ${texto}.`,
    ])];
  },

  panelPerfilTiros(perfil, n, etiquetaMetrica) {
    const porcentaje = (valor) => Formato.porcentaje(valor);
    const distribucion = perfil.distribucion;
    const items = [
      { etiqueta: "Precisión", valor: porcentaje(perfil.precision), detalle: "a puerta / tiros totales" },
      { etiqueta: "Conversión", valor: porcentaje(perfil.conversion), detalle: "goles / tiros totales" },
      { etiqueta: "Gol por tiro a puerta", valor: porcentaje(perfil.golesPorTiroPuerta), detalle: "goles / tiros a puerta" },
      { etiqueta: "Racha sobre la línea", valor: perfil.rachaLinea, detalle: perfil.rachaLinea === 1 ? "1 partido seguido" : `${perfil.rachaLinea} partidos seguidos` },
      { etiqueta: "Sin rematar", valor: `${perfil.sinRematar}/${n}`, detalle: "partidos con 0 tiros" },
    ];
    const resumenDistribucion = `0: ${distribucion.cero} · 1: ${distribucion.uno} · 2: ${distribucion.dos} · 3+: ${distribucion.tresMas}`;
    return UI.tarjeta(`Perfil de remate · ${etiquetaMetrica}`, [
      UI.el("div", { class: "analisis-grid perfil-tiros-grid" }, items.map((item) =>
        UI.el("div", { class: "analisis-dato" }, [
          UI.el("span", { class: "analisis-etiqueta" }, [item.etiqueta]),
          UI.el("strong", {}, [String(item.valor)]),
          UI.el("small", {}, [item.detalle]),
        ])
      )),
      UI.el("p", { class: "nota distribucion-tiros" }, [`Distribución en ${n} partidos (${etiquetaMetrica.toLowerCase()}): ${resumenDistribucion}.`]),
    ], { clase: "analisis-panel" });
  },

  avanzadoJugador(partidos) {
    const lineas = [0.5, 1.5, 2.5, 3.5];
    const matriz = Logica.matrizLineas(partidos.slice(0, 10), "tiros", lineas);
    const filasMatriz = matriz.map(({ fila, cumple }) => UI.el("tr", {}, [
      UI.el("td", { class: "tenue" }, [Formato.fechaCorta(fila.fecha)]), UI.el("td", {}, [fila.rival]),
      ...cumple.map((ok) => UI.el("td", { class: `num matriz-${ok ? "si" : "no"}` }, [ok ? "✓" : "–"])),
    ]));
    const ventanas = Logica.ventanasSerie(partidos, (p) => p.tiros, 1.5);
    const precision = (filas) => {
      const tiros = filas.reduce((s, p) => s + p.tiros, 0);
      const puerta = filas.reduce((s, p) => s + p.tirosPuerta, 0);
      return tiros ? puerta * 100 / tiros : 0;
    };
    const intervaloTiros = Logica.intervaloHabitual(partidos, (p) => p.tiros);
    const intervaloPuerta = Logica.intervaloHabitual(partidos, (p) => p.tirosPuerta);
    const movil = Logica.mediaMovil(partidos, (p) => p.tiros, 5).slice(-10);
    const graficaMovil = UI.el("div", { class: "mini-serie" }, movil.map((p) => UI.el("div", { class: "mini-serie-item" }, [
      UI.el("span", { class: "mini-serie-barra", style: `height:${Math.min(100, p.valor * 15)}%`, title: Formato.numero(p.valor) }),
      UI.el("small", {}, [Formato.fechaCorta(p.fecha)]),
    ])));
    const racha = UI.el("div", { class: "racha-visual", "aria-label": "Últimos partidos sobre la línea de 2+ tiros" },
      partidos.slice(0, 15).reverse().map((p) => UI.el("span", {
        class: p.tiros > 1.5 ? "cumple" : "falla", title: `${p.rival}: ${p.tiros} tiros`,
      }, [String(p.tiros)])));
    return UI.el("details", { class: "tarjeta analisis-desplegable" }, [
      UI.el("summary", {}, [UI.el("strong", {}, ["Análisis avanzado de tiros"]), UI.el("span", {}, ["líneas, estabilidad y evolución"])]),
      UI.el("div", { class: "analisis-avanzado-contenido" }, [
        UI.el("section", {}, [UI.el("h3", {}, ["Consistencia por línea"]), UI.tabla(["Fecha", "Rival", "1+", "2+", "3+", "4+"], filasMatriz)]),
        UI.el("section", {}, [UI.el("h3", {}, ["Estabilidad al ampliar la muestra"]), UI.el("div", { class: "ventanas-grid" }, ventanas.map((v) => UI.el("div", {}, [
          UI.el("strong", {}, [`${Formato.porcentaje(v.analisis.cumplimiento.porcentaje)}`]), UI.el("span", {}, [`últimos ${v.ventana}`]),
        ])))]),
        UI.el("section", {}, [UI.el("h3", {}, ["Rango habitual y precisión"]), UI.el("div", { class: "ventanas-grid" }, [
          ["Tiros", intervaloTiros], ["A puerta", intervaloPuerta],
        ].map(([nombre, x]) => UI.el("div", {}, [UI.el("strong", {}, [x ? `${Formato.numero(x.inferior, 1)}–${Formato.numero(x.superior, 1)}` : "–"]), UI.el("span", {}, [`${nombre} · volatilidad ${x?.volatilidad || "–"}`])]))),
          UI.el("p", { class: "nota" }, [`Precisión últimos 5: ${Formato.porcentaje(precision(partidos.slice(0, 5)))} · últimos ${partidos.length}: ${Formato.porcentaje(precision(partidos))}.`])]),
        UI.el("section", {}, [UI.el("h3", {}, ["Racha sobre 2+ tiros"]), racha]),
        UI.el("section", {}, [UI.el("h3", {}, ["Promedio móvil de 5 partidos"]), graficaMovil]),
      ]),
    ]);
  },

  /* ============================================================
     Vista 1 — tiros por jugador
     ============================================================ */
  jugador(jugador, idJugador, partidos, { linea = 1.5, metrica = "tiros" } = {}) {
    const resumen = Logica.resumenJugador(partidos);
    const proporcion = (veces) => (resumen.n ? veces / resumen.n : 0);

    const cabecera = UI.fichaCabecera({
      avatarUrl: Formato.fotoJugador(idJugador),
      nombre: jugador.displayName,
      etiqueta: jugador.subtitle || null,
      descripcion: [jugador.description, `últimos ${Formato.partidos(resumen.n)}`].filter(Boolean).join(" · "),
      derecha: [
        UI.rapido(resumen.goles, resumen.goles === 1 ? "gol" : "goles"),
        UI.rapido(resumen.asistencias, "asistencias"),
      ],
    });

    const tiles = UI.tiles([
      { etiqueta: "Tiros por partido", valor: Formato.numero(resumen.promedioTiros), contexto: `últimos ${resumen.n} partidos` },
      { etiqueta: "Tiros a puerta por partido", valor: Formato.numero(resumen.promedioPuerta), contexto: `últimos ${resumen.n} partidos` },
      { etiqueta: "Partidos con 1+ tiro", valor: `${resumen.conUnTiro}/${resumen.n}`, contexto: "tiro de cualquier tipo", proporcion: proporcion(resumen.conUnTiro) },
      { etiqueta: "Partidos con 1+ tiro a puerta", valor: `${resumen.conUnTiroPuerta}/${resumen.n}`, contexto: "entre los tres palos", proporcion: proporcion(resumen.conUnTiroPuerta) },
    ]);

    const grafico = UI.tarjetaGrafico({
      titulo: "Tiros por partido",
      leyendaAzul: "A puerta",
      leyendaClaro: "Fuera / bloqueado",
      media: resumen.promedioTiros,
      etiquetaMedia: `media ${Formato.numero(resumen.promedioTiros)}`,
      filas: partidos.map((p) => ({
        fecha: p.fecha,
        azul: p.tirosPuerta,
        claro: p.tiros - p.tirosPuerta,
        tooltip: {
          titulo: `vs ${p.rival}`,
          sub: `${Formato.fechaLarga(p.fecha)} · ${p.competicion} · ${Formato.resultado(p.resultado).texto} ${p.marcador}`,
          lineas: [
            ["azul", p.tirosPuerta, "tiros a puerta"],
            ["clara", p.tiros - p.tirosPuerta, "fuera / bloqueados"],
            ["vacia", p.tiros, "tiros totales"],
          ],
        },
      })),
    });

    const maxTiros = Math.max(1, ...partidos.map((p) => p.tiros));
    const filas = partidos.map((p) => UI.el("tr", {}, [
      UI.el("td", { class: "tenue" }, [Formato.fechaLarga(p.fecha)]),
      UI.el("td", {}, [p.rival]),
      UI.el("td", { class: "tenue" }, [p.competicion]),
      UI.celdaResultado(p.resultado),
      UI.el("td", { class: "tenue" }, [p.marcador]),
      UI.celdaNum(p.goles),
      UI.celdaNum(p.asistencias),
      UI.celdaBarra(p.tiros, maxTiros),
      UI.celdaNum(p.tirosPuerta, "destacado"),
      UI.celdaNum(p.amarillas),
    ]));

    const tabla = UI.tarjeta(
      `Últimos ${partidos.length} partidos de ${jugador.displayName}`,
      UI.tabla(
        ["Fecha", "Rival", "Competición", "Res", "Marcador",
          { texto: "G", num: true }, { texto: "A", num: true }, { texto: "Tiros", num: true },
          { texto: "A puerta", num: true }, { texto: "TA", num: true }],
        filas,
      ),
    );

    const esPuerta = metrica === "tirosPuerta";
    const clave = esPuerta ? "tirosPuerta" : "tiros";
    const etiqueta = esPuerta ? "Tiros a puerta" : "Tiros totales";
    const analisis = Logica.analizarSerie(partidos, (p) => p[clave], linea);
    const perfilTiros = Logica.perfilTirosJugador(partidos, clave, linea);
    this.pintar(
      cabecera,
      tiles,
      this.panelSerie(`Probabilidad y distribución · ${etiqueta}`, analisis, `${Math.floor(linea + 1)}+ ${esPuerta ? "a puerta" : "tiros"}`),
      this.panelPerfilTiros(perfilTiros, partidos.length, etiqueta),
      UI.tarjetaLecturas(Logica.lecturasJugador(partidos, resumen)),
      grafico,
      this.avanzadoJugador(partidos),
      tabla,
    );
  },

  /* ============================================================
     Vista 2 — partidos recientes de un equipo
     ============================================================ */
  partidos(equipo, partidos, { linea = 2.5 } = {}) {
    const resumen = Logica.resumenEquipo(partidos);

    const cabecera = UI.fichaCabecera({
      avatarUrl: equipo.image?.default,
      escudo: true,
      nombre: equipo.displayName,
      etiqueta: Formato.subtitulo(equipo.subtitle) || null,
      descripcion: `últimos ${Formato.partidos(resumen.n)} · todas las competiciones`,
      derecha: [UI.tiraForma(partidos)],
    });

    const tiles = UI.tiles([
      { etiqueta: "Balance V-E-D", valor: `${resumen.victorias}-${resumen.empates}-${resumen.derrotas}`, contexto: `últimos ${resumen.n} partidos` },
      { etiqueta: "Goles a favor", valor: Formato.numero(resumen.mediaFavor), contexto: "por partido" },
      { etiqueta: "Goles en contra", valor: Formato.numero(resumen.mediaContra), contexto: "por partido" },
      { etiqueta: "Porterías a cero", valor: `${resumen.porteriasCero}/${resumen.n}`, contexto: "partidos sin encajar", proporcion: resumen.n ? resumen.porteriasCero / resumen.n : 0 },
    ]);

    const grafico = UI.tarjetaGrafico({
      titulo: "Goles por partido",
      leyendaAzul: "A favor",
      leyendaClaro: "En contra",
      media: resumen.mediaTotal,
      etiquetaMedia: `media ${Formato.numero(resumen.mediaTotal)} goles`,
      filas: partidos.map((p) => ({
        fecha: p.fecha,
        azul: p.golesFavor,
        claro: p.golesContra,
        tooltip: {
          titulo: `vs ${p.rival}`,
          sub: `${Formato.fechaLarga(p.fecha)} · ${p.competicion} · ${p.enCasa ? "en casa" : "fuera"}`,
          lineas: [
            ["azul", p.golesFavor, "goles a favor"],
            ["clara", p.golesContra, "goles en contra"],
            ["vacia", p.golesFavor + p.golesContra, "goles en el partido"],
          ],
        },
      })),
    });

    const maxGoles = Math.max(1, ...partidos.map((p) => p.golesFavor + p.golesContra));
    const filas = partidos.map((p) => UI.el("tr", {}, [
      UI.el("td", { class: "tenue" }, [Formato.fechaLarga(p.fecha)]),
      UI.el("td", {}, [p.rival]),
      UI.el("td", { class: "tenue" }, [p.competicion]),
      UI.celdaSede(p.enCasa),
      UI.celdaResultado(p.resultado),
      UI.el("td", { class: "destacado" }, [`${p.golesFavor}-${p.golesContra}`]),
      UI.el("td", { class: "num tenue" }, [Number.isFinite(p.goles1t) ? `${p.goles1t}-${p.goles1tContra}` : "–"]),
      UI.el("td", { class: "num" }, [Number.isFinite(p.tarjetas) ? `${p.tarjetas}-${p.tarjetasContra}` : "–"]),
      UI.celdaBarra(p.golesFavor + p.golesContra, maxGoles),
    ]));

    const tabla = UI.tarjeta(
      `Últimos ${partidos.length} partidos de ${equipo.displayName}`,
      UI.tabla(
        ["Fecha", "Rival", "Competición", "Sede", "Res", "Marcador", { texto: "Descanso", num: true }, { texto: "Tarjetas", num: true }, { texto: "Goles", num: true }],
        filas,
      ),
    );

    const analisis = Logica.analizarSerie(partidos, (p) => p.golesFavor + p.golesContra, linea);
    this.pintar(cabecera, tiles, this.panelSerie("Probabilidad y distribución de goles", analisis, `Más de ${String(linea).replace(".", ",")} goles`), UI.tarjetaLecturas(Logica.lecturasEquipo(partidos, resumen)), grafico,
      Graficos.tarjetaTramos(partidos),
      Graficos.tarjetaTramos(partidos, { titulo: "Cuándo ven tarjetas", metrica: "tarjetas" }),
      tabla);
  },

  /* ============================================================
     Vista 3 — corners de un equipo
     ============================================================ */
  corners(equipo, partidos, { linea = 9.5 } = {}) {
    const resumen = Logica.resumenCorners(partidos);
    const tieneDatos = (p) => p.cornersFavor !== null;

    const cabecera = UI.fichaCabecera({
      avatarUrl: equipo.image?.default,
      escudo: true,
      nombre: equipo.displayName,
      etiqueta: Formato.subtitulo(equipo.subtitle) || null,
      descripcion: `córners de los últimos ${Formato.partidos(partidos.length)}`,
      derecha: [UI.tiraForma(partidos)],
    });

    const contexto = `sobre ${resumen.n} partidos con datos`;
    const tiles = UI.tiles([
      { etiqueta: "Córners a favor", valor: Formato.numero(resumen.mediaFavor), contexto: `por partido · ${contexto}` },
      { etiqueta: "Córners concedidos", valor: Formato.numero(resumen.mediaContra), contexto: `por partido · ${contexto}` },
      { etiqueta: "Córners totales", valor: Formato.numero(resumen.mediaTotal), contexto: `por partido · ${contexto}` },
      { etiqueta: "Partidos con 10+ córners", valor: `${resumen.conDiezMas}/${resumen.n}`, contexto: "total del partido", proporcion: resumen.n ? resumen.conDiezMas / resumen.n : 0 },
    ]);

    const conDatos = partidos.filter(tieneDatos);
    const grafico = UI.tarjetaGrafico({
      titulo: "Córners por partido",
      leyendaAzul: "A favor",
      leyendaClaro: "Concedidos",
      media: resumen.mediaTotal,
      etiquetaMedia: `media ${Formato.numero(resumen.mediaTotal)}`,
      filas: conDatos.map((p) => ({
        fecha: p.fecha,
        azul: p.cornersFavor,
        claro: p.cornersContra,
        tooltip: {
          titulo: `vs ${p.rival}`,
          sub: `${Formato.fechaLarga(p.fecha)} · ${p.competicion} · ${Formato.resultado(p.resultado).texto} ${p.golesFavor}-${p.golesContra}`,
          lineas: [
            ["azul", p.cornersFavor, "córners a favor"],
            ["clara", p.cornersContra, "concedidos"],
            ["vacia", p.cornersFavor + p.cornersContra, "córners totales"],
          ],
        },
      })),
    });

    const maxTotal = Math.max(1, ...conDatos.map((p) => p.cornersFavor + p.cornersContra));
    const sinDato = () => UI.el("td", { class: "num tenue" }, ["–"]);
    const filas = partidos.map((p) => UI.el("tr", {}, [
      UI.el("td", { class: "tenue" }, [Formato.fechaLarga(p.fecha)]),
      UI.el("td", {}, [p.rival]),
      UI.el("td", { class: "tenue" }, [p.competicion]),
      UI.celdaSede(p.enCasa),
      UI.celdaResultado(p.resultado),
      UI.el("td", { class: "tenue" }, [`${p.golesFavor}-${p.golesContra}`]),
      ...(tieneDatos(p)
        ? [UI.celdaNum(p.cornersFavor), UI.celdaNum(p.cornersContra), UI.celdaBarra(p.cornersFavor + p.cornersContra, maxTotal)]
        : [sinDato(), sinDato(), sinDato()]),
    ]));

    const contenido = [
      UI.tabla(
        ["Fecha", "Rival", "Competición", "Sede", "Res", "Marcador",
          { texto: "A favor", num: true }, { texto: "Concedidos", num: true }, { texto: "Total", num: true }],
        filas,
      ),
    ];
    if (resumen.sinDatos > 0) {
      contenido.push(UI.el("p", { class: "nota" }, [
        `ESPN no publica córners de ${resumen.sinDatos} de estos partidos (amistosos o rondas menores); no cuentan en las medias.`,
      ]));
    }

    const tabla = UI.tarjeta(`Córners de los últimos ${partidos.length} partidos`, contenido);
    const analisis = Logica.analizarSerie(partidos, (p) => p.cornersFavor === null ? NaN : p.cornersFavor + p.cornersContra, linea);
    this.pintar(cabecera, tiles, this.panelSerie("Probabilidad y distribución de córners", analisis, `Más de ${String(linea).replace(".", ",")} córners`), UI.tarjetaLecturas(Logica.lecturasCorners(partidos, resumen)), grafico, tabla);
  },

  /* ============================================================
     Vista 4 — agenda diaria por competición
     ============================================================ */
  hoy(ligas, alAnalizar, {
    dia = 0, alCambiarDia = () => {}, radar = {}, ligaSeleccionada = "todas",
    alCambiarLiga = () => {}, alGenerarRadar = () => {},
    mercado = "destaca", alCambiarMercado = () => {},
    linea = null, alCambiarLinea = () => {},
    soloProbables = true, alCambiarFiltro = () => {},
    muestra = 10, alCambiarMuestra = () => {},
    alGuardarPick = null, esPick = () => false,
    rachas = {}, alGenerarRachas = () => {}, rachaTipo = "todas", rachaSoloSiguen = false, alCambiarRachas = () => {},
    combinada = [], alCombinar = null, alVaciarCombinada = () => {}, alGuardarCombinada = () => {},
    sinContraCasa = false, alCambiarContraCasa = () => {},
  } = {}) {
    const total = ligas.reduce((suma, liga) => suma + liga.partidos.length, 0);
    const pendientes = ligas.reduce((suma, liga) => suma + liga.partidos.filter((p) => p.estado === "pre").length, 0);
    const enVivoAhora = ligas.reduce((suma, liga) => suma + liga.partidos.filter((p) => p.estado === "in").length, 0);
    const proximo = ligas.flatMap((liga) => liga.partidos)
      .filter((p) => p.estado === "pre" && p.fecha > new Date())
      .sort((a, b) => a.fecha - b.fecha)[0] || null;
    const selectorLiga = UI.el("select", { class: "agenda-filtro", "aria-label": "Filtrar agenda por competición" }, [
      UI.el("option", { value: "todas" }, ["Todas las competiciones"]),
      ...ligas.map((liga) => UI.el("option", { value: liga.id }, [`${liga.nombre} (${liga.partidos.length})`])),
    ]);
    selectorLiga.value = ligaSeleccionada;
    const botonRadar = UI.el("button", { type: "button", class: "agenda-radar-boton" }, [
      radar.cargando ? "Analizando…" : "Buscar oportunidades",
    ]);
    botonRadar.disabled = Boolean(radar.cargando);
    botonRadar.addEventListener("click", () => alGenerarRadar(selectorLiga.value));
    const botonRachas = UI.el("button", { type: "button", class: "boton-secundario" }, [rachas.cargando ? "Buscando rachas…" : "Rachas"]);
    botonRachas.disabled = Boolean(rachas.cargando);
    botonRachas.addEventListener("click", () => alGenerarRachas(selectorLiga.value));
    const selectorMuestra = UI.el("select", { class: "agenda-filtro agenda-muestra", "aria-label": "Partidos usados al proyectar" }, [
      ...[5, 10, 15, 20].map((n) => UI.el("option", { value: n }, [`Muestra: últimos ${n}`])),
    ]);
    selectorMuestra.value = String(muestra);
    selectorMuestra.addEventListener("change", () => alCambiarMuestra(selectorMuestra.value));
    const selectorDia = UI.el("div", { class: "agenda-dias", role: "group", "aria-label": "Día de la agenda" },
      [[0, "Hoy"], [1, "Mañana"]].map(([valor, texto]) => {
        const boton = UI.el("button", {
          type: "button",
          class: valor === dia ? "activo" : "",
          "aria-pressed": valor === dia ? "true" : "false",
        }, [texto]);
        boton.addEventListener("click", () => { if (valor !== dia) alCambiarDia(valor); });
        return boton;
      }));
    const cabecera = UI.el("section", { class: "agenda-encabezado" }, [
      UI.el("div", { class: "agenda-titulo-fila" }, [
        UI.el("div", {}, [
          UI.el("h1", {}, [dia === 1 ? "Partidos de mañana" : "Partidos de hoy"]),
          UI.el("p", {}, [`${total} encuentros · ${ligas.length} competiciones · datos de ESPN`]),
        ]),
        UI.el("div", { class: "agenda-controles" }, [selectorDia, selectorLiga, selectorMuestra, botonRachas, botonRadar]),
      ]),
      UI.el("div", { class: "agenda-resumen" }, [
        UI.el("div", {}, [UI.el("strong", {}, [String(total)]), UI.el("span", {}, ["partidos publicados"])]),
        UI.el("div", {}, [UI.el("strong", {}, [String(ligas.length)]), UI.el("span", {}, ["competiciones"])]),
        UI.el("div", {}, [UI.el("strong", {}, [String(enVivoAhora)]), UI.el("span", {}, ["en vivo ahora"])]),
        UI.el("div", {}, [UI.el("strong", {}, [proximo ? Formato.hora(proximo.fecha) : "–"]), UI.el("span", {}, [proximo ? "próximo inicio" : `${pendientes} por comenzar`])]),
      ]),
    ]);

    /* ---------- Radar de oportunidades ----------
       Una pestaña por familia de mercado y, dentro, una por línea. Antes solo
       se veía el titular de cada partido y, al ordenar por ventaja, el 86 % de
       las veces salía un 1X2: los resultados pueden apartarse ±50 puntos de la
       media de su liga y los totales solo ±25, así que aplastaban al resto.
       Con pestañas cada mercado se ordena contra sus iguales. */
    const calculados = Object.values(radar.resultados || {}).filter((r) => r?.mejor);
    const sinMuestra = Object.values(radar.resultados || {}).filter((r) => r && !r.mejor).length;

    const PESTANAS = [
      { clave: "destaca", nombre: "Lo que destaca", criterio: "ventaja" },
      { clave: "probable", nombre: "Lo más probable", criterio: "probabilidad" },
      { clave: "resultado", nombre: "Resultado", criterio: "ventaja" },
      { clave: "goles", nombre: "Goles", criterio: "ventaja" },
      { clave: "ambos", nombre: "Ambos marcan", criterio: "ventaja" },
      { clave: "corners", nombre: "Córners", criterio: "ventaja" },
      { clave: "cornersEquipo", nombre: "Córners por equipo", criterio: "ventaja" },
      { clave: "tiros", nombre: "Tiros a puerta", criterio: "ventaja" },
      { clave: "tirosEquipo", nombre: "Tiros por equipo", criterio: "ventaja" },
      { clave: "tarjetas", nombre: "Tarjetas", criterio: "ventaja" },
      { clave: "tarjetasEquipo", nombre: "Tarjetas por equipo", criterio: "ventaja" },
      { clave: "primeraParte", nombre: "1ª parte", criterio: "ventaja" },
      { clave: "descanso", nombre: "Descanso", criterio: "ventaja" },
    ];
    const pestanaActiva = PESTANAS.find((p) => p.clave === mercado) || PESTANAS[0];

    // Las líneas disponibles salen del primer partido que tenga esa familia:
    // son las mismas para todos, porque las fija Logica.LINEAS.
    const familiaEjemplo = calculados
      .map((r) => (r.familias || []).find((f) => f.clave === pestanaActiva.clave))
      .find(Boolean);
    const lineasDisponibles = familiaEjemplo?.lineas || null;
    const lineaActiva = lineasDisponibles
      ? (lineasDisponibles.find((l) => l.valor === linea) || lineasDisponibles[Math.min(1, lineasDisponibles.length - 1)])
      : null;

    /** La opción que representa a un partido en la pestaña y línea abiertas.
        Con el filtro puesto se enseña el lado que está por encima del 50 %:
        «más de» y «menos de» son complementarios, así que siempre hay uno. */
    const opcionDe = (r) => {
      let candidatas;
      if (pestanaActiva.clave === "destaca" || pestanaActiva.clave === "probable") {
        candidatas = (r.familias || []).flatMap((f) =>
          f.opciones.map((o) => ({ ...o, familia: f.clave, familiaNombre: f.nombre })));
      } else {
        const familia = (r.familias || []).find((f) => f.clave === pestanaActiva.clave);
        if (!familia) return null;
        const grupo = familia.lineas
          ? familia.lineas.find((l) => l.valor === lineaActiva?.valor) || familia.lineas[0]
          : { opciones: familia.opciones };
        candidatas = grupo.opciones.map((o) => ({ ...o, familia: familia.clave, familiaNombre: familia.nombre }));
      }
      const probables = soloProbables ? candidatas.filter((o) => o.probabilidad >= 50) : candidatas;
      // «La casa no lo ve»: el modelo solo veía 8+ puntos más que la casa.
      const filtradas = sinContraCasa
        ? probables.filter((o) => Mercado.lecturaDeOpcion(o.clave, r)?.coincide !== false)
        : probables;
      if (!filtradas.length) return null;
      // Con el filtro puesto manda la probabilidad; sin él, la ventaja.
      const orden = soloProbables || pestanaActiva.criterio === "probabilidad"
        ? (x, y) => y.probabilidad - x.probabilidad
        : (x, y) => y.ventaja - x.ventaja;
      return [...filtradas].sort(orden)[0];
    };

    const seleccion = calculados
      .map((r) => ({ r, opcion: opcionDe(r) }))
      .filter((x) => x.opcion)
      .sort((x, y) => pestanaActiva.criterio === "probabilidad"
        ? y.opcion.probabilidad - x.opcion.probabilidad
        : y.opcion.ventaja - x.opcion.ventaja);
    const descartados = calculados.length - seleccion.length;

    const signo = (valor) => `${valor >= 0 ? "+" : "−"}${Formato.numero(Math.abs(valor), 0)}`;
    const pct = (valor) => `${Formato.numero(valor, 0)}%`;

    const filaPestanas = (clase, items, activa, alPulsar, etiqueta) =>
      UI.el("div", { class: clase, role: "tablist", "aria-label": etiqueta }, items.map((item) => {
        const esActiva = item.clave === activa;
        const boton = UI.el("button", {
          type: "button", role: "tab",
          class: esActiva ? "activa" : "",
          "aria-selected": esActiva ? "true" : "false",
        }, [item.nombre]);
        boton.addEventListener("click", () => { if (!esActiva) alPulsar(item); });
        return boton;
      }));

    const pestanas = filaPestanas("radar-pestanas", PESTANAS, pestanaActiva.clave,
      (item) => alCambiarMercado(item.clave), "Mercado");

    const pestanasLinea = lineasDisponibles
      ? filaPestanas("radar-pestanas radar-lineas",
        lineasDisponibles.map((l) => ({ clave: l.valor, nombre: l.etiqueta })),
        lineaActiva?.valor,
        (item) => alCambiarLinea(item.clave), "Línea")
      : null;

    const interruptor = UI.el("label", { class: "radar-filtro" }, []);
    const casilla = UI.el("input", { type: "checkbox" });
    casilla.checked = soloProbables;
    casilla.addEventListener("change", () => alCambiarFiltro(casilla.checked));
    interruptor.append(casilla, UI.el("span", {}, ["Solo lo que tiene más del 50 % de pasar"]));
    const interruptorCasa = UI.el("label", { class: "radar-filtro" }, []);
    const casillaCasa = UI.el("input", { type: "checkbox" });
    casillaCasa.checked = sinContraCasa;
    casillaCasa.addEventListener("change", () => alCambiarContraCasa(casillaCasa.checked));
    interruptorCasa.append(casillaCasa, UI.el("span", {}, ["Ocultar lo que la casa no ve (el modelo solo ve 8+ puntos más que la cuota)"]));

    /* Todas las familias de un partido, dentro del desplegable. */
    const tablaFamilias = (r) => UI.el("div", { class: "radar-familias" }, (r.familias || []).map((familia) =>
      UI.el("div", { class: "radar-familia" }, [
        UI.el("div", { class: "radar-familia-cab" }, [
          UI.el("strong", {}, [familia.nombre]),
          UI.el("span", {}, [familia.nota || ""]),
        ]),
        UI.el("ul", {}, (familia.lineas || [{ opciones: familia.opciones }]).map((grupo) => {
          // En el desplegable basta con el lado probable de cada línea
          const o = [...grupo.opciones].sort((a, b) => b.probabilidad - a.probabilidad)[0];
          return UI.el("li", { class: o.ventaja >= 5 ? "destaca" : "" }, [
            UI.el("span", { class: "radar-mercado" }, [o.nombre]),
            UI.el("b", {}, [pct(o.probabilidad)]),
            UI.el("em", {
              class: o.ventaja >= 5 ? "sube" : o.ventaja <= -5 ? "baja" : "",
              title: `La media de esta competición es ${pct(o.base)}`,
            }, [signo(o.ventaja)]),
          ]);
        })),
      ])));

    const fichaOportunidad = ({ r, opcion }) => {
      const historico = opcion.historico;
      const distribucion = r.distribucionGoles;
      const casa = Mercado.lecturaDeOpcion(opcion.clave, r);
      const etiquetas = [
        historico && historico.n
          ? `${historico.veces}/${historico.n} en su muestra reciente`
          : "sin historial comparable",
        `media de la liga ${pct(opcion.base)}`,
        `confianza ${r.confianza}`,
      ];
      const etiquetaCasa = casa ? UI.el("span", {
        class: `radar-etiqueta casa ${casa.coincide ? "coincide" : "no-ve"}`,
        title: `La casa implica ${pct(casa.casa)} (sin margen); el modelo solo, antes de mezclarse con ella, daba ${pct(casa.modelo)}.`,
      }, [`${casa.cuota ? Formato.numero(casa.cuota, 2) + " · " : ""}casa ${pct(casa.casa)} · ${casa.coincide ? "la casa coincide" : "la casa no lo ve"}`]) : null;
      const guardado = esPick(r.eventId, opcion.clave);
      const botonPick = alGuardarPick ? UI.el("button", {
        type: "button", class: `radar-guardar ${guardado ? "guardado" : ""}`.trim(),
        "aria-pressed": String(guardado), title: guardado ? "Ya está en tus picks" : "Guardar para seguir si acierta",
      }, [guardado ? "★ Guardado" : "☆ Guardar pick"]) : null;
      const enCombinada = combinada.some((s) => s.eventId === r.eventId && s.opcion.clave === opcion.clave);
      const botonCombinar = alCombinar && r.fecha && new Date(r.fecha) > new Date() ? UI.el("button", {
        type: "button", class: `radar-guardar ${enCombinada ? "guardado" : ""}`.trim(), "aria-pressed": String(enCombinada),
        title: "Añadir a la combinada (una por partido)",
      }, [enCombinada ? "− Combinada" : "+ Combinada"]) : null;
      botonCombinar?.addEventListener("click", (evento) => {
        evento.preventDefault();
        evento.stopPropagation();
        alCombinar(opcion, r);
      });
      botonPick?.addEventListener("click", (evento) => {
        evento.preventDefault();
        evento.stopPropagation();
        if (alGuardarPick(opcion, r)) {
          botonPick.textContent = "★ Guardado";
          botonPick.classList.add("guardado");
          botonPick.setAttribute("aria-pressed", "true");
        }
      });
      return UI.el("details", { class: "radar-oportunidad" }, [
        UI.el("summary", {}, [
          UI.el("div", { class: "radar-cabecera" }, [
            UI.el("span", { class: "radar-partido" }, [r.partido]),
            UI.el("strong", { class: "radar-titular" }, [opcion.nombre]),
            UI.el("div", { class: "radar-etiquetas" }, [
              ...etiquetas.map((texto) => UI.el("span", { class: "radar-etiqueta" }, [texto])),
              ...(etiquetaCasa ? [etiquetaCasa] : []),
            ]),
          ]),
          UI.el("div", { class: "radar-cifras" }, [
            UI.el("strong", { class: "radar-prob" }, [pct(opcion.probabilidad)]),
            UI.el("span", {
              class: opcion.ventaja >= 5 ? "radar-ventaja sube" : opcion.ventaja <= -5 ? "radar-ventaja baja" : "radar-ventaja",
            }, [`${signo(opcion.ventaja)} sobre la media`]),
            UI.el("span", { class: "radar-competicion" }, [r.competicion]),
            ...(botonPick || botonCombinar ? [UI.el("div", { class: "radar-acciones" }, [botonPick, botonCombinar].filter(Boolean))] : []),
          ]),
        ]),
        UI.el("div", { class: "radar-detalle-contenido" }, [
          UI.el("div", { class: "ventanas-grid" }, [
            ["Goles esperados", `${Formato.numero(r.golesA)} – ${Formato.numero(r.golesB)}`],
            ["Rango de goles", distribucion?.rango || "–"],
            ["Córners", Number.isFinite(r.totalCorners) ? Formato.numero(r.totalCorners) : "–"],
            ["Tiros a puerta", Number.isFinite(r.totalTirosPuerta) ? Formato.numero(r.totalTirosPuerta) : "–"],
            ["Tarjetas", Number.isFinite(r.totalTarjetas) ? Formato.numero(r.totalTarjetas) : "–"],
          ].map(([k, v]) => UI.el("div", {}, [UI.el("strong", {}, [String(v)]), UI.el("span", {}, [k])]))),
          UI.el("p", { class: "nota" }, [`Ratings de ataque y defensa${r.mercado ? ` mezclados con las cuotas de ${r.mercado.cuotas?.fuente || "la casa"}` : ""} · ${r.motivoConfianza}.`]),
          tablaFamilias(r),
          ...(distribucion?.marcadores ? [UI.el("div", { class: "distribucion-marcadores" },
            distribucion.marcadores.map((m) => UI.el("span", {}, [`${m.marcador} · ${Formato.numero(m.probabilidad, 1)}%`])))] : []),
        ]),
      ]);
    };

    // El tramo alto de la curva es el que importa aquí: es donde caen las
    // oportunidades que se muestran arriba.
    const tramoAlto = (radar.calibracion?.curvas?.resultado || []).filter((p) => p.n >= 100).at(-1);
    const notaCalibrada = tramoAlto
      ? `Comprobado sobre ${radar.calibracion.partidos.toLocaleString("es-ES")} partidos desde ${radar.calibracion.desde}: cuando anuncia un ${Math.round(tramoAlto.anuncia)} % acierta un ${Math.round(tramoAlto.acierta)} %.`
      : "Es una señal estadística, no una garantía.";
    const explicacion = pestanaActiva.criterio === "probabilidad"
      ? "El mercado con más probabilidad de cada partido, sin importar si se aparta de la media. Son los pronósticos más seguros, no los más informativos."
      : "Ordenado por cuánto se aparta cada mercado de la media de su competición: un 60 % en una liga que ya promedia el 60 % no es un hallazgo.";

    const muestraActual = radar.muestra || muestra;
    const ligaDelRadar = ligas.find((liga) => liga.id === radar.liga);

    // Qué significan las dos cifras de cada fila. Va plegado porque estorba en
    // cuanto se entiende, pero tiene que estar a mano la primera vez.
    const ayuda = UI.el("details", { class: "radar-ayuda" }, [
      UI.el("summary", {}, ["Cómo leer estas señales"]),
      UI.el("ul", {}, [
        ["El porcentaje", "lo que el modelo estima para este partido, a partir de los ratings de ataque y defensa de los dos equipos."],
        ["«sobre la media»", "cuánto se aparta de lo que saldría en un partido entre dos equipos medios de esa misma competición. Es la parte informativa: sin ella, un 60 % puede ser simplemente lo normal en esa liga."],
        ["«7/10»", "cuántas veces habría salido en los últimos partidos de los equipos implicados. No entra en el cálculo; sirve para contrastar la cifra con la tabla."],
        ["Más de / menos de", "con el filtro del 50 % puesto se enseña el lado probable de cada línea. Los dos son complementarios: si «más de 2,5» es el 40 %, «menos de 2,5» es el 60 %."],
      ].map(([que, texto]) => UI.el("li", {}, [UI.el("strong", {}, [que]), UI.el("span", {}, [texto])]))),
    ]);

    const resumenCombinada = Logica.combinada(combinada.map((s) => ({
      probabilidad: s.opcion.probabilidad, cuota: Mercado.lecturaDeOpcion(s.opcion.clave, s.r)?.cuota ?? null,
    })));
    const panelCombinada = resumenCombinada ? (() => {
      const vaciar = UI.el("button", { type: "button", class: "boton-secundario" }, ["Vaciar"]);
      vaciar.addEventListener("click", alVaciarCombinada);
      const guardar = UI.el("button", { type: "button", class: "boton-secundario" }, ["Guardar como picks"]);
      guardar.addEventListener("click", () => { alGuardarCombinada(); guardar.textContent = "Guardadas ✓"; });
      const c = resumenCombinada;
      return UI.el("div", { class: "combinada" }, [
        UI.el("div", { class: "combinada-cabecera" }, [
          UI.el("strong", {}, [`Combinada de ${c.n}`]),
          UI.el("div", { class: "agenda-controles" }, [guardar, vaciar]),
        ]),
        UI.el("ul", {}, combinada.map((s) => UI.el("li", {}, [
          UI.el("span", {}, [`${s.r.partido} · `, UI.el("b", {}, [s.opcion.nombre])]), UI.el("strong", {}, [pct(s.opcion.probabilidad)]),
        ]))),
        UI.el("div", { class: "ventanas-grid" }, [
          ["Probabilidad conjunta", pct(c.probabilidad)],
          ["Cuota justa", Formato.numero(c.cuotaJusta, 2)],
          ["Lectura prudente", `${pct(c.prudente)} · cuota ${Formato.numero(c.cuotaPrudente, 2)}`],
          ["Cuota de la casa", c.cuotaCasa ? Formato.numero(c.cuotaCasa, 2) : "no todas tienen"],
        ].map(([k, v]) => UI.el("div", {}, [UI.el("strong", {}, [v]), UI.el("span", {}, [k])]))),
        UI.el("p", { class: "nota" }, ["Producto de las probabilidades (partidos distintos). La lectura prudente resta 4 puntos a cada selección: en los picks reales las señales de 60–80 % prometían unos puntos de más. Si la cuota de la casa queda por debajo de la prudente, no compensa."]),
      ]);
    })() : null;

    const panelRadar = calculados.length ? UI.tarjeta("Oportunidades", [
      ...(panelCombinada ? [panelCombinada] : []),
      ...(ligaDelRadar ? [UI.el("h3", { class: "radar-liga" }, [ligaDelRadar.nombre])] : []),
      UI.el("p", { class: "radar-resumen" }, [
        `${calculados.length} ${calculados.length === 1 ? "partido analizado" : "partidos analizados"}`
        + ` · ${sinMuestra} sin datos suficientes · últimos ${muestraActual} de cada equipo`,
      ]),
      pestanas,
      ...(pestanasLinea ? [pestanasLinea] : []),
      interruptor,
      interruptorCasa,
      ayuda,
      ...(radar.calibracion?.familias ? [UI.el("details", { class: "radar-ayuda" }, [
        UI.el("summary", {}, ["¿Cuánto acierta cada mercado?"]),
        Graficos.autonomo((estado) => Graficos.calibracion(radar.calibracion.familias, estado)),
      ])] : []),
      UI.el("p", { class: "nota" }, [`${explicacion} ${notaCalibrada}`]),
      seleccion.length
        ? UI.el("div", { class: "radar-lista" }, seleccion.slice(0, 12).map(fichaOportunidad))
        : UI.el("p", { class: "nota" }, ["Ningún partido llega al 50 % en este mercado."]),
      ...(descartados ? [UI.el("p", { class: "nota" }, [
        `${descartados} ${descartados === 1 ? "partido queda" : "partidos quedan"} fuera: ninguna opción de este mercado llega al 50 %.`,
      ])] : []),
    ], { clase: "radar-panel" }) : null;

    const panelRachas = rachas.items ? (() => {
      const tipos = [{ clave: "todas", nombre: "Todas" }, ...Logica.TIPOS_RACHA.filter((t) => rachas.items.some((i) => i.tipo === t.clave))];
      const visibles = rachas.items.filter((i) => (rachaTipo === "todas" || i.tipo === rachaTipo)
        && (!rachaSoloSiguen || (Number.isFinite(i.siguio) && Number.isFinite(i.normal) && i.siguio - i.normal >= 5)));
      const casilla = UI.el("input", { type: "checkbox" });
      casilla.checked = rachaSoloSiguen;
      casilla.addEventListener("change", () => alCambiarRachas({ rachaSoloSiguen: casilla.checked }));
      const item = (i) => {
        const diferencia = Number.isFinite(i.siguio) && Number.isFinite(i.normal) ? i.siguio - i.normal : null;
        const boton = UI.el("button", { type: "button", class: "racha-item" }, [
          UI.el("div", { class: "racha-cabecera" }, [
            UI.avatar(i.equipo.logo, i.equipo.displayName, { escudo: true }),
            UI.el("div", {}, [
              UI.el("strong", {}, [i.equipo.displayName]),
              UI.el("small", { class: "tenue bloque" }, [`${i.enCasa ? "en casa contra" : "fuera contra"} ${i.rival.displayName} · ${Formato.hora(i.partido.fecha)} · ${i.liga.nombre}`]),
            ]),
          ]),
          UI.el("div", { class: "racha-cifras" }, [
            UI.el("strong", {}, [`${i.nombre}: ${i.texto}`]),
            UI.el("small", { class: diferencia >= 5 ? "sube" : diferencia <= -5 ? "baja" : "tenue" }, [
              Number.isFinite(i.siguio)
                ? `tras rachas así siguió el ${Graficos.pct(i.siguio)} (normal ${Graficos.pct(i.normal)}, ${i.casos.toLocaleString("es-ES")} casos)`
                : Number.isFinite(i.normal) ? `lo normal es ${Graficos.pct(i.normal)}` : "",
            ]),
          ]),
        ]);
        boton.addEventListener("click", () => alAnalizar(i.partido, i.liga));
        return boton;
      };
      return UI.tarjeta("Rachas de los que juegan", [
        UI.el("div", { class: "radar-pestanas", role: "tablist", "aria-label": "Tipo de racha" }, tipos.map((t) => {
          const activa = t.clave === rachaTipo;
          const b = UI.el("button", { type: "button", role: "tab", class: activa ? "activa" : "", "aria-selected": String(activa) }, [t.nombre]);
          b.addEventListener("click", () => alCambiarRachas({ rachaTipo: t.clave }));
          return b;
        })),
        UI.el("label", { class: "radar-filtro" }, [casilla, UI.el("span", {}, ["Sólo las que suelen seguir (5+ puntos sobre lo normal)"])]),
        visibles.length ? UI.el("div", { class: "rachas-lista" }, visibles.slice(0, 40).map(item))
          : UI.el("p", { class: "nota" }, [rachas.cargando ? "Buscando…" : "Ninguna racha con este filtro."]),
        UI.el("p", { class: "nota" }, [`${rachas.items.length} rachas de equipos que aún no han jugado: 4+ partidos seguidos o 5 de los últimos 6, sin amistosos. «Tras rachas así» es lo que pasó en toda la base el partido siguiente a una racha del mismo largo (8 o más se agrupan). Tocar una abre el análisis del partido.`]),
      ], { clase: "radar-panel" });
    })() : null;

    const primeraAbierta = Math.max(0, ligas.findIndex((liga) => liga.partidos.some((p) => p.estado === "in")));
    const bloques = ligas.map((liga, indiceLiga) => {
      const partidos = liga.partidos.map((partido) => {
        const terminado = partido.estado === "post";
        const enVivo = partido.estado === "in";
        const estado = enVivo ? "En vivo" : terminado ? (partido.detalleEstado || "Final") : Formato.hora(partido.fecha);
        const equipo = (datos, mostrarScore) => UI.el("div", { class: "agenda-equipo" }, [
          UI.avatar(datos.logo, datos.displayName, { escudo: true }),
          UI.el("span", { class: "agenda-equipo-nombre" }, [datos.displayName]),
          ...(mostrarScore ? [UI.el("strong", { class: "agenda-equipo-score" }, [datos.score ?? "–"])] : []),
        ]);
        const boton = UI.el("button", { type: "button", class: "agenda-analizar" }, ["Ver informe"]);
        boton.addEventListener("click", () => alAnalizar(partido, liga));
        const datoRadar = radar.resultados?.[String(partido.eventId)];
        const radarPartido = datoRadar ? [
          UI.el("strong", {}, [
            datoRadar.hayVentaja ? datoRadar.mejor.nombre
              : datoRadar.mejor ? "Nada por encima de la media"
                : "Sin señal clara",
          ]),
          UI.el("span", {}, [
            datoRadar.hayVentaja
              ? `${Formato.numero(datoRadar.mejor.probabilidad, 0)}% · +${Formato.numero(datoRadar.mejor.ventaja, 0)} sobre la liga`
              : datoRadar.mejor
                ? `el mejor mercado se queda en la media · ${datoRadar.confianza}`
                : "muestra insuficiente",
          ]),
        ] : radar.cargando ? [UI.el("strong", {}, ["Calculando…"]), UI.el("span", {}, ["datos JSON locales"])] : [
          UI.el("strong", {}, ["Forma + H2H"]), UI.el("span", {}, ["informe bajo demanda"]),
        ];
        return UI.el("div", { class: "agenda-partido" }, [
          UI.el("div", { class: `agenda-estado ${enVivo ? "en-vivo" : terminado ? "final" : ""}`.trim() }, [
            UI.el("strong", {}, [estado]),
            UI.el("small", {}, [enVivo ? (partido.detalleEstado || "actualizando") : terminado ? "FT" : "programado"]),
          ]),
          UI.el("div", { class: "agenda-equipos" }, [equipo(partido.local, enVivo || terminado), equipo(partido.visitante, enVivo || terminado)]),
          UI.el("div", { class: "agenda-disponible" }, radarPartido),
          boton,
        ]);
      });
      const resumen = UI.el("summary", { class: "agenda-liga-resumen" }, [
        UI.el("span", { class: "agenda-liga-titulo" }, [liga.nombre]),
        UI.el("span", { class: "agenda-liga-cantidad" }, [`${liga.partidos.length} ${liga.partidos.length === 1 ? "partido" : "partidos"}`]),
        UI.el("span", { class: "agenda-liga-flecha", "aria-hidden": "true" }, ["⌄"]),
      ]);
      const atributos = { class: "tarjeta agenda-liga" };
      if (indiceLiga === primeraAbierta) atributos.open = "";
      const bloque = UI.el("details", atributos, [
        resumen,
        UI.el("div", { class: "agenda-liga-contenido" }, [UI.el("div", { class: "agenda-lista" }, partidos)]),
      ]);
      bloque.dataset.liga = liga.id;
      bloque.hidden = ligaSeleccionada !== "todas" && ligaSeleccionada !== liga.id;
      if (ligaSeleccionada !== "todas" && ligaSeleccionada === liga.id) bloque.open = true;
      return bloque;
    });
    selectorLiga.addEventListener("change", () => {
      alCambiarLiga(selectorLiga.value);
      for (const bloque of bloques) {
        const coincide = selectorLiga.value === "todas" || bloque.dataset.liga === selectorLiga.value;
        bloque.hidden = !coincide;
        if (selectorLiga.value !== "todas" && coincide) bloque.open = true;
      }
    });
    this.pintar(cabecera, panelRadar || [], panelRachas || [], bloques.length ? bloques : UI.tarjeta("Sin encuentros publicados", [
      UI.el("p", { class: "nota" }, [dia === 1
        ? "ESPN todavía no ha publicado partidos para mañana. Puedes volver a Hoy desde el selector superior."
        : "ESPN no tiene encuentros publicados para hoy."]),
    ], { clase: "agenda-vacia" }));
  },

  /* ============================================================
     Picks guardados y su auditoría
     ============================================================ */
  picks(lista, { resolviendo = false, mensaje = "", filtro = "todos", alCambiarFiltro = () => {},
    alQuitar = () => {}, alResolver = () => {}, alImportar = () => {} } = {}) {
    const pct = (v) => Graficos.pct(v);
    const auditoria = Picks.auditoria(lista);
    const t = auditoria.total;
    const signo = (v) => `${v >= 0 ? "+" : "−"}${Formato.numero(Math.abs(v), 2)}`;
    const botonResolver = UI.el("button", { type: "button", class: "agenda-radar-boton" }, [resolviendo ? "Resolviendo…" : "Resolver pendientes"]);
    botonResolver.disabled = resolviendo;
    botonResolver.addEventListener("click", alResolver);
    const exportar = UI.el("button", { type: "button", class: "boton-secundario" }, ["Exportar JSON"]);
    exportar.addEventListener("click", () => {
      const enlace = UI.el("a", {
        href: URL.createObjectURL(new Blob([Picks.exportar()], { type: "application/json" })),
        download: `picks-${new Date().toISOString().slice(0, 10)}.json`,
      });
      enlace.click();
      setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
    });
    const archivo = UI.el("input", { type: "file", accept: "application/json,.json", hidden: "" });
    archivo.addEventListener("change", async () => { if (archivo.files[0]) alImportar(await archivo.files[0].text()); });
    const importar = UI.el("button", { type: "button", class: "boton-secundario" }, ["Importar…"]);
    importar.addEventListener("click", () => archivo.click());

    const cabecera = UI.el("section", { class: "agenda-encabezado" }, [
      UI.el("div", { class: "agenda-titulo-fila" }, [
        UI.el("div", {}, [UI.el("h1", {}, ["Tus picks"]),
          UI.el("p", {}, ["Se guardan en este navegador desde Hoy → Buscar oportunidades → ☆ Guardar pick, y se resuelven solos al terminar el partido."])]),
        UI.el("div", { class: "agenda-controles" }, [botonResolver, exportar, importar, archivo]),
      ]),
      UI.el("div", { class: "agenda-resumen" }, [
        UI.el("div", {}, [UI.el("strong", {}, [String(lista.length)]), UI.el("span", {}, ["guardados"])]),
        UI.el("div", {}, [UI.el("strong", {}, [t.n ? `${t.aciertos}/${t.n}` : "–"]), UI.el("span", {}, ["acertados"])]),
        UI.el("div", {}, [UI.el("strong", {}, [t.n ? `${pct(t.prometido)} → ${pct(t.real)}` : "–"]), UI.el("span", {}, ["prometido → real"])]),
        UI.el("div", {}, [UI.el("strong", { class: t.unidades > 0 ? "sube" : t.unidades < 0 ? "baja" : "" }, [t.conCuota ? `${signo(t.unidades)} u` : "–"]),
          UI.el("span", {}, [t.conCuota ? `a la cuota de la casa · ${t.conCuota} picks` : "sin picks con cuota"])]),
      ]),
      ...(mensaje ? [UI.el("p", { class: "nota" }, [mensaje])] : []),
    ]);
    if (!lista.length) {
      return this.pintar(cabecera, UI.tarjeta("Todavía no hay picks", [
        UI.el("p", { class: "nota" }, ["Abre Partidos, pulsa «Buscar oportunidades» y guarda las señales que te interesen con ☆. Cuando terminen sus partidos verás aquí si acertaron y cuánto se separa lo que prometía el modelo de lo que pasó."]),
      ]));
    }
    const tablaGrupos = (titulo, filas) => UI.tarjeta(titulo, UI.tabla(
      ["", { texto: "Picks", num: true }, { texto: "Prometido", num: true }, { texto: "Real", num: true }, { texto: "Brecha", num: true }, { texto: "Con cuota", num: true }, { texto: "Unidades", num: true }],
      filas.map((f) => {
        const brecha = f.real - f.prometido;
        return UI.el("tr", {}, [
          UI.el("td", {}, [f.clave]),
          UI.el("td", { class: "num" }, [String(f.n)]),
          UI.el("td", { class: "num" }, [pct(f.prometido)]),
          UI.el("td", { class: "num destacado" }, [pct(f.real)]),
          UI.el("td", { class: `num ${brecha <= -5 ? "baja" : brecha >= 5 ? "sube" : ""}`.trim() }, [`${brecha >= 0 ? "+" : "−"}${Formato.numero(Math.abs(brecha), 0)}`]),
          UI.el("td", { class: "num" }, [String(f.conCuota)]),
          UI.el("td", { class: `num ${f.unidades > 0 ? "sube" : f.unidades < 0 ? "baja" : ""}`.trim() }, [f.conCuota ? signo(f.unidades) : "–"]),
        ]);
      }),
    ));
    const filtros = UI.segmentado({
      etiqueta: "Estado de los picks",
      opciones: [["todos", "Todos"], ["pendiente", "Pendientes"], ["acertado", "Acertados"], ["fallado", "Fallados"]],
      valor: filtro, alCambiar: alCambiarFiltro,
    });
    const visibles = [...lista].filter((p) => filtro === "todos" || p.estado === filtro)
      .sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
    const estado = { pendiente: ["Pendiente", ""], acertado: ["Acertado", "sube"], fallado: ["Fallado", "baja"], sin_dato: ["Sin dato", ""], sin_resultado: ["Sin resultado", ""] };
    const tabla = UI.tablaPaginada(
      ["Fecha", "Partido", "Pick", { texto: "Modelo", num: true }, { texto: "Casa", num: true }, { texto: "Cuota", num: true }, "Estado", ""],
      visibles,
      (p) => {
        const quitar = UI.el("button", { type: "button", class: "boton-icono", title: "Quitar este pick", "aria-label": `Quitar ${p.nombre}` }, ["✕"]);
        quitar.addEventListener("click", () => alQuitar(p.id));
        const [texto, clase] = estado[p.estado] || [p.estado, ""];
        return UI.el("tr", {}, [
          UI.el("td", { class: "tenue" }, [Formato.fechaCorta(new Date(p.fecha))]),
          UI.el("td", {}, [p.partido, UI.el("small", { class: "tenue bloque" }, [p.competicion || ""])]),
          UI.el("td", {}, [p.nombre, ...(p.nota ? [UI.el("small", { class: "tenue bloque" }, [p.nota])] : [])]),
          UI.el("td", { class: "num destacado" }, [pct(p.probabilidad)]),
          UI.el("td", { class: "num" }, [Number.isFinite(p.casa) ? pct(p.casa) : "–"]),
          UI.el("td", { class: "num" }, [Number.isFinite(p.cuota) ? Formato.numero(p.cuota, 2) : "–"]),
          UI.el("td", { class: clase }, [texto, ...(p.marcador ? [UI.el("small", { class: "tenue bloque" }, [p.marcador])] : [])]),
          UI.el("td", {}, [quitar]),
        ]);
      },
      { porPagina: 15, etiqueta: "picks" },
    );
    this.pintar(
      cabecera,
      ...(t.n ? [
        tablaGrupos("Por mercado", auditoria.porMercado),
        tablaGrupos("Por lo que prometía", auditoria.porDecena),
        UI.el("details", { class: "tarjeta analisis-desplegable" }, [
          UI.el("summary", {}, [UI.el("strong", {}, ["Por competición"]), UI.el("span", {}, [`${auditoria.porLiga.length} competiciones`])]),
          UI.el("div", { class: "analisis-avanzado-contenido" }, [tablaGrupos("Por competición", auditoria.porLiga)]),
        ]),
      ] : []),
      UI.tarjeta("Picks guardados", [filtros, tabla,
        UI.el("p", { class: "nota" }, [`${auditoria.pendientes} pendientes · ${auditoria.sinResultado} sin resultado o sin el dato del mercado. «Unidades»: apostando 1 a cada pick que tenía cuota de la casa. La brecha es real menos prometido: negativa, el modelo prometía de más.`])]),
    );
  },

  /* ============================================================
     Vista 5 — comparativa cara a cara
     lado = { equipo, id, filas, filasTodas, perfil }
     ============================================================ */
  comparacion(ladoA, ladoB, cruces = [], filtroSede = "todos", {
    pestana = "resumen", alCambiarPestana = () => {}, proyeccion = () => [], graficas = () => [],
    exportar = null,
  } = {}) {
    const metricas = Logica.metricasComparadas(ladoA.perfil, ladoB.perfil);
    const ganadas = (cual) => metricas.filter((m) => m.gana === cual).length;
    // Cuatro pestañas en vez de una pagina interminable y un modal encima:
    // lo que se compara, lo que se espera, lo que ya paso entre ellos y los
    // partidos de cada uno.
    const pestanas = UI.pestanas([
      ["resumen", "Resumen"],
      ["proyeccion", "Proyección"],
      ["graficas", "Gráficas"],
      ["historial", `Entre ellos · ${cruces.length}`],
      ["partidos", "Partidos"],
    ], pestana, alCambiarPestana, { etiqueta: "Apartado de la comparativa", clase: "pestanas-vista" });
    const contenido = {
      resumen: () => [
        this.enfrentadas(ladoA, ladoB, metricas),
        UI.tarjetaLecturas(Logica.lecturasComparacion(ladoA, ladoB, metricas, cruces)),
        this.contextoComparacion(ladoA, ladoB),
      ],
      proyeccion: () => [proyeccion()],
      graficas: () => [graficas()],
      historial: () => [this.historial(ladoA, cruces, filtroSede), this.comunes(ladoA, ladoB)],
      partidos: () => [this.detallePorEquipo(ladoA, ladoB)],
    };
    // Exportar: copia al portapapeles o descarga un archivo con todo
    const herramientas = exportar ? (() => {
      const copiar = UI.el("button", { type: "button", class: "boton-secundario" }, ["Copiar JSON"]);
      const bajar = UI.el("button", { type: "button", class: "boton-secundario" }, ["Descargar JSON"]);
      const texto = () => JSON.stringify(exportar(), null, 1).replace(/\\\//g, "/");
      copiar.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(texto()); copiar.textContent = "Copiado ✓"; }
        catch { copiar.textContent = "No se pudo copiar"; }
        setTimeout(() => { copiar.textContent = "Copiar JSON"; }, 2000);
      });
      bajar.addEventListener("click", () => {
        const normalizar = (s) => Logica.normalizar(s).replace(/[^a-z0-9]+/g, "-");
        const enlace = UI.el("a", {
          href: URL.createObjectURL(new Blob([texto()], { type: "application/json" })),
          download: `${normalizar(ladoA.equipo.displayName)}-vs-${normalizar(ladoB.equipo.displayName)}-${new Date().toISOString().slice(0, 10)}.json`,
        });
        enlace.click();
        setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
      });
      return UI.el("div", { class: "herramientas-duelo" }, [
        UI.el("span", { class: "tenue" }, ["Todo el análisis en JSON (para pegarlo en un chat u otra IA):"]), copiar, bajar,
      ]);
    })() : null;
    this.pintar(
      this.duelo(ladoA, ladoB, ganadas("a"), ganadas("b")),
      ...(herramientas ? [herramientas] : []),
      pestanas,
      ...(contenido[pestana] || contenido.resumen)(),
    );
  },

  /** Proyeccion del duelo: apartados en una fila y, en goles y córners, la
      linea elegida con un control segmentado en vez de un desplegable. */
  proyeccion(ladoA, ladoB, opciones = {}) {
    const vista = opciones.vista || "resultado";
    const apartados = UI.pestanas([
      ["resultado", "Resultado"], ["goles", "Goles"], ["primera", "1ª parte"], ["corners", "Córners"],
      ["tarjetas", "Tarjetas"], ["tiros", "Tiros"], ["lineas", "Todas las líneas"],
    ], vista, opciones.alCambiarVista || (() => {}), { etiqueta: "Mercado de la proyección", clase: "pestanas-sub" });
    const lineas = {
      goles: ["Línea de goles", [[1.5, "+1,5"], [2.5, "+2,5"], [3.5, "+3,5"]], opciones.lineaGoles, opciones.alCambiarLineaGoles],
      corners: ["Línea de córners", [[8.5, "+8,5"], [9.5, "+9,5"], [10.5, "+10,5"], [11.5, "+11,5"]], opciones.lineaCorners, opciones.alCambiarLineaCorners],
    }[vista];
    const control = lineas ? UI.el("div", { class: "proyeccion-control" }, [
      UI.el("span", { class: "filtro-etiqueta" }, [lineas[0]]),
      UI.segmentado({ etiqueta: lineas[0], opciones: lineas[1], valor: lineas[2], alCambiar: lineas[3] || (() => {}) }),
    ]) : null;
    return UI.el("section", { class: "proyeccion" }, [
      apartados,
      ...(control ? [control] : []),
      this.panelProyeccion(ladoA, ladoB, { ...opciones, vista }),
    ]);
  },

  /** Pestaña «Gráficas»: los partidos recientes de cada equipo, barra a barra,
      con una linea que se mueve en vivo. Se repinta sola (no pasa por
      App.render) para que el deslizador no pierda el foco al arrastrarlo.
      `proyeccion` es la del partido de hoy, para poner al lado lo que el
      modelo da a esa misma linea. */
  graficasDuelo(ladoA, ladoB, { proyeccion = null, metrica = "golesTotal", lineas = {}, alCambiar = () => {} } = {}) {
    const contenedor = UI.el("div", { class: "graficas-duelo" });
    const estado = { metrica, lineas: { ...lineas } };
    const pct = (v) => Graficos.pct(v);
    const pintar = () => {
      const m = Logica.metricaPartido(estado.metrica);

      const selector = UI.el("div", { class: "radar-pestanas", role: "tablist", "aria-label": "Métrica de las gráficas" },
        Logica.METRICAS_PARTIDO.filter((item) => !item.oculta).map((item) => {
          const activa = item.clave === m.clave;
          const boton = UI.el("button", { type: "button", role: "tab", class: activa ? "activa" : "", "aria-selected": String(activa) }, [item.corto]);
          boton.addEventListener("click", () => {
            if (activa) return;
            estado.metrica = item.clave;
            alCambiar({ metrica: estado.metrica, lineas: estado.lineas });
            pintar();
          });
          return boton;
        }));

      // Deslizador: cada paso es una linea ,5. Al arrastrar se repintan solo
      // las gráficas; al soltar se guarda la elección.
      const deslizadorDe = (metricaDe, alMover) => {
        if (metricaDe.binaria) return null;
        const [desde, hasta] = metricaDe.rango;
        const inicial = estado.lineas[metricaDe.clave] ?? metricaDe.linea;
        const deslizador = UI.el("input", {
          type: "range", min: String(desde), max: String(hasta), step: "1", value: String(inicial),
          "aria-label": `Línea de ${metricaDe.nombre.toLowerCase()}`, class: "deslizador-linea",
        });
        const rotulo = UI.el("strong", { class: "deslizador-valor" }, [`Más de ${Logica.textoLinea(inicial)}`]);
        deslizador.addEventListener("input", () => {
          estado.lineas[metricaDe.clave] = Number(deslizador.value);
          rotulo.textContent = `Más de ${Logica.textoLinea(estado.lineas[metricaDe.clave])}`;
          alMover();
        });
        deslizador.addEventListener("change", () => alCambiar({ metrica: estado.metrica, lineas: estado.lineas }));
        return UI.el("label", { class: "deslizador" }, [
          UI.el("span", { class: "filtro-etiqueta" }, ["Línea"]), deslizador, rotulo,
        ]);
      };

      // Resumen, las dos gráficas y la leyenda de una métrica. Sirve para el
      // total del partido y para la individual de debajo.
      const bloque = (m, cuerpo, { conNota = true } = {}) => {
        const lineaActual = m.binaria ? null : (estado.lineas[m.clave] ?? m.linea);
        const seriesActuales = [ladoA, ladoB].map((lado) => Logica.seriePorPartido(lado.filas, m.clave, lineaActual));
        const modeloActual = ["a", "b"].map((lado) => Logica.probabilidadModeloPartido(proyeccion, m.clave, lineaActual, lado));
        const totales = seriesActuales.reduce((t, s) => ({ veces: t.veces + s.veces, n: t.n + s.n }), { veces: 0, n: 0 });
        const esDelPartido = Boolean(m.partes) || m.binaria;
        const texto = m.binaria ? "ambos marcan" : `más de ${Logica.textoLinea(lineaActual)} ${m.unidad}`;
        const resumen = UI.el("div", { class: "graficas-resumen" }, [
          ...[ladoA, ladoB].map((lado, i) => UI.el("div", { class: `graficas-dato ${i ? "b" : "a"}` }, [
            UI.el("span", {}, [lado.equipo.displayName]),
            UI.el("strong", {}, [seriesActuales[i].n ? `${seriesActuales[i].veces}/${seriesActuales[i].n}` : "–"]),
            UI.el("small", {}, [seriesActuales[i].n
              ? `${pct(seriesActuales[i].porcentaje)} · media ${Formato.numero(seriesActuales[i].media, 1)}`
              : "sin datos"]),
          ])),
          ...(esDelPartido ? [UI.el("div", { class: "graficas-dato central" }, [
            UI.el("span", {}, ["Entre los dos"]),
            UI.el("strong", {}, [totales.n ? pct((totales.veces * 100) / totales.n) : "–"]),
            UI.el("small", {}, [`${totales.veces} de ${totales.n} partidos`]),
          ])] : []),
          ...(modeloActual.some(Number.isFinite) ? [UI.el("div", { class: "graficas-dato modelo" }, [
            UI.el("span", {}, ["El modelo, para este partido"]),
            UI.el("strong", {}, [esDelPartido ? pct(modeloActual[0]) : `${pct(modeloActual[0])} · ${pct(modeloActual[1])}`]),
            UI.el("small", {}, [esDelPartido ? texto : `${texto}: ${ladoA.equipo.displayName} · ${ladoB.equipo.displayName}`]),
          ])] : []),
        ]);
        const graficas = UI.el("div", { class: "dos-graficos" }, [ladoA, ladoB].map((lado, i) => {
          const s = seriesActuales[i];
          return UI.el("div", { class: "grafica-equipo" }, [
            UI.el("h3", {}, [UI.el("span", { class: `punto ${i ? "b" : "a"}` }), lado.equipo.displayName,
              UI.el("small", {}, [s.n ? ` · ${s.veces} de ${s.n} ${m.binaria ? "con los dos marcando" : "por encima"}` : ""])]),
            s.puntos.length ? Graficos.barrasPorPartido(s, { letra: i ? "b" : "a", nombre: lado.equipo.displayName })
              : UI.el("p", { class: "nota" }, ["Sin partidos en la muestra."]),
          ]);
        }));
        const leyenda = Graficos.leyenda(m.partes
          ? [["a", "lo del equipo"], ["a-suave", "lo del rival"], ["atenuada", "no pasa la línea"]]
          : [["a", m.nombre.toLowerCase()], ["atenuada", "no pasa la línea"]]);
        cuerpo.replaceChildren(resumen, graficas, leyenda, ...(conNota ? [UI.el("p", { class: "nota" }, [
          `${m.nombre} en cada uno de los últimos partidos de la muestra (los filtros de arriba mandan: partidos, sede y competición). `
          + "Toca o pasa el cursor por una barra para ver el partido. Un partido sin el dato sale con un guion y no cuenta."
          + (modeloActual.some(Number.isFinite) ? " «El modelo» es la probabilidad para el partido de hoy a la misma línea." : ""),
        ])] : []));
      };
      const cuerpo = UI.el("div");
      const pintarCuerpo = () => bloque(m, cuerpo);
      const control = deslizadorDe(m, pintarCuerpo);
      pintarCuerpo();

      // Debajo del total, lo de cada equipo por su cuenta (la app Android pone
      // los goles marcados bajo los goles del partido).
      const individual = Logica.INDIVIDUAL_DE[m.clave] ? Logica.metricaPartido(Logica.INDIVIDUAL_DE[m.clave]) : null;
      let tarjetaIndividual = null;
      if (individual) {
        const cuerpoIndividual = UI.el("div");
        const pintarIndividual = () => bloque(individual, cuerpoIndividual, { conNota: false });
        const controlIndividual = deslizadorDe(individual, pintarIndividual);
        pintarIndividual();
        tarjetaIndividual = UI.tarjeta(`Cada equipo por su cuenta · ${individual.nombre}`, [
          ...(controlIndividual ? [controlIndividual] : []), cuerpoIndividual,
          UI.el("p", { class: "nota" }, [`Sólo lo que hizo cada equipo, sin el rival: ${individual.nombre.toLowerCase()} partido a partido, con su propia línea.`]),
        ], { clase: "grafico-envoltura grafica-individual" });
      }
      contenedor.replaceChildren(UI.tarjeta(`Partido a partido · ${m.nombre}`, [
        selector, ...(control ? [control] : []), cuerpo,
      ], { clase: "grafico-envoltura" }), ...(tarjetaIndividual ? [tarjetaIndividual] : []));
    };
    pintar();
    return contenedor;
  },

  comunes(ladoA, ladoB) {
    const comunes = Logica.rivalesComunes(ladoA.filasTodas, ladoB.filasTodas);
    if (!comunes.rivales.length) return UI.tarjeta("Rivales comunes", [
      UI.el("p", { class: "nota" }, ["No hay rivales comunes en los 30 partidos recientes de ambos equipos."]),
    ]);
    const resultado = (fila) => `${Formato.resultado(fila.resultado).texto} ${fila.golesFavor}-${fila.golesContra}`;
    const filas = comunes.rivales.map((r) => UI.el("tr", {}, [
      UI.el("td", {}, [r.nombre]),
      UI.el("td", { class: "num" }, [resultado(r.a)]),
      UI.el("td", { class: "num" }, [resultado(r.b)]),
      UI.el("td", { class: "num" }, [Number.isFinite(r.a.tiros) ? String(r.a.tiros) : "–"]),
      UI.el("td", { class: "num" }, [Number.isFinite(r.b.tiros) ? String(r.b.tiros) : "–"]),
    ]));
    return UI.tarjeta(`Rivales comunes (${comunes.rivales.length})`, [
      UI.el("div", { class: "comunes-resumen" }, [
        UI.el("span", {}, [`${ladoA.equipo.displayName}: ${comunes.puntosA} pts`]),
        UI.el("span", {}, [`${ladoB.equipo.displayName}: ${comunes.puntosB} pts`]),
      ]),
      UI.tabla(["Rival", { texto: `Res. ${ladoA.equipo.displayName}`, num: true }, { texto: `Res. ${ladoB.equipo.displayName}`, num: true }, { texto: `Tiros ${ladoA.equipo.displayName}`, num: true }, { texto: `Tiros ${ladoB.equipo.displayName}`, num: true }], filas),
      UI.el("p", { class: "nota" }, ["Se usa el partido más reciente de cada equipo contra cada rival compartido."]),
    ]);
  },

  contextoComparacion(ladoA, ladoB) {
    const perfilSede = (lado, casa) => Logica.perfil(lado.filasTodas.filter((f) => f.enCasa === casa).slice(0, 10));
    const casaA = perfilSede(ladoA, true);
    const fueraA = perfilSede(ladoA, false);
    const casaB = perfilSede(ladoB, true);
    const fueraB = perfilSede(ladoB, false);
    const diferencial = (p, favor, contra) => Number.isFinite(p[favor]) && Number.isFinite(p[contra]) ? p[favor] - p[contra] : null;
    const cruce = (etiqueta, ataqueA, defensaB, ataqueB, defensaA) => UI.el("div", { class: "cruce-contexto" }, [
      UI.el("span", {}, [etiqueta]),
      UI.el("strong", {}, [`${Formato.numero(ataqueA ?? 0, 1)} + ${Formato.numero(defensaB ?? 0, 1)} → ${Formato.numero(((ataqueA ?? 0) + (defensaB ?? 0)) / 2, 1)}`]),
      UI.el("strong", {}, [`${Formato.numero(ataqueB ?? 0, 1)} + ${Formato.numero(defensaA ?? 0, 1)} → ${Formato.numero(((ataqueB ?? 0) + (defensaA ?? 0)) / 2, 1)}`]),
    ]);
    const sedeFila = (nombre, local, visita) => UI.el("tr", {}, [
      UI.el("td", {}, [nombre]),
      UI.el("td", { class: "num" }, [Formato.numero(local.puntosPorPartido, 2)]),
      UI.el("td", { class: "num" }, [Formato.numero(visita.puntosPorPartido, 2)]),
      UI.el("td", { class: "num" }, [Formato.numero(local.golesFavor ?? 0, 1)]),
      UI.el("td", { class: "num" }, [Formato.numero(visita.golesFavor ?? 0, 1)]),
    ]);
    const movilA = Logica.mediaMovil(ladoA.filas, (p) => p.golesFavor, 5).slice(-5);
    const movilB = Logica.mediaMovil(ladoB.filas, (p) => p.golesFavor, 5).slice(-5);
    return UI.el("details", { class: "tarjeta analisis-desplegable" }, [
      UI.el("summary", {}, [UI.el("strong", {}, ["Contexto y evolución"]), UI.el("span", {}, ["ataque/defensa, diferenciales y sede"])]),
      UI.el("div", { class: "analisis-avanzado-contenido" }, [
        UI.el("section", {}, [UI.el("h3", {}, ["Ataque frente a defensa rival"]), UI.el("div", { class: "cruces-grid" }, [
          cruce("Goles", ladoA.perfil.golesFavor, ladoB.perfil.golesContra, ladoB.perfil.golesFavor, ladoA.perfil.golesContra),
          cruce("Córners", ladoA.perfil.cornersFavor, ladoB.perfil.cornersContra, ladoB.perfil.cornersFavor, ladoA.perfil.cornersContra),
          cruce("Tiros", ladoA.perfil.tiros, ladoB.perfil.tirosContra, ladoB.perfil.tiros, ladoA.perfil.tirosContra),
          ...(Number.isFinite(ladoA.perfil.tarjetas) && Number.isFinite(ladoB.perfil.tarjetas)
            ? [cruce("Tarjetas", ladoA.perfil.tarjetas, ladoB.perfil.tarjetasContra, ladoB.perfil.tarjetas, ladoA.perfil.tarjetasContra)] : []),
        ])]),
        UI.el("section", {}, [UI.el("h3", {}, ["Cuándo marcan y cuándo encajan"]), UI.el("div", { class: "dos-graficos" }, [ladoA, ladoB].map((lado) => {
          const datos = Logica.incidenciasPorTramo(lado.filas);
          return UI.el("div", {}, [
            UI.el("h3", {}, [`${lado.equipo.displayName} · ${datos.n} partidos`]),
            datos.n >= 3 ? Graficos.columnasAgrupadas({
              grupos: datos.tramos.map((t) => ({ ...t, titulo: `Minutos ${t.etiqueta}`, sub: lado.equipo.displayName })),
              series: [{ clave: "golesFavor", nombre: "a favor", clase: "azul" }, { clave: "golesContra", nombre: "en contra", clase: "clara" }],
              alto: 150,
            }) : UI.el("p", { class: "nota" }, ["Sin incidencias con minuto."]),
          ]);
        })), Graficos.leyenda([["azul", "Goles a favor"], ["clara", "Goles en contra"]])]),
        UI.el("section", {}, [UI.el("h3", {}, ["Diferenciales de producción"]), UI.el("div", { class: "ventanas-grid" }, [ladoA, ladoB].map((lado) => UI.el("div", {}, [
          UI.el("strong", {}, [lado.equipo.displayName]),
          UI.el("span", {}, [`Goles ${Formato.numero(diferencial(lado.perfil, "golesFavor", "golesContra") ?? 0, 1)} · Córners ${Formato.numero(diferencial(lado.perfil, "cornersFavor", "cornersContra") ?? 0, 1)} · Tiros ${Formato.numero(diferencial(lado.perfil, "tiros", "tirosContra") ?? 0, 1)}`]),
        ])))]),
        UI.el("section", {}, [UI.el("h3", {}, ["Local frente a visitante"]), UI.tabla(["Equipo", "Pts local", "Pts visita", "GF local", "GF visita"], [
          sedeFila(ladoA.equipo.displayName, casaA, fueraA), sedeFila(ladoB.equipo.displayName, casaB, fueraB),
        ])]),
        UI.el("section", {}, [UI.el("h3", {}, ["Evolución del promedio móvil de goles"]), UI.el("p", { class: "nota" }, [
          `${ladoA.equipo.displayName}: ${movilA.map((x) => Formato.numero(x.valor, 1)).join(" → ")} · ${ladoB.equipo.displayName}: ${movilB.map((x) => Formato.numero(x.valor, 1)).join(" → ")}`,
        ])]),
      ]),
    ]);
  },

  rankings({ competiciones = [], slug = "", limite = 10, categoria = "forma", filas = [], cargando = false,
    perfil = null, fuerza = [], mediaGoles = null, calibracion = null }, alCambiar) {
    const selectorLiga = UI.el("select", { class: "agenda-filtro", "aria-label": "Competición del ranking" },
      competiciones.map((c) => UI.el("option", { value: c.slug }, [c.nombre])));
    selectorLiga.value = slug;
    const selectorMuestra = UI.el("select", { class: "agenda-filtro", "aria-label": "Muestra del ranking" },
      [5, 10, 15, 20].map((n) => UI.el("option", { value: n }, [`Últimos ${n}`])));
    selectorMuestra.value = String(limite);
    const selectorCategoria = UI.el("select", { class: "agenda-filtro", "aria-label": "Categoría del ranking" }, [
      ["forma", "Forma"], ["ataque", "Ataque"], ["defensa", "Defensa"], ["tiros", "Tiros"], ["corners", "Córners"],
      ["tarjetas", "Tarjetas"], ["primeraParte", "Goles en la 1ª parte"], ["consistencia", "Consistencia"],
    ].map(([valor, texto]) => UI.el("option", { value: valor }, [texto])));
    selectorCategoria.value = categoria;
    const cambiar = () => alCambiar(selectorLiga.value, Number(selectorMuestra.value), selectorCategoria.value);
    selectorLiga.addEventListener("change", cambiar);
    selectorMuestra.addEventListener("change", cambiar);
    selectorCategoria.addEventListener("change", cambiar);
    const cabecera = UI.el("section", { class: "agenda-encabezado ranking-encabezado" }, [
      UI.el("div", { class: "agenda-titulo-fila" }, [
        UI.el("div", {}, [UI.el("h1", {}, ["Ligas"]), UI.el("p", {}, ["Cómo es cada competición, quién es fuerte y los rankings por categoría."])]),
        UI.el("div", { class: "agenda-controles" }, [selectorLiga, selectorMuestra, selectorCategoria]),
      ]),
    ]);
    if (cargando) return this.pintar(cabecera, UI.el("div", { class: "esqueleto esqueleto-grafico" }));
    const tabla = UI.tablaPaginada(
      ["#", "Equipo", "PJ", "V-E-D", { texto: "Pts/PJ", num: true }, { texto: "GF-GC", num: true }, { texto: "Córners", num: true }, { texto: "Tiros", num: true }, { texto: "A puerta", num: true }, { texto: "Tarj.", num: true }, { texto: "Cons.", num: true }, { texto: "+2,5", num: true }, { texto: "+9,5 cór.", num: true }],
      filas,
      (r) => UI.el("tr", {}, [
        UI.el("td", { class: "ranking-pos" }, [String(r.posicion)]),
        UI.el("td", {}, [UI.el("div", { class: "ranking-equipo" }, [UI.avatar(r.escudo, r.nombre, { escudo: true }), UI.el("strong", {}, [r.nombre])])]),
        UI.el("td", {}, [String(r.pj)]), UI.el("td", {}, [`${r.v}-${r.e}-${r.d}`]),
        UI.el("td", { class: "num destacado" }, [Formato.numero(r.ppp, 2)]),
        UI.el("td", { class: "num" }, [`${r.gf}-${r.gc}`]),
        UI.el("td", { class: "num" }, [r.corners === null ? "–" : Formato.numero(r.corners, 1)]),
        UI.el("td", { class: "num" }, [r.tiros === null ? "–" : Formato.numero(r.tiros, 1)]),
        UI.el("td", { class: "num destacado" }, [r.tirosPuerta === null ? "–" : Formato.numero(r.tirosPuerta, 1)]),
        UI.el("td", { class: "num" }, [r.tarjetas === null ? "–" : Formato.numero(r.tarjetas, 1)]),
        UI.el("td", { class: "num" }, [`${Formato.numero(r.consistencia, 0)}%`]),
        UI.el("td", { class: "num" }, [`${Formato.numero(r.over25, 0)}%`]),
        UI.el("td", { class: "num" }, [r.over95Corners === null ? "–" : `${Formato.numero(r.over95Corners, 0)}%`]),
      ]),
      { porPagina: 15, etiqueta: "equipos" },
    );
    const valorCategoria = (r) => ({
      forma: r.ppp, ataque: r.gf / r.pj, defensa: r.gc / r.pj,
      tiros: r.tiros ?? 0, corners: r.corners ?? 0, consistencia: r.consistencia,
      tarjetas: r.tarjetas ?? 0, primeraParte: r.goles1t ?? 0,
    })[categoria] ?? r.ppp;
    const extremos = [...filas.slice(0, 5), ...filas.slice(-5).reverse()];
    const maximo = Math.max(1, ...extremos.map(valorCategoria));
    const lideres = UI.el("details", { class: "tarjeta analisis-desplegable" }, [
      UI.el("summary", {}, [UI.el("strong", {}, ["Líderes y rezagados"]), UI.el("span", {}, [`categoría: ${selectorCategoria.options[selectorCategoria.selectedIndex]?.text || categoria}`])]),
      UI.el("div", { class: "ranking-barras" }, extremos.map((r, indice) => UI.el("div", { class: indice < 5 ? "lider" : "rezagado" }, [
        UI.el("span", {}, [r.nombre]), UI.el("i", { style: `width:${valorCategoria(r) / maximo * 100}%` }), UI.el("strong", {}, [Formato.numero(valorCategoria(r), categoria === "consistencia" ? 0 : 2)]),
      ]))),
    ]);
    const nombreLiga = competiciones.find((c) => c.slug === slug)?.nombre || slug;
    const pct = (v) => Graficos.pct(v);
    const tarjetaPerfil = perfil ? UI.tarjeta(`Cómo es ${nombreLiga}`, [
      UI.el("div", { class: "perfil-liga" }, [
        ["Goles por partido", Formato.numero(perfil.golesPorPartido, 2), `más de 2,5: ${pct(perfil.over25)}`],
        ["Ambos marcan", pct(perfil.ambos), `${perfil.partidos} partidos`],
        ["Local · empate · visita", `${pct(perfil.local)} · ${pct(perfil.empate)} · ${pct(perfil.visitante)}`, "reparto del 1X2"],
        ["Goles en la 1ª parte", perfil.fraccionPrimera === null ? "–" : pct(perfil.fraccionPrimera * 100),
          perfil.partidosPrimera ? `gol antes del descanso: ${pct(perfil.over05Primera)}` : "sin incidencias con minuto"],
        ["Córners por partido", perfil.cornersPorPartido === null ? "–" : Formato.numero(perfil.cornersPorPartido, 1),
          perfil.partidosCorners ? `más de 9,5: ${pct(perfil.over95Corners)} · ${perfil.partidosCorners} con dato` : "ESPN no los publica"],
        ["Tarjetas por partido", perfil.tarjetasPorPartido === null ? "–" : Formato.numero(perfil.tarjetasPorPartido, 1),
          perfil.partidosTarjetas ? `más de 4,5: ${pct(perfil.over45Tarjetas)} · ${perfil.partidosTarjetas} con dato` : "sin incidencias"],
      ].map(([etiqueta, valor, detalle]) => UI.el("div", {}, [
        UI.el("span", {}, [etiqueta]), UI.el("strong", {}, [valor]), UI.el("small", {}, [detalle]),
      ]))),
      UI.el("h3", { class: "subtitulo-grafico" }, ["Total de goles por partido"]),
      Graficos.histograma(perfil.reparto.map((r) => ({ etiqueta: r.goles, titulo: `${r.goles} goles`, valor: r.porcentaje }))),
      UI.el("p", { class: "nota" }, [`Últimos doce meses: ${perfil.partidos} partidos jugados. Cada mercado cuenta solo los partidos que traen ese dato; un hueco de ESPN no cuenta como «no pasó».`]),
    ]) : null;
    const tarjetaFuerza = fuerza.length >= 4 ? UI.tarjeta("Mapa de fuerza", [
      Graficos.mapaFuerza(fuerza, { mediaGoles: mediaGoles ?? 1.35 }),
      UI.el("p", { class: "nota" }, [`Goles que marcaría y encajaría cada equipo contra un rival medio de la liga, según los ratings del modelo (${fuerza.length} equipos que jugaron aquí en el último año). Las líneas cruzan en la media de la competición: ${Formato.numero(mediaGoles ?? 1.35, 2)} goles por equipo.`]),
    ]) : null;
    const fiabilidad = calibracion?.familias ? UI.el("details", { class: "tarjeta analisis-desplegable" }, [
      UI.el("summary", {}, [UI.el("strong", {}, ["Fiabilidad del modelo"]), UI.el("span", {}, ["lo que anuncia frente a lo que acierta, por mercado"])]),
      UI.el("div", { class: "analisis-avanzado-contenido" }, [
        Graficos.autonomo((estado) => Graficos.calibracion(calibracion.familias, estado)),
      ]),
    ]) : null;
    this.pintar(cabecera, ...[tarjetaPerfil, tarjetaFuerza].filter(Boolean), lideres, UI.tarjeta(`Ranking · ${selectorCategoria.options[selectorCategoria.selectedIndex]?.text || "Forma"}`, [tabla, UI.el("p", { class: "nota" }, ["La posición responde a la categoría elegida. La consistencia penaliza la variación de goles entre partidos."])]),
      ...(fiabilidad ? [fiabilidad] : []));
  },

  /** Cabecera del duelo: escudo, nombre y forma de cada lado, con el
      recuento de metricas ganadas en el centro. */
  duelo(ladoA, ladoB, ganadasA, ganadasB) {
    const lado = (datos, letra, derecha) =>
      UI.el("div", { class: derecha ? "duelo-lado derecha" : "duelo-lado" }, [
        UI.avatar(datos.equipo.image?.default, datos.equipo.displayName, { escudo: true, grande: true }),
        UI.el("div", { class: "duelo-texto" }, [
          UI.el("div", { class: "duelo-nombre" }, [
            UI.el("span", { class: `punto ${letra}` }),
            datos.equipo.displayName,
          ]),
          UI.el("div", { class: "duelo-liga" }, [
            [Formato.subtitulo(datos.equipo.subtitle), Formato.partidos(datos.perfil.n)].filter(Boolean).join(" · "),
          ]),
          UI.tiraForma(datos.filas),
        ]),
      ]);

    return UI.el("div", { class: "tarjeta duelo" }, [
      lado(ladoA, "a", false),
      UI.el("div", { class: "duelo-centro" }, [
        UI.el("div", { class: "duelo-vs" }, ["Cara a cara"]),
        UI.el("div", { class: "duelo-tanteo" }, [
          UI.el("span", { class: "a" }, [String(ganadasA)]),
          UI.el("span", { class: "guion" }, ["–"]),
          UI.el("span", { class: "b" }, [String(ganadasB)]),
        ]),
        UI.el("div", { class: "duelo-pie" }, ["métricas ganadas"]),
      ]),
      lado(ladoB, "b", true),
    ]);
  },

  /** Barras enfrentadas: cada metrica en su fila, ambos lados a la misma escala. */
  enfrentadas(ladoA, ladoB, metricas) {
    const fila = (metrica) => {
      const escala = Math.max(metrica.a, metrica.b) || 1;
      const ancho = (valor) => `width:${(valor / escala) * 100}%`;
      const valor = (numero, gana, izquierda) =>
        UI.el("span", {
          class: ["valor", izquierda ? "izq" : "", gana ? "gana" : ""].filter(Boolean).join(" "),
        }, [Formato.numero(numero, metrica.decimales ?? 1)]);

      return UI.el("div", { class: metrica.mejor === "bajo" ? "enfrentada mejor-bajo" : "enfrentada" }, [
        valor(metrica.a, metrica.gana === "a", true),
        UI.el("span", { class: "carril izq" }, [UI.el("span", { class: "barra", style: ancho(metrica.a) })]),
        UI.el("span", { class: "metrica" }, [metrica.etiqueta]),
        UI.el("span", { class: "carril der" }, [UI.el("span", { class: "barra", style: ancho(metrica.b) })]),
        valor(metrica.b, metrica.gana === "b", false),
      ]);
    };

    const leyenda = UI.el("div", { class: "leyenda" }, [
      UI.el("span", { class: "clave" }, [UI.el("span", { class: "punto a" }), ladoA.equipo.displayName]),
      UI.el("span", { class: "clave" }, [UI.el("span", { class: "punto b" }), ladoB.equipo.displayName]),
    ]);

    return UI.tarjeta("Promedios por partido", [
      UI.el("div", { class: "enfrentadas" }, metricas.map(fila)),
      UI.el("p", { class: "nota" }, [
        "↓ marca las métricas en las que menos es mejor. ESPN no publica goles esperados (xG), " +
        "así que la comparativa usa tiros, tiros a puerta y posesión como medida de dominio.",
      ]),
    ], { derecha: leyenda });
  },

  /** Historial directo entre los dos equipos (vacio si no se han cruzado). */
  historial(ladoA, cruces, filtroSede = "todos") {
    const contexto = filtroSede === "local"
      ? `${ladoA.equipo.displayName} como local`
      : filtroSede === "visita"
        ? `${ladoA.equipo.displayName} como visitante`
        : filtroSede === "partido"
          ? `${ladoA.equipo.displayName} local / rival visitante`
        : "todas las sedes";
    const titulo = `Enfrentamientos directos · ${contexto}`;
    if (!cruces.length) {
      return UI.tarjeta(titulo, UI.el("div", { class: "h2h-vacio" }, [
        UI.el("span", { class: "h2h-vacio-icono", "aria-hidden": "true" }, ["↔"]),
        UI.el("div", {}, [
          UI.el("strong", {}, ["Sin cruces en el historial reciente"]),
          UI.el("p", {}, [`No se encontraron partidos con el filtro «${contexto}» durante las últimas 6 temporadas.`]),
        ]),
      ]));
    }
    const victorias = cruces.filter((p) => p.resultado === "W").length;
    const empates = cruces.filter((p) => p.resultado === "D").length;
    const derrotas = cruces.filter((p) => p.resultado === "L").length;
    const golesFavor = cruces.reduce((total, p) => total + p.golesFavor, 0);
    const golesContra = cruces.reduce((total, p) => total + p.golesContra, 0);
    const resumen = UI.el("div", { class: "h2h-resumen" }, [
      UI.el("div", { class: "h2h-dato" }, [UI.el("strong", {}, [String(cruces.length)]), UI.el("span", {}, ["partidos"])]),
      UI.el("div", { class: "h2h-dato victoria" }, [UI.el("strong", {}, [String(victorias)]), UI.el("span", {}, ["victorias"])]),
      UI.el("div", { class: "h2h-dato" }, [UI.el("strong", {}, [String(empates)]), UI.el("span", {}, ["empates"])]),
      UI.el("div", { class: "h2h-dato derrota" }, [UI.el("strong", {}, [String(derrotas)]), UI.el("span", {}, ["derrotas"])]),
      UI.el("div", { class: "h2h-dato goles" }, [UI.el("strong", {}, [`${golesFavor}–${golesContra}`]), UI.el("span", {}, ["goles"])]),
    ]);
    const filas = cruces.map((p) => UI.el("tr", {}, [
      UI.el("td", { class: "tenue" }, [Formato.fechaLarga(p.fecha)]),
      UI.el("td", { class: "tenue" }, [p.competicion]),
      UI.celdaSede(p.enCasa),
      UI.celdaResultado(p.resultado),
      UI.el("td", { class: "destacado" }, [`${p.golesFavor}-${p.golesContra}`]),
    ]));

    return UI.tarjeta(
      `${titulo} (${cruces.length})`,
      [resumen, UI.tabla(
        ["Fecha", "Competición", "Sede", "Res", "Marcador"], filas,
      )],
      { derecha: UI.el("span", { class: "duelo-pie" }, [`vistos desde ${ladoA.equipo.displayName}`]) },
    );
  },

  /** Dos columnas con los ultimos partidos de cada equipo. */
  detallePorEquipo(ladoA, ladoB) {
    const columna = (datos, letra) => {
      const numero = (valor, destacado = false) => UI.el("td", { class: destacado ? "num destacado" : "num" }, [
        Number.isFinite(valor) ? String(valor) : "–",
      ]);
      const crearFila = (p) => UI.el("tr", {}, [
        UI.el("td", { class: "tenue" }, [Formato.fechaCorta(p.fecha)]),
        UI.celdaSede(p.enCasa),
        UI.el("td", {}, [p.rival]),
        UI.el("td", { class: "tenue competicion", title: p.competicion }, [p.competicion]),
        UI.celdaResultado(p.resultado),
        UI.el("td", { class: "num destacado" }, [`${p.golesFavor}-${p.golesContra}`]),
        UI.el("td", { class: "num" }, [p.cornersFavor === null ? "–" : `${p.cornersFavor}-${p.cornersContra}`]),
        numero(p.tiros),
        numero(p.tirosPuerta, true),
        UI.el("td", { class: "num" }, [Number.isFinite(p.tarjetas) ? `${p.tarjetas}-${p.tarjetasContra}` : "–"]),
      ]);
      return UI.el("div", { class: "tarjeta columna-equipo" }, [
        UI.el("h3", {}, [UI.el("span", { class: `punto ${letra}` }), datos.equipo.displayName]),
        UI.tablaPaginada(
          ["Fecha", "Sede", "Rival", "Competición", "Res", { texto: "Goles", num: true }, { texto: "Córners", num: true }, { texto: "Tiros", num: true }, { texto: "A puerta", num: true }, { texto: "Tarjetas", num: true }],
          datos.filas,
          crearFila,
          { clase: "mini-tabla", porPagina: 5, etiqueta: "partidos" },
        ),
      ]);
    };
    return UI.el("div", { class: "dos-columnas" }, [columna(ladoA, "a"), columna(ladoB, "b")]);
  },
};
