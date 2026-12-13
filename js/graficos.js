"use strict";

/* ============================================================
   Graficos — piezas de visualizacion sobre UI

   Mismo sistema que UI.tarjetaGrafico: los textos (ejes, etiquetas,
   valores) son HTML posicionado en porcentaje, asi no se encogen en el
   movil como lo haria el texto dentro de un SVG escalado. El SVG solo
   dibuja trazos, con `non-scaling-stroke` para que midan 2 px siempre.

   Color por trabajo, nunca por rango:
   - magnitud: la rampa azul de un solo tono (--serie-azul / --serie-clara);
   - dos equipos: --equipo-a / --equipo-b;
   - la referencia (media de la liga, diagonal perfecta): gris de tinta
     tenue, siempre con leyenda.
   ============================================================ */
const Graficos = {
  NS: "http://www.w3.org/2000/svg",

  svg(etiqueta, atributos = {}) {
    const nodo = document.createElementNS(this.NS, etiqueta);
    for (const [clave, valor] of Object.entries(atributos)) nodo.setAttribute(clave, valor);
    return nodo;
  },

  pct(valor, decimales = 0) {
    return Number.isFinite(valor) ? `${Formato.numero(valor, decimales)}%` : "–";
  },

  /** Clave de leyenda: una muestra del color de la serie junto a su nombre. */
  leyenda(items) {
    return UI.el("div", { class: "leyenda" }, items.map(([clase, texto]) =>
      UI.el("span", { class: "clave" }, [UI.el("span", { class: `muestra ${clase}` }), texto])));
  },

  /** Lienzo de coordenadas: area de trazado con ejes HTML y trazos SVG.
      Devuelve funciones para colocar cosas en unidades de datos. */
  lienzo({ x: [x0, x1], y: [y0, y1], alto = 200, clase = "" }) {
    const area = UI.el("div", { class: "lienzo-area" });
    const trazos = this.svg("svg", { class: "lienzo-trazos", viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": "true" });
    area.append(trazos);
    const nodo = UI.el("div", { class: `lienzo ${clase}`.trim(), style: `height:${alto}px` }, [area]);
    const px = (v) => ((v - x0) / (x1 - x0)) * 100;
    const py = (v) => 100 - ((v - y0) / (y1 - y0)) * 100;
    return {
      nodo, area, px, py,
      /** Gridlines horizontales (hairline) con su tick a la izquierda. */
      gridY(ticks, formato = String) {
        for (const t of ticks) {
          area.append(UI.el("div", { class: t === y0 ? "gridline base" : "gridline", style: `top:${py(t)}%` }, [
            UI.el("span", { class: "tick" }, [formato(t)]),
          ]));
        }
      },
      ejeX(ticks, formato = String) {
        for (const t of ticks) {
          area.append(UI.el("span", { class: "tick-x", style: `left:${px(t)}%` }, [formato(t)]));
        }
      },
      linea(puntos, clase) {
        const validos = puntos.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
        if (validos.length < 2) return;
        trazos.append(Graficos.svg("polyline", {
          class: clase, points: validos.map(([a, b]) => `${px(a)},${py(b)}`).join(" "),
          "vector-effect": "non-scaling-stroke", fill: "none",
        }));
      },
      /** Banda vertical sombreada entre dos valores de x. */
      banda(desde, hasta, clase) {
        area.prepend(UI.el("div", { class: `lienzo-banda ${clase}`, style: `left:${px(desde)}%;width:${px(hasta) - px(desde)}%` }));
      },
      referenciaY(valor, texto) {
        area.append(UI.el("div", { class: "lienzo-referencia", style: `top:${py(valor)}%` }, [
          UI.el("span", {}, [texto]),
        ]));
      },
      punto(a, b, clase, tooltip) {
        if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
        const marca = UI.el("span", { class: `lienzo-punto ${clase}`, style: `left:${px(a)}%;top:${py(b)}%` });
        area.append(marca);
        if (tooltip) {
          // El area de toque es mayor que la marca: 8 px se aciertan mal con el dedo
          const hit = UI.el("span", {
            class: "lienzo-hit", tabindex: "0", role: "img",
            style: `left:${px(a)}%;top:${py(b)}%`, "aria-label": `${tooltip.titulo}. ${tooltip.sub}`,
          });
          UI.conectarTooltip(hit, tooltip);
          area.append(hit);
        }
        return marca;
      },
      etiqueta(a, b, texto, clase = "") {
        area.append(UI.el("span", { class: `lienzo-etiqueta ${clase}`.trim(), style: `left:${px(a)}%;top:${py(b)}%` }, [texto]));
      },
    };
  },

  /* ---------- Curva % por linea ----------
     Para un mercado, la probabilidad de superar cada linea de su rango. El
     modelo en azul, el escenario neutral de la liga en gris: donde las dos
     curvas se separan esta lo que el partido tiene de particular. El «filo»
     es la ultima linea cuyo «más de» sigue por encima del 50 %. */
  curvaLineas(mercado) {
    const lineas = mercado.puntos.map((p) => p.linea);
    const x0 = lineas[0];
    const x1 = lineas[lineas.length - 1];
    const lienzo = this.lienzo({ x: [x0 - 0.35, x1 + 0.35], y: [0, 100], alto: 190, clase: "lienzo-curva" });
    lienzo.gridY([0, 25, 75, 100], (v) => `${v}%`);
    lienzo.referenciaY(50, "50 %");
    lienzo.ejeX(lineas, Logica.textoLinea);
    if (mercado.filoMas) lienzo.banda(x0 - 0.35, mercado.filoMas.linea + 0.5, "aguanta");
    lienzo.linea(mercado.puntos.map((p) => [p.linea, p.base]), "trazo-base");
    lienzo.linea(mercado.puntos.map((p) => [p.linea, p.probabilidad]), "trazo-modelo");
    for (const p of mercado.puntos) {
      const diferencia = p.probabilidad - p.base;
      lienzo.punto(p.linea, p.probabilidad, "modelo", {
        titulo: `Más de ${Logica.textoLinea(p.linea)}`,
        sub: `${mercado.nombre} · menos de: ${this.pct(100 - p.probabilidad)}`,
        lineas: [
          ["azul", this.pct(p.probabilidad), "este partido"],
          ["gris", this.pct(p.base), "dos equipos medios de la liga"],
          ["vacia", `${diferencia >= 0 ? "+" : "−"}${Formato.numero(Math.abs(diferencia), 0)}`, "puntos sobre la media"],
          ["vacia", p.probabilidad > 0 ? Formato.numero(100 / p.probabilidad) : "–", "cuota justa del «más de»"],
        ],
      });
    }
    if (mercado.filoMas) {
      lienzo.etiqueta(mercado.filoMas.linea, mercado.filoMas.probabilidad,
        `+${Logica.textoLinea(mercado.filoMas.linea)} · ${this.pct(mercado.filoMas.probabilidad)}`, "arriba");
    }
    if (mercado.filoMenos) {
      lienzo.etiqueta(mercado.filoMenos.linea, mercado.filoMenos.probabilidad,
        `−${Logica.textoLinea(mercado.filoMenos.linea)} · ${this.pct(100 - mercado.filoMenos.probabilidad)}`, "abajo");
    }
    return lienzo.nodo;
  },

  /** Explorador completo: pestañas por mercado, una curva y su tabla. */
  exploradorLineas(mercados, { seleccion = null, alCambiar = () => {} } = {}) {
    if (!mercados.length) return UI.el("p", { class: "nota" }, ["Sin proyección para explorar líneas."]);
    const activo = mercados.find((m) => m.clave === seleccion) || mercados[0];
    const pestanas = UI.el("div", { class: "radar-pestanas", role: "tablist", "aria-label": "Mercado del explorador" },
      mercados.map((m) => {
        const boton = UI.el("button", {
          type: "button", role: "tab", class: m === activo ? "activa" : "",
          "aria-selected": m === activo ? "true" : "false",
        }, [m.nombre]);
        boton.addEventListener("click", () => { if (m !== activo) alCambiar(m.clave); });
        return boton;
      }));
    const filas = activo.puntos.map((p) => {
      const lado = p.probabilidad >= 50 ? "Más de" : "Menos de";
      const prob = p.probabilidad >= 50 ? p.probabilidad : 100 - p.probabilidad;
      const base = p.probabilidad >= 50 ? p.base : 100 - p.base;
      const ventaja = prob - base;
      return UI.el("tr", {}, [
        UI.el("td", {}, [`${lado} ${Logica.textoLinea(p.linea)}`]),
        UI.el("td", { class: "num destacado" }, [this.pct(prob)]),
        UI.el("td", { class: "num" }, [this.pct(base)]),
        UI.el("td", { class: `num ${ventaja >= 5 ? "sube" : ventaja <= -5 ? "baja" : ""}`.trim() },
          [`${ventaja >= 0 ? "+" : "−"}${Formato.numero(Math.abs(ventaja), 0)}`]),
        UI.el("td", { class: "num" }, [prob > 0 ? Formato.numero(100 / prob) : "–"]),
      ]);
    });
    return UI.el("div", { class: "explorador" }, [
      pestanas,
      UI.el("div", { class: "explorador-cabecera" }, [
        UI.el("strong", {}, [activo.nombre]),
        this.leyenda([["azul", "Este partido"], ["gris", "Media de la liga"]]),
      ]),
      this.curvaLineas(activo),
      UI.el("p", { class: "nota" }, [
        activo.filoMas
          ? `El «más de» aguanta por encima del 50 % hasta la línea ${Logica.textoLinea(activo.filoMas.linea)} (zona sombreada). Pasa el cursor por cada punto para ver la cuota justa.`
          : "Ninguna línea del rango pasa del 50 % en «más de»: el lado probable es siempre «menos de».",
      ]),
      UI.el("details", { class: "explorador-tabla" }, [
        UI.el("summary", {}, ["Ver todas las líneas en tabla"]),
        UI.tabla(["Lado probable", { texto: "Partido", num: true }, { texto: "Liga", num: true },
          { texto: "Dif.", num: true }, { texto: "Cuota justa", num: true }], filas),
      ]),
    ]);
  },

  /* ---------- Mapa de calor de marcadores ----------
     Rampa secuencial de un solo tono: mas azul, mas probable. El valor va
     escrito en la celda (cabe: son celdas de ~44 px) y el tooltip repite el
     marcador con su cuota justa. */
  mapaMarcadores(matriz, { nombreA = "Local", nombreB = "Visitante", maximo = 5 } = {}) {
    if (!matriz?.length) return [];
    const tope = Math.max(...matriz.slice(0, maximo + 1).flatMap((fila) => fila.slice(0, maximo + 1)));
    const celdas = [UI.el("span", { class: "calor-esquina" })];
    for (let b = 0; b <= maximo; b++) celdas.push(UI.el("span", { class: "calor-eje" }, [String(b)]));
    for (let a = 0; a <= maximo; a++) {
      celdas.push(UI.el("span", { class: "calor-eje" }, [String(a)]));
      for (let b = 0; b <= maximo; b++) {
        const valor = matriz[a]?.[b] ?? 0;
        const intensidad = tope ? Math.round((valor / tope) * 88) : 0;
        const celda = UI.el("span", {
          class: `calor-celda ${intensidad >= 50 ? "oscura" : ""} ${a > b ? "gana-a" : a < b ? "gana-b" : "empate"}`.trim(),
          style: `--intensidad:${intensidad}%`, tabindex: "0", role: "img",
          "aria-label": `${a}-${b}: ${this.pct(valor, 1)}`,
        }, [valor >= 1 ? Formato.numero(valor, 0) : ""]);
        UI.conectarTooltip(celda, {
          titulo: `${nombreA} ${a} - ${b} ${nombreB}`,
          sub: a > b ? `gana ${nombreA}` : a < b ? `gana ${nombreB}` : "empate",
          lineas: [["azul", this.pct(valor, 1), "probabilidad del marcador exacto"],
            ["vacia", valor > 0 ? Formato.numero(100 / valor, 1) : "–", "cuota justa"]],
        });
        celdas.push(celda);
      }
    }
    return UI.el("div", { class: "calor" }, [
      UI.el("div", { class: "calor-rejilla", style: `--columnas:${maximo + 1}` }, celdas),
      UI.el("p", { class: "nota" }, [`Filas: goles de ${nombreA} · columnas: goles de ${nombreB}. Porcentaje de cada marcador exacto; la diagonal son los empates, por debajo gana ${nombreA} y por encima ${nombreB}.`]),
    ]);
  },

  /* ---------- Columnas agrupadas por tramo ----------
     Dos series por tramo con 2 px de aire entre ellas, cada columna de 24 px
     como mucho y el extremo redondeado. */
  columnasAgrupadas({ grupos, series, alto = 190, formato = String }) {
    const maximo = Math.max(1, ...grupos.flatMap((g) => series.map((s) => g[s.clave] || 0)));
    const paso = maximo <= 4 ? 1 : maximo <= 10 ? 2 : maximo <= 25 ? 5 : Math.ceil(maximo / 5 / 5) * 5;
    const techo = Math.ceil(maximo / paso) * paso;
    const lienzo = this.lienzo({ x: [0, grupos.length], y: [0, techo], alto, clase: "lienzo-columnas" });
    const ticks = [];
    for (let t = 0; t <= techo; t += paso) ticks.push(t);
    lienzo.gridY(ticks);
    grupos.forEach((grupo, i) => {
      const columna = UI.el("div", { class: "grupo-columnas", style: `left:${(i / grupos.length) * 100}%;width:${100 / grupos.length}%` });
      for (const serie of series) {
        const valor = grupo[serie.clave] || 0;
        columna.append(UI.el("span", { class: `barra-grupo ${serie.clase}`, style: `height:${(valor / techo) * 100}%` }));
      }
      const hit = UI.el("span", { class: "grupo-hit", tabindex: "0", role: "img", "aria-label": grupo.etiqueta });
      UI.conectarTooltip(hit, {
        titulo: grupo.titulo || grupo.etiqueta,
        sub: grupo.sub || "",
        lineas: series.map((s) => [s.clase, formato(grupo[s.clave] || 0), s.nombre]),
      });
      columna.append(hit, UI.el("span", { class: "etiqueta-grupo" }, [grupo.etiqueta]));
      lienzo.area.append(columna);
    });
    return lienzo.nodo;
  },

  /** Goles (o tarjetas) por tramo de 15 minutos de un equipo. */
  tarjetaTramos(filas, { titulo = "Cuándo marca y cuándo encaja", metrica = "goles" } = {}) {
    const datos = Logica.incidenciasPorTramo(filas);
    if (datos.n < 3) return [];
    const esGoles = metrica === "goles";
    const series = esGoles
      ? [{ clave: "golesFavor", nombre: "goles a favor", clase: "azul" }, { clave: "golesContra", nombre: "goles en contra", clase: "clara" }]
      : [{ clave: "tarjetasPropias", nombre: "tarjetas propias", clase: "azul" }, { clave: "tarjetasRival", nombre: "tarjetas del rival", clase: "clara" }];
    const total = (clave) => datos.tramos.reduce((s, t) => s + t[clave], 0);
    const grupos = datos.tramos.map((t) => ({
      ...t, titulo: `Minutos ${t.etiqueta}`,
      sub: `${datos.n} partidos con incidencias`,
    }));
    const primera = (clave) => datos.tramos.slice(0, 3).reduce((s, t) => s + t[clave], 0);
    const resumen = esGoles
      ? `En ${datos.n} partidos: ${total("golesFavor")} goles a favor (${this.pct(total("golesFavor") ? primera("golesFavor") * 100 / total("golesFavor") : null)} antes del descanso) y ${total("golesContra")} en contra (${this.pct(total("golesContra") ? primera("golesContra") * 100 / total("golesContra") : null)} antes del descanso).`
      : `En ${datos.n} partidos: ${total("tarjetasPropias")} tarjetas propias y ${total("tarjetasRival")} del rival.`;
    return UI.tarjeta(titulo, [
      this.columnasAgrupadas({ grupos, series }),
      UI.el("p", { class: "nota" }, [
        resumen,
        datos.n < datos.total ? ` ${datos.total - datos.n} partidos sin incidencias con minuto no cuentan.` : "",
      ]),
    ], { derecha: this.leyenda(series.map((s) => [s.clase, s.nombre])), clase: "grafico-envoltura" });
  },

  /* ---------- Histograma simple ---------- */
  histograma(items, { alto = 160, nombre = "partidos" } = {}) {
    const maximo = Math.max(1, ...items.map((i) => i.valor || 0));
    const techo = Math.ceil(maximo / 10) * 10;
    const lienzo = this.lienzo({ x: [0, items.length], y: [0, techo], alto, clase: "lienzo-columnas" });
    lienzo.gridY([0, techo / 2, techo], (v) => `${v}%`);
    items.forEach((item, i) => {
      const columna = UI.el("div", { class: "grupo-columnas", style: `left:${(i / items.length) * 100}%;width:${100 / items.length}%` }, [
        UI.el("span", { class: "barra-grupo azul", style: `height:${((item.valor || 0) / techo) * 100}%` }),
      ]);
      const hit = UI.el("span", { class: "grupo-hit", tabindex: "0", role: "img", "aria-label": `${item.etiqueta}: ${this.pct(item.valor)}` });
      UI.conectarTooltip(hit, { titulo: item.titulo || item.etiqueta, sub: "", lineas: [["azul", this.pct(item.valor, 1), `de los ${nombre}`]] });
      columna.append(hit, UI.el("span", { class: "etiqueta-grupo" }, [item.etiqueta]));
      lienzo.area.append(columna);
    });
    return lienzo.nodo;
  },

  /* ---------- Mapa de fuerza ----------
     Un punto por equipo: goles que marcaria y que encajaria contra un rival
     medio de su liga, segun los ratings. Arriba a la derecha los que marcan
     mucho y encajan poco. Se rotulan solo los extremos; el resto, al pasar. */
  mapaFuerza(puntos, { mediaGoles = 1.35 } = {}) {
    if (puntos.length < 4) return UI.el("p", { class: "nota" }, ["Sin ratings suficientes para esta competición."]);
    const xs = puntos.map((p) => p.ataque);
    const ys = puntos.map((p) => p.defensa);
    const margen = (lista) => (Math.max(...lista) - Math.min(...lista)) * 0.08 || 0.1;
    const xDom = [Math.min(...xs) - margen(xs), Math.max(...xs) + margen(xs)];
    // Eje y invertido: arriba = encaja menos
    const yDom = [Math.max(...ys) + margen(ys), Math.min(...ys) - margen(ys)];
    const lienzo = this.lienzo({ x: xDom, y: [-yDom[0], -yDom[1]], alto: 320, clase: "lienzo-fuerza" });
    const ticks = (desde, hasta) => {
      const paso = (hasta - desde) > 1.2 ? 0.5 : 0.25;
      const lista = [];
      for (let t = Math.ceil(desde / paso) * paso; t <= hasta + 1e-9; t += paso) lista.push(Number(t.toFixed(2)));
      return lista;
    };
    lienzo.gridY(ticks(yDom[1], yDom[0]).map((v) => -v), (v) => Formato.numero(-v, 2));
    lienzo.ejeX(ticks(xDom[0], xDom[1]), (v) => Formato.numero(v, 2));
    // Cruz en la media de la liga: separa los cuatro cuadrantes
    lienzo.area.append(UI.el("div", { class: "lienzo-cruz-x", style: `left:${lienzo.px(mediaGoles)}%` }));
    lienzo.area.append(UI.el("div", { class: "lienzo-cruz-y", style: `top:${lienzo.py(-mediaGoles)}%` }));
    const ordenados = [...puntos].sort((a, b) => (b.ataque - b.defensa) - (a.ataque - a.defensa));
    const rotulados = new Set([...ordenados.slice(0, 3), ordenados[ordenados.length - 1]].map((p) => p.id));
    for (const p of puntos) {
      lienzo.punto(p.ataque, -p.defensa, rotulados.has(p.id) ? "fuerza destacado" : "fuerza", {
        titulo: p.nombre,
        sub: `${p.partidos} partidos en el modelo`,
        lineas: [
          ["azul", Formato.numero(p.ataque, 2), "goles a favor ante un rival medio"],
          ["clara", Formato.numero(p.defensa, 2), "goles en contra ante un rival medio"],
        ],
      });
      // Cerca del borde derecho el rótulo va a la izquierda del punto: no se corta
      if (rotulados.has(p.id)) lienzo.etiqueta(p.ataque, -p.defensa, p.nombre, lienzo.px(p.ataque) > 70 ? "izquierda" : "derecha");
    }
    const cuadrante = (texto, clase) => UI.el("span", { class: `cuadrante ${clase}` }, [texto]);
    // Solo los dos de arriba, fuera del area: los de abajo chocaban con los rótulos
    lienzo.area.append(cuadrante("marca y no encaja", "ne"), cuadrante("marca poco, encaja poco", "no"));
    return UI.el("div", {}, [
      lienzo.nodo,
      UI.el("div", { class: "ejes-fuerza" }, [
        UI.el("span", {}, ["→ goles a favor ante un rival medio"]),
        UI.el("span", {}, ["↑ encaja menos"]),
      ]),
    ]);
  },

  /* ---------- Partido a partido ----------
     Una barra por partido de la muestra, del mas viejo (izquierda) al mas
     reciente. En los totales del partido la barra se apila: abajo lo del
     equipo con su color, encima lo del rival en el mismo tono aclarado. Las
     que no pasan la linea se atenuan, y la linea va discontinua encima. */
  barrasPorPartido(serie, { letra = "a", nombre = "" } = {}) {
    const puntos = [...serie.puntos].reverse();
    const { metrica, linea } = serie;
    const valores = puntos.map((p) => p.valor ?? 0);
    const maximo = Math.max(metrica.binaria ? 3 : linea + 1, ...valores);
    const paso = maximo <= 5 ? 1 : maximo <= 12 ? 2 : maximo <= 25 ? 5 : 10;
    const techo = Math.ceil(maximo / paso) * paso;
    const lienzo = this.lienzo({ x: [0, Math.max(1, puntos.length)], y: [0, techo], alto: 190, clase: "lienzo-columnas lienzo-partidos" });
    const ticks = [];
    // La marca que cae pegada a la línea se calla: su etiqueta pisaría la de la línea.
    for (let t = 0; t <= techo; t += paso) {
      if (metrica.binaria || t === 0 || Math.abs(t - linea) > techo * 0.07) ticks.push(t);
    }
    lienzo.gridY(ticks);
    if (!metrica.binaria) {
      lienzo.area.append(UI.el("div", { class: "lienzo-referencia corte", style: `top:${lienzo.py(linea)}%` }, [
        UI.el("span", {}, [`+${Logica.textoLinea(linea)}`]),
      ]));
    }
    const ancho = 100 / Math.max(1, puntos.length);
    const muchas = puntos.length > 12;
    puntos.forEach((p, i) => {
      const f = p.fila;
      const columna = UI.el("div", {
        class: `grupo-columnas partido ${p.pasa === false ? "no-pasa" : ""}`.trim(),
        style: `left:${i * ancho}%;width:${ancho}%`,
      });
      const pila = UI.el("div", { class: "pila-partido" });
      if (p.valor === null) {
        pila.append(UI.el("span", { class: "barra-vacia" }, ["–"]));
      } else if (p.partes) {
        const [propio, rival] = p.partes;
        if (rival > 0) pila.append(UI.el("span", { class: `segmento-partido rival ${letra}`, style: `height:${(rival / techo) * 100}%` }));
        if (propio > 0) pila.append(UI.el("span", { class: `segmento-partido propio ${letra}`, style: `height:${(propio / techo) * 100}%` }));
      } else if (p.valor > 0) {
        pila.append(UI.el("span", { class: `segmento-partido propio ${letra}`, style: `height:${(p.valor / techo) * 100}%` }));
      }
      if (p.valor !== null) {
        pila.append(UI.el("span", { class: "valor-partido", style: `bottom:calc(${(p.valor / techo) * 100}% + 3px)` }, [
          p.partes && metrica.binaria ? `${p.partes[0]}-${p.partes[1]}` : String(p.valor),
        ]));
      }
      const sede = f.enCasa ? "en casa" : "fuera";
      const resultado = { W: "Victoria", D: "Empate", L: "Derrota" }[f.resultado] || "";
      const hit = UI.el("span", { class: "grupo-hit", tabindex: "0", role: "img", "aria-label": `${Formato.fechaLarga(f.fecha)} contra ${f.rival}: ${p.valor ?? "sin dato"}` });
      const dato = (valor) => Number.isFinite(valor) ? String(valor) : "–";
      UI.conectarTooltip(hit, {
        titulo: `${nombre} ${f.golesFavor}-${f.golesContra} ${f.rival}`,
        sub: `${Formato.fechaLarga(f.fecha)} · ${sede} · ${f.competicion || ""} · ${resultado}`,
        lineas: [
          [p.pasa ? "azul" : "vacia", p.valor === null ? "sin dato" : (metrica.binaria ? (p.pasa ? "Sí" : "No") : String(p.valor)),
            metrica.binaria ? "marcaron los dos" : `${metrica.unidad} · ${p.pasa ? "pasa" : "no pasa"} +${Logica.textoLinea(linea)}`],
          ["vacia", `${dato(f.cornersFavor)}-${dato(f.cornersContra)}`, "córners (propios-rival)"],
          ["vacia", `${dato(f.tirosPuerta)}/${dato(f.tiros)}`, "a puerta / tiros propios"],
          ["vacia", `${dato(f.tarjetas)}-${dato(f.tarjetasContra)}`, "tarjetas (propias-rival)"],
          ...(Number.isFinite(f.goles1t) ? [["vacia", `${f.goles1t}-${f.goles1tContra}`, "al descanso"]] : []),
        ],
      });
      const ocultarFecha = muchas && (puntos.length - 1 - i) % 2 !== 0;
      columna.append(pila, hit, UI.el("span", { class: `etiqueta-grupo ${ocultarFecha ? "oculta" : ""} ${(puntos.length - 1 - i) % 2 ? "alterna" : ""}`.replace(/\s+/g, " ").trim() }, [
        UI.el("span", {}, [Formato.fechaCorta(f.fecha)]),
        UI.el("small", {}, [`${f.enCasa ? "v" : "@"} ${Logica.abreviarEquipo(f.rival)}`]),
      ]));
      lienzo.area.append(columna);
    });
    return lienzo.nodo;
  },

  /** Envuelve un componente con pestañas para que se repinte solo: cambiar de
      pestaña no pasa por App.render, asi un <details> abierto sigue abierto. */
  autonomo(construir) {
    const contenedor = UI.el("div");
    const pintar = (seleccion) => contenedor.replaceChildren(construir({ seleccion, alCambiar: pintar }));
    pintar(null);
    return contenedor;
  },

  /* ---------- Calibracion ----------
     Lo que el modelo anuncia frente a lo que acierta, tramo a tramo, sobre
     partidos que no habia visto. La diagonal es la calibracion perfecta. */
  calibracion(familias, { seleccion = null, alCambiar = () => {} } = {}) {
    const lista = Object.entries(familias || {}).filter(([, f]) => f.curva?.length);
    if (!lista.length) return UI.el("p", { class: "nota" }, ["El modelo publicado todavía no trae calibración por mercado."]);
    const [clave, familia] = lista.find(([k]) => k === seleccion) || lista[0];
    const pestanas = UI.el("div", { class: "radar-pestanas", role: "tablist", "aria-label": "Mercado de la calibración" },
      lista.map(([k, f]) => {
        const boton = UI.el("button", { type: "button", role: "tab", class: k === clave ? "activa" : "", "aria-selected": String(k === clave) }, [f.nombre]);
        boton.addEventListener("click", () => { if (k !== clave) alCambiar(k); });
        return boton;
      }));
    const minimo = Math.max(0, Math.floor(Math.min(...familia.curva.map((p) => Math.min(p.anuncia, p.acierta))) / 10) * 10 - 10);
    const lienzo = this.lienzo({ x: [minimo, 100], y: [minimo, 100], alto: 240, clase: "lienzo-calibracion" });
    const ticks = [];
    for (let t = minimo; t <= 100; t += 10) ticks.push(t);
    lienzo.gridY(ticks, (v) => `${v}%`);
    lienzo.ejeX(ticks, (v) => `${v}%`);
    lienzo.linea([[minimo, minimo], [100, 100]], "trazo-base");
    lienzo.linea(familia.curva.map((p) => [p.anuncia, p.acierta]), "trazo-modelo");
    for (const p of familia.curva) {
      const desvio = p.acierta - p.anuncia;
      lienzo.punto(p.anuncia, p.acierta, "modelo", {
        titulo: `Anuncia ${this.pct(p.anuncia)}`,
        sub: `${familia.nombre} · ${p.n.toLocaleString("es-ES")} casos`,
        lineas: [["azul", this.pct(p.acierta), "acierto real"],
          ["vacia", `${desvio >= 0 ? "+" : "−"}${Formato.numero(Math.abs(desvio), 1)}`, "puntos frente a lo anunciado"]],
      });
    }
    const mejora = (f) => f.brierBase ? (1 - f.brier / f.brierBase) * 100 : null;
    const tabla = UI.tabla(
      ["Mercado", { texto: "Casos", num: true }, { texto: "Brier modelo", num: true }, { texto: "Brier liga", num: true }, { texto: "Mejora", num: true }, { texto: "Peor tramo", num: true }],
      lista.map(([, f]) => {
        const m = mejora(f);
        const peor = f.curva.reduce((max, p) => Math.max(max, Math.abs(p.acierta - p.anuncia)), 0);
        return UI.el("tr", {}, [
          UI.el("td", {}, [f.nombre]),
          UI.el("td", { class: "num" }, [f.n.toLocaleString("es-ES")]),
          UI.el("td", { class: "num" }, [Formato.numero(f.brier, 4)]),
          UI.el("td", { class: "num tenue" }, [Formato.numero(f.brierBase, 4)]),
          UI.el("td", { class: `num ${m >= 2 ? "sube" : m <= 0 ? "baja" : ""}`.trim() }, [m === null ? "–" : `${m >= 0 ? "+" : "−"}${Formato.numero(Math.abs(m), 1)}%`]),
          UI.el("td", { class: `num ${peor > 5 ? "baja" : ""}`.trim() }, [`±${Formato.numero(peor, 1)}`]),
        ]);
      }),
    );
    return UI.el("div", { class: "calibracion-panel" }, [
      pestanas,
      UI.el("div", { class: "explorador-cabecera" }, [
        UI.el("strong", {}, [`${familia.nombre}: anuncia frente a acierta`]),
        this.leyenda([["azul", "Modelo"], ["gris", "Calibración perfecta"]]),
      ]),
      lienzo.nodo,
      UI.el("p", { class: "nota" }, ["Cada punto agrupa las predicciones de un tramo de 10 puntos, hechas antes de cada partido con lo que se sabía hasta entonces. Si cae sobre la diagonal, el porcentaje que ves es de fiar."]),
      tabla,
      UI.el("p", { class: "nota" }, ["Brier: error cuadrático medio de la probabilidad (0 es perfecto, 0,25 es lanzar una moneda). «Brier liga» es el de predecir siempre lo que pasa entre dos equipos medios de esa competición: la mejora es lo que aportan los equipos concretos."]),
    ]);
  },
};
