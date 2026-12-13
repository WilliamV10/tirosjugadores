"use strict";

/* ============================================================
   Modelo — ratings multiplicativos de ataque y defensa

   Sustituye a las medias sobre los ultimos N partidos. Un promedio de
   10 encuentros tiene tanto ruido que la pendiente de calibracion medida
   sobre datos/ era 0,355: de cada punto de diferencia que el modelo
   señalaba entre dos partidos, dos tercios eran ruido de la muestra.

   Aqui cada equipo lleva dos numeros en escala logaritmica — ataque y
   defensa — que se corrigen despues de cada partido con el error de la
   prediccion. La forma multiplicativa

       lambda = base_de_la_liga x ataque_propio x defensa_rival x campo

   resuelve sola dos problemas que la media aritmetica no puede: normaliza
   por el nivel de gol de cada competicion (arg.1 promedia 2,02 goles por
   partido, ned.cup 3,65) y conecta ligas distintas a traves de los
   partidos continentales, copas y amistosos que ya estan en datos/.

   Es un modulo puro: no toca red ni DOM. El estado se construye una vez
   recorriendo el historico (bd/generar-modelo.js) y se publica en
   datos/modelo.json; el navegador solo lo hidrata.
   ============================================================ */
const Modelo = {
  /* Parametros ajustados con bd/backtest.js sobre los 33.188 partidos
     jugados de datos/. Cambiarlos sin volver a pasar el backtest es
     exactamente el error que este modulo viene a corregir. */
  PARAMETROS: {
    k: 0.042,            // ritmo de aprendizaje de los goles
    // Los corners promedian 4,7 por equipo frente a 1,35 goles, asi que el
    // mismo ritmo de aprendizaje los haria oscilar tres veces mas. Se escala
    // a la inversa de su nivel.
    kCorners: 0.006,
    regresion: 0.0025,   // cada partido tira un poco del rating hacia la media
    credibilidad: 10,    // partidos para que un rating pese la mitad
    tope: 0.9,           // recorte del ajuste por partido, contra goleadas atipicas
    mezclaTiros: 0.50,   // cuanto pesan los tiros a puerta frente a los goles
    priorLiga: 300,      // partidos equivalentes de prior en las medias de liga
    minimoCorners: 60,   // por debajo, la liga no tiene cobertura suficiente
    // Los ratings aciertan MUY bien la diferencia entre los dos equipos — que
    // es lo que decide el 1X2 — pero exageran el total del partido. Se encoge
    // la suma hacia la linea base de la competicion conservando la proporcion,
    // de modo que el 1X2 no se toca y las lineas de goles quedan calibradas.
    encogimientoTotal: 0.55,
    encogimientoTotalCorners: 0.30,
    // Los tiros a puerta se comportan como los corners: nivel parecido (4,2 por
    // equipo) y misma necesidad de aprender despacio.
    kTiros: 0.006,
    encogimientoTotalTiros: 0.30,
    // Tarjetas (amarillas + rojas de cada equipo). Llegan de las incidencias
    // del marcador desde septiembre de 2026. Nivel parecido a los goles (2,3
    // por equipo) pero mucho mas ruido de arbitro, que el modelo no ve: se
    // aprende despacio y se encoge mas el total.
    kTarjetas: 0.010,
    encogimientoTotalTarjetas: 0.85, // medido con bd/barrer-tarjetas.js
    // Cuotas de la casa (js/mercado.js). Cuánto pesa la casa en el dominio
    // (quién es mejor: 1X2) y en el total de goles, cuánto de lo que la casa
    // mueve el dominio se arrastra a córners y tiros a puerta, y cuánto pesa
    // la expectativa de la casa al aprender los ratings. Medidos con
    // bd/barrer-mercado.js; 0 desactiva cada pieza.
    pesoMercadoDominio: 0.9,
    pesoMercadoTotal: 0.9,
    arrastreCorners: 0.3,
    arrastreTiros: 0.8,
    mezclaMercado: 0.6,
  },

  /* ---------- Estado ---------- */

  nuevo() {
    return {
      equipos: new Map(),
      ligas: new Map(),
      global: {
        golesSuma: 0, golesN: 0, cornersSuma: 0, cornersN: 0,
        tirosPuertaSuma: 0, tirosPuertaN: 0,
        sedeLocal: 0, sedeVisitante: 0, sedeN: 0, sedeCornersLocal: 0, sedeCornersVisitante: 0, sedeCornersN: 0, sedeTirosLocal: 0, sedeTirosVisitante: 0, sedeTirosN: 0,
        partidos: 0, over25: 0, ambos: 0, partidosCorners: 0, over95: 0,
        partidosTiros: 0,
        tarjetasSuma: 0, tarjetasN: 0, sedeTarjetasLocal: 0, sedeTarjetasVisitante: 0, sedeTarjetasN: 0,
        partidosTarjetas: 0, over45Tarjetas: 0,
        golesPrimeraSuma: 0, golesPrimeraTotal: 0,
        tarjetasSuma: 0, tarjetasN: 0, sedeTarjetasLocal: 0, sedeTarjetasVisitante: 0, sedeTarjetasN: 0,
        partidosTarjetas: 0, over45Tarjetas: 0,
        golesPrimeraSuma: 0, golesPrimeraTotal: 0,
      },
    };
  },

  _equipo(estado, id) {
    const clave = String(id);
    if (!estado.equipos.has(clave)) {
      estado.equipos.set(clave, {
        atk: 0, def: 0, corAtk: 0, corDef: 0, tpAtk: 0, tpDef: 0,
        tarAtk: 0, tarDef: 0,
        pj: 0, pjCorners: 0, pjTiros: 0, pjTarjetas: 0,
      });
    }
    return estado.equipos.get(clave);
  },

  _liga(estado, slug) {
    const clave = String(slug || "");
    if (!estado.ligas.has(clave)) {
      estado.ligas.set(clave, {
        golesSuma: 0, golesN: 0, cornersSuma: 0, cornersN: 0,
        tirosPuertaSuma: 0, tirosPuertaN: 0,
        sedeLocal: 0, sedeVisitante: 0, sedeN: 0, sedeCornersLocal: 0, sedeCornersVisitante: 0, sedeCornersN: 0, sedeTirosLocal: 0, sedeTirosVisitante: 0, sedeTirosN: 0,
        partidos: 0, over25: 0, ambos: 0, partidosCorners: 0, over95: 0,
        partidosTiros: 0,
      });
    }
    return estado.ligas.get(clave);
  },

  /* ---------- Lineas base ---------- */

  /** Goles por equipo y partido en una competicion, con prior hacia la media
      global: una copa con 40 partidos no puede fijar su propia escala. */
  baseGoles(estado, slug) {
    const g = estado.global;
    const global = g.golesN ? g.golesSuma / g.golesN : 1.35;
    const liga = estado.ligas.get(String(slug || ""));
    if (!liga || !liga.golesN) return global;
    const prior = this.PARAMETROS.priorLiga;
    return (liga.golesSuma + global * prior) / (liga.golesN + prior);
  },

  baseCorners(estado, slug) {
    const g = estado.global;
    const global = g.cornersN ? g.cornersSuma / g.cornersN : 4.7;
    const liga = estado.ligas.get(String(slug || ""));
    if (!liga || liga.cornersN < this.PARAMETROS.minimoCorners) return global;
    const prior = this.PARAMETROS.priorLiga;
    return (liga.cornersSuma + global * prior) / (liga.cornersN + prior);
  },

  baseTirosPuerta(estado, slug) {
    const g = estado.global;
    const global = g.tirosPuertaN ? g.tirosPuertaSuma / g.tirosPuertaN : 4.2;
    const liga = estado.ligas.get(String(slug || ""));
    if (!liga || liga.tirosPuertaN < this.PARAMETROS.minimoCorners) return global;
    const prior = this.PARAMETROS.priorLiga;
    return (liga.tirosPuertaSuma + global * prior) / (liga.tirosPuertaN + prior);
  },

  /** Tarjetas por equipo y partido. Mismo prior que los corners: una liga con
      pocas incidencias descargadas no fija su propia escala. */
  baseTarjetas(estado, slug) {
    const g = estado.global;
    const global = g.tarjetasN ? g.tarjetasSuma / g.tarjetasN : 2.3;
    const liga = estado.ligas.get(String(slug || ""));
    if (!liga || !(liga.tarjetasN >= this.PARAMETROS.minimoCorners)) return global;
    const prior = this.PARAMETROS.priorLiga;
    return (liga.tarjetasSuma + global * prior) / (liga.tarjetasN + prior);
  },

  /** Fraccion de los goles que caen en la primera parte (0,43 en datos/).
      Con prior hacia la global: el reparto por mitad varia poco entre ligas y
      una copa con 30 partidos no deberia moverlo. */
  fraccionPrimeraParte(estado, slug) {
    const g = estado.global;
    const global = g.golesPrimeraTotal ? g.golesPrimeraSuma / g.golesPrimeraTotal : 0.44;
    const liga = estado.ligas.get(String(slug || ""));
    if (!liga || !liga.golesPrimeraTotal) return global;
    const prior = this.PARAMETROS.priorLiga * 2;
    return (liga.golesPrimeraSuma + global * prior) / (liga.golesPrimeraTotal + prior);
  },

  /** Ventaja de campo en escala logaritmica. Se estima sobre todo el historico
      y se ajusta por competicion, porque en las copas nacionales el local suele
      ser el equipo pequeño: en esp.copa_del_rey solo el 27 % de los partidos los
      gana quien juega en casa. */
  ventajaCampo(estado, slug, metrica = "") {
    const local = `sede${metrica}Local`;
    const visita = `sede${metrica}Visitante`;
    const cuenta = `sede${metrica}N`;
    // En tarjetas la "ventaja" es negativa: el local ve menos que el visitante.
    const defecto = { "": 0.126, Corners: 0.112, Tiros: 0.112, Tarjetas: -0.06 }[metrica] ?? 0.126;
    // Cociente de las SUMAS, no media de los cocientes: promediar logaritmos
    // partido a partido subestima la ventaja real (desigualdad de Jensen), y
    // el escenario neutral se quedaba corto en el reparto local/visitante.
    const estimar = (fuente) => {
      if (!fuente || fuente[cuenta] < 200 || !fuente[visita]) return null;
      return Math.log(fuente[local] / fuente[visita]) / 2;
    };
    const global = estimar(estado.global) ?? defecto;
    const liga = estado.ligas.get(String(slug || ""));
    const propia = liga && liga[cuenta] ? Math.log((liga[local] + 1) / (liga[visita] + 1)) / 2 : null;
    if (propia === null) return global;
    const prior = this.PARAMETROS.priorLiga;
    return (propia * liga[cuenta] + global * prior) / (liga[cuenta] + prior);
  },

  /** Frecuencia historica de un mercado en la competicion. Es la vara con la
      que se mide si una proyeccion aporta algo: un 60 % de mas de 2,5 goles en
      una liga que ya promedia el 60 % no es una señal, es la media. */
  tasaBase(estado, slug, mercado) {
    const g = estado.global;
    const liga = estado.ligas.get(String(slug || ""));
    const prior = this.PARAMETROS.priorLiga;
    const mezclar = (sumaLiga, nLiga, sumaGlobal, nGlobal, defecto) => {
      const global = nGlobal ? sumaGlobal / nGlobal : defecto;
      if (!nLiga) return global * 100;
      return ((sumaLiga + global * prior) / (nLiga + prior)) * 100;
    };
    if (mercado === "corners") {
      return mezclar(liga?.over95 ?? 0, liga?.partidosCorners ?? 0, g.over95, g.partidosCorners, 0.475);
    }
    if (mercado === "tarjetas") {
      return mezclar(liga?.over45Tarjetas ?? 0, liga?.partidosTarjetas ?? 0, g.over45Tarjetas, g.partidosTarjetas, 0.48);
    }
    if (mercado === "ambos") {
      return mezclar(liga?.ambos ?? 0, liga?.partidos ?? 0, g.ambos, g.partidos, 0.516);
    }
    return mezclar(liga?.over25 ?? 0, liga?.partidos ?? 0, g.over25, g.partidos, 0.512);
  },

  /** Un equipo pesa segun lo que se sabe de el: con 0 partidos vale la media de
      su liga, y se va separando conforme hay evidencia. Es el mismo encogimiento
      del paso 1, pero expresado por equipo en vez de por proyeccion. */
  credibilidad(estado, id, clave = "pj") {
    const equipo = estado.equipos.get(String(id));
    const n = equipo ? equipo[clave] : 0;
    return n / (n + this.PARAMETROS.credibilidad);
  },

  /** Goles que un equipo marcaria y encajaria contra un rival medio de la
      competicion, en campo neutral. Es la lectura directa de sus ratings, ya
      encogidos por credibilidad, en la escala que entiende cualquiera. */
  fuerzaEquipo(estado, id, slug) {
    const equipo = estado?.equipos.get(String(id));
    if (!equipo) return null;
    const base = this.baseGoles(estado, slug);
    const cred = this.credibilidad(estado, id);
    return {
      ataque: base * Math.exp(equipo.atk * cred),
      defensa: base * Math.exp(equipo.def * cred),
      partidos: equipo.pj,
      mediaLiga: base,
    };
  },

  /* ---------- Prediccion ---------- */

  /** Encoge la SUMA de dos tasas hacia su linea base conservando la proporcion
      entre ellas. Los ratings estiman muy bien quien es mejor y peor el ritmo
      total del partido; esto corrige lo segundo sin tocar lo primero. */
  _calibrarTotal(a, b, base, k) {
    const total = a + b;
    if (!total) return { a, b };
    const escala = (base + (total - base) * k) / total;
    return { a: Math.max(0.05, a * escala), b: Math.max(0.05, b * escala) };
  },

  /** Goles y corners esperados de cada lado. Devuelve null si no conoce a
      ninguno de los dos equipos: es preferible callar a inventar. */
  proyectar(estado, { ligaSlug, idLocal, idVisitante, calibrar = true, cuotas = null } = {}) {
    if (!estado || !idLocal || !idVisitante) return null;
    const local = estado.equipos.get(String(idLocal));
    const visitante = estado.equipos.get(String(idVisitante));
    if (!local || !visitante) return null;

    const baseGoles = this.baseGoles(estado, ligaSlug);
    const campo = this.ventajaCampo(estado, ligaSlug);
    const credL = this.credibilidad(estado, idLocal);
    const credV = this.credibilidad(estado, idVisitante);

    // El entrenamiento pide la expectativa CRUDA (calibrar: false): si se
    // corrigiera tambien ahi, los ratings aprenderian contra su propia
    // correccion y derivarian sin parar.
    const ajustar = (a, b, base, k) => calibrar ? this._calibrarTotal(a, b, base, k) : { a, b };

    let goles = ajustar(
      baseGoles * Math.exp(local.atk * credL + visitante.def * credV + campo),
      baseGoles * Math.exp(visitante.atk * credV + local.def * credL - campo),
      baseGoles * 2,
      this.PARAMETROS.encogimientoTotal,
    );

    const baseCorners = this.baseCorners(estado, ligaSlug);
    const credCorL = this.credibilidad(estado, idLocal, "pjCorners");
    const credCorV = this.credibilidad(estado, idVisitante, "pjCorners");
    const hayCorners = local.pjCorners >= 3 && visitante.pjCorners >= 3;
    // El local saca un 25 % mas de corners que el visitante (5,18 frente a 4,14
    // en datos/). Sin este termino el total salia bien pero el reparto no, y los
    // mercados por equipo lo delataban.
    const campoCorners = this.ventajaCampo(estado, ligaSlug, "Corners");
    const corners = hayCorners ? ajustar(
      baseCorners * Math.exp(local.corAtk * credCorL + visitante.corDef * credCorV + campoCorners),
      baseCorners * Math.exp(visitante.corAtk * credCorV + local.corDef * credCorL - campoCorners),
      baseCorners * 2,
      this.PARAMETROS.encogimientoTotalCorners,
    ) : null;

    const baseTiros = this.baseTirosPuerta(estado, ligaSlug);
    const credTpL = this.credibilidad(estado, idLocal, "pjTiros");
    const credTpV = this.credibilidad(estado, idVisitante, "pjTiros");
    const hayTiros = local.pjTiros >= 3 && visitante.pjTiros >= 3;
    // Mismo 25 % de ventaja local en los remates entre los tres palos.
    const campoTiros = this.ventajaCampo(estado, ligaSlug, "Tiros");
    const tiros = hayTiros ? ajustar(
      baseTiros * Math.exp(local.tpAtk * credTpL + visitante.tpDef * credTpV + campoTiros),
      baseTiros * Math.exp(visitante.tpAtk * credTpV + local.tpDef * credTpL - campoTiros),
      baseTiros * 2,
      this.PARAMETROS.encogimientoTotalTiros,
    ) : null;

    const baseTarjetas = this.baseTarjetas(estado, ligaSlug);
    const credTaL = this.credibilidad(estado, idLocal, "pjTarjetas");
    const credTaV = this.credibilidad(estado, idVisitante, "pjTarjetas");
    const hayTarjetas = (local.pjTarjetas || 0) >= 3 && (visitante.pjTarjetas || 0) >= 3;
    const campoTarjetas = this.ventajaCampo(estado, ligaSlug, "Tarjetas");
    // tarAtk = tarjetas que ve el propio equipo; tarDef = las que provoca en el
    // rival (un equipo que regatea mucho saca amarillas al contrario).
    const tarjetas = hayTarjetas ? ajustar(
      baseTarjetas * Math.exp((local.tarAtk || 0) * credTaL + (visitante.tarDef || 0) * credTaV + campoTarjetas),
      baseTarjetas * Math.exp((visitante.tarAtk || 0) * credTaV + (local.tarDef || 0) * credTaL - campoTarjetas),
      baseTarjetas * 2,
      this.PARAMETROS.encogimientoTotalTarjetas,
    ) : null;

    // Con cuotas, la casa corrige el dominio y el total de goles; córners y
    // tiros se llevan la parte del dominio que se arrastre (su total no se
    // toca: la casa no publica esas líneas).
    const golesModelo = { a: goles.a, b: goles.b };
    let mercado = null;
    let cornersFinal = corners;
    let tirosFinal = tiros;
    if (calibrar && cuotas && typeof Mercado !== "undefined") {
      const P = this.PARAMETROS;
      const lectura = Mercado.lectura(cuotas, goles.a + goles.b);
      const mezcla = Mercado.mezclar(goles.a, goles.b, lectura, {
        pesoDominio: P.pesoMercadoDominio, pesoTotal: P.pesoMercadoTotal,
      });
      if (mezcla) {
        goles = { a: mezcla.golesLocal, b: mezcla.golesVisitante };
        const arrastrar = (par, beta) => {
          if (!par || !beta) return par;
          const total = par.a + par.b;
          const dominio = Math.log(par.a / par.b) + beta * mezcla.desplazamientoDominio;
          const a = total / (1 + Math.exp(-dominio));
          return { a, b: total - a };
        };
        cornersFinal = arrastrar(corners, P.arrastreCorners);
        tirosFinal = arrastrar(tiros, P.arrastreTiros);
        mercado = {
          x12: lectura.x12, mas: lectura.mas, linea: lectura.linea, cuotas: lectura.cuotas,
          totalCasa: lectura.total, margen1x2: lectura.margen1x2,
          golesModeloLocal: golesModelo.a, golesModeloVisitante: golesModelo.b,
        };
      }
    }

    return {
      golesLocal: goles.a, golesVisitante: goles.b,
      mercado,
      tarjetasLocal: tarjetas ? tarjetas.a : null,
      tarjetasVisitante: tarjetas ? tarjetas.b : null,
      baseTarjetas: baseTarjetas * 2,
      fraccionPrimeraParte: this.fraccionPrimeraParte(estado, ligaSlug),
      cornersLocal: cornersFinal ? cornersFinal.a : null,
      cornersVisitante: cornersFinal ? cornersFinal.b : null,
      tirosPuertaLocal: tirosFinal ? tirosFinal.a : null,
      tirosPuertaVisitante: tirosFinal ? tirosFinal.b : null,
      credibilidad: Math.min(credL, credV),
      partidosLocal: local.pj,
      partidosVisitante: visitante.pj,
      baseGoles: baseGoles * 2,
      baseCorners: baseCorners * 2,
      baseTirosPuerta: baseTiros * 2,
      ventajaCampo: campo,
      origen: "ratings",
    };
  },

  /** Las tasas de un partido entre dos equipos medios de esa competicion.
      Es la vara con la que se mide si una proyeccion aporta algo: la ventaja
      de un mercado es lo que se separa de este escenario neutral. Sirve para
      cualquier linea sin tener que guardar su frecuencia historica una a una. */
  neutro(estado, ligaSlug) {
    if (!estado) return null;
    const goles = this.baseGoles(estado, ligaSlug);
    const corners = this.baseCorners(estado, ligaSlug);
    const tiros = this.baseTirosPuerta(estado, ligaSlug);
    const campo = this.ventajaCampo(estado, ligaSlug);
    const campoCorners = this.ventajaCampo(estado, ligaSlug, "Corners");
    const campoTiros = this.ventajaCampo(estado, ligaSlug, "Tiros");
    const tarjetas = this.baseTarjetas(estado, ligaSlug);
    const campoTarjetas = this.ventajaCampo(estado, ligaSlug, "Tarjetas");
    return {
      golesLocal: goles * Math.exp(campo), golesVisitante: goles * Math.exp(-campo),
      tarjetasLocal: tarjetas * Math.exp(campoTarjetas), tarjetasVisitante: tarjetas * Math.exp(-campoTarjetas),
      fraccionPrimeraParte: this.fraccionPrimeraParte(estado, ligaSlug),
      cornersLocal: corners * Math.exp(campoCorners), cornersVisitante: corners * Math.exp(-campoCorners),
      tirosPuertaLocal: tiros * Math.exp(campoTiros), tirosPuertaVisitante: tiros * Math.exp(-campoTiros),
    };
  },

  /* ---------- Entrenamiento ---------- */

  /** Incorpora un partido ya jugado. Se llama en orden cronologico: primero se
      predice con el estado actual y despues se corrige, de modo que el backtest
      que recorre el historico nunca ve el futuro.

      `partido` necesita ligaSlug, los dos ids y los dos marcadores; corners y
      tiros a puerta son opcionales y se ignoran cuando la fuente no los trae. */
  observar(estado, partido) {
    const { ligaSlug, idLocal, idVisitante, golesLocal, golesVisitante } = partido;
    if (!idLocal || !idVisitante) return;
    if (!Number.isFinite(golesLocal) || !Number.isFinite(golesVisitante)) return;

    const { k, kCorners, kTiros, regresion, tope, mezclaTiros } = this.PARAMETROS;
    const local = this._equipo(estado, idLocal);
    const visitante = this._equipo(estado, idVisitante);
    const liga = this._liga(estado, ligaSlug);
    const global = estado.global;

    /* --- goles --- */
    const proyeccion = this.proyectar(estado, { ligaSlug, idLocal, idVisitante, calibrar: false });
    const esperadoLocal = proyeccion ? proyeccion.golesLocal : this.baseGoles(estado, ligaSlug);
    const esperadoVisitante = proyeccion ? proyeccion.golesVisitante : this.baseGoles(estado, ligaSlug);

    // Los tiros a puerta predicen los goles del siguiente partido algo mejor
    // que los propios goles (0,200 frente a 0,194 de correlacion en datos/), y
    // la mezcla de ambos mejora a las dos por separado. Se convierten a escala
    // de gol con la tasa de conversion global antes de mezclarlos.
    const conversion = global.tirosPuertaN && global.tirosPuertaSuma
      ? (global.golesSuma / global.golesN) / (global.tirosPuertaSuma / global.tirosPuertaN)
      : 0.30;
    const objetivo = (goles, tirosPuerta) => Number.isFinite(tirosPuerta)
      ? goles * (1 - mezclaTiros) + tirosPuerta * conversion * mezclaTiros
      : goles;

    // Lo que la casa esperaba de cada equipo antes del partido es una
    // observacion mucho menos ruidosa que el marcador. Con cuotas, el objetivo
    // del aprendizaje se mezcla con ella: los ratings aprenden mas deprisa y
    // sirven tambien para los partidos que no tienen cuotas.
    const { mezclaMercado } = this.PARAMETROS;
    let casa = null;
    if (mezclaMercado > 0 && partido.cuotas && proyeccion && typeof Mercado !== "undefined") {
      const lectura = Mercado.lectura(partido.cuotas, esperadoLocal + esperadoVisitante);
      const mezcla = lectura && Mercado.mezclar(esperadoLocal, esperadoVisitante, lectura, { pesoDominio: 1, pesoTotal: 1 });
      if (mezcla) casa = mezcla;
    }
    const conCasa = (valor, esperadoCasa) => casa ? valor * (1 - mezclaMercado) + esperadoCasa * mezclaMercado : valor;

    const errorLocal = Math.max(-tope, Math.min(tope, k * (conCasa(objetivo(golesLocal, partido.tirosPuertaLocal), casa?.golesLocal) - esperadoLocal)));
    const errorVisitante = Math.max(-tope, Math.min(tope, k * (conCasa(objetivo(golesVisitante, partido.tirosPuertaVisitante), casa?.golesVisitante) - esperadoVisitante)));

    local.atk = local.atk * (1 - regresion) + errorLocal;
    visitante.def = visitante.def * (1 - regresion) + errorLocal;
    visitante.atk = visitante.atk * (1 - regresion) + errorVisitante;
    local.def = local.def * (1 - regresion) + errorVisitante;
    local.pj++; visitante.pj++;

    /* --- corners --- */
    const { cornersLocal, cornersVisitante } = partido;
    if (Number.isFinite(cornersLocal) && Number.isFinite(cornersVisitante)) {
      const baseCorners = this.baseCorners(estado, ligaSlug);
      const esperadoCorL = proyeccion?.cornersLocal ?? baseCorners;
      const esperadoCorV = proyeccion?.cornersVisitante ?? baseCorners;
      const errorCorL = Math.max(-tope, Math.min(tope, kCorners * (cornersLocal - esperadoCorL)));
      const errorCorV = Math.max(-tope, Math.min(tope, kCorners * (cornersVisitante - esperadoCorV)));
      local.corAtk = local.corAtk * (1 - regresion) + errorCorL;
      visitante.corDef = visitante.corDef * (1 - regresion) + errorCorL;
      visitante.corAtk = visitante.corAtk * (1 - regresion) + errorCorV;
      local.corDef = local.corDef * (1 - regresion) + errorCorV;
      local.pjCorners++; visitante.pjCorners++;

      const totalCorners = cornersLocal + cornersVisitante;
      liga.cornersSuma += totalCorners; liga.cornersN += 2;
      global.cornersSuma += totalCorners; global.cornersN += 2;
      liga.partidosCorners++; global.partidosCorners++;
      if (totalCorners > 9.5) { liga.over95++; global.over95++; }
      liga.sedeCornersLocal += cornersLocal; liga.sedeCornersVisitante += cornersVisitante; liga.sedeCornersN++;
      global.sedeCornersLocal += cornersLocal; global.sedeCornersVisitante += cornersVisitante; global.sedeCornersN++;
    }

    /* --- tiros a puerta --- */
    const tpLocal = partido.tirosPuertaLocal;
    const tpVisitante = partido.tirosPuertaVisitante;
    if (Number.isFinite(tpLocal) && Number.isFinite(tpVisitante)) {
      const baseTiros = this.baseTirosPuerta(estado, ligaSlug);
      const esperadoL = proyeccion?.tirosPuertaLocal ?? baseTiros;
      const esperadoV = proyeccion?.tirosPuertaVisitante ?? baseTiros;
      const errorL = Math.max(-tope, Math.min(tope, kTiros * (tpLocal - esperadoL)));
      const errorV = Math.max(-tope, Math.min(tope, kTiros * (tpVisitante - esperadoV)));
      local.tpAtk = local.tpAtk * (1 - regresion) + errorL;
      visitante.tpDef = visitante.tpDef * (1 - regresion) + errorL;
      visitante.tpAtk = visitante.tpAtk * (1 - regresion) + errorV;
      local.tpDef = local.tpDef * (1 - regresion) + errorV;
      local.pjTiros++; visitante.pjTiros++;

      liga.tirosPuertaSuma += tpLocal + tpVisitante; liga.tirosPuertaN += 2;
      liga.partidosTiros++; global.partidosTiros++;
      liga.sedeTirosLocal += tpLocal; liga.sedeTirosVisitante += tpVisitante; liga.sedeTirosN++;
      global.sedeTirosLocal += tpLocal; global.sedeTirosVisitante += tpVisitante; global.sedeTirosN++;
    }

    /* --- tarjetas --- */
    const taLocal = partido.tarjetasLocal;
    const taVisitante = partido.tarjetasVisitante;
    if (Number.isFinite(taLocal) && Number.isFinite(taVisitante)) {
      const { kTarjetas } = this.PARAMETROS;
      const baseTarjetas = this.baseTarjetas(estado, ligaSlug);
      const esperadoL = proyeccion?.tarjetasLocal ?? baseTarjetas;
      const esperadoV = proyeccion?.tarjetasVisitante ?? baseTarjetas;
      const errorL = Math.max(-tope, Math.min(tope, kTarjetas * (taLocal - esperadoL)));
      const errorV = Math.max(-tope, Math.min(tope, kTarjetas * (taVisitante - esperadoV)));
      local.tarAtk = (local.tarAtk || 0) * (1 - regresion) + errorL;
      visitante.tarDef = (visitante.tarDef || 0) * (1 - regresion) + errorL;
      visitante.tarAtk = (visitante.tarAtk || 0) * (1 - regresion) + errorV;
      local.tarDef = (local.tarDef || 0) * (1 - regresion) + errorV;
      local.pjTarjetas = (local.pjTarjetas || 0) + 1;
      visitante.pjTarjetas = (visitante.pjTarjetas || 0) + 1;

      const total = taLocal + taVisitante;
      for (const destino of [liga, global]) {
        destino.tarjetasSuma = (destino.tarjetasSuma || 0) + total;
        destino.tarjetasN = (destino.tarjetasN || 0) + 2;
        destino.sedeTarjetasLocal = (destino.sedeTarjetasLocal || 0) + taLocal;
        destino.sedeTarjetasVisitante = (destino.sedeTarjetasVisitante || 0) + taVisitante;
        destino.sedeTarjetasN = (destino.sedeTarjetasN || 0) + 1;
        destino.partidosTarjetas = (destino.partidosTarjetas || 0) + 1;
        if (total > 4.5) destino.over45Tarjetas = (destino.over45Tarjetas || 0) + 1;
      }
    }

    /* --- goles por mitad --- */
    if (Number.isFinite(partido.golesPrimeraLocal) && Number.isFinite(partido.golesPrimeraVisitante)) {
      for (const destino of [liga, global]) {
        destino.golesPrimeraSuma = (destino.golesPrimeraSuma || 0)
          + partido.golesPrimeraLocal + partido.golesPrimeraVisitante;
        destino.golesPrimeraTotal = (destino.golesPrimeraTotal || 0) + golesLocal + golesVisitante;
      }
    }

    /* --- acumuladores de liga y globales --- */
    const totalGoles = golesLocal + golesVisitante;
    liga.golesSuma += totalGoles; liga.golesN += 2;
    global.golesSuma += totalGoles; global.golesN += 2;
    liga.sedeLocal += golesLocal; liga.sedeVisitante += golesVisitante; liga.sedeN++;
    global.sedeLocal += golesLocal; global.sedeVisitante += golesVisitante; global.sedeN++;
    liga.partidos++; global.partidos++;
    if (totalGoles > 2.5) { liga.over25++; global.over25++; }
    if (golesLocal > 0 && golesVisitante > 0) { liga.ambos++; global.ambos++; }

    for (const tirosPuerta of [partido.tirosPuertaLocal, partido.tirosPuertaVisitante]) {
      if (Number.isFinite(tirosPuerta)) { global.tirosPuertaSuma += tirosPuerta; global.tirosPuertaN++; }
    }
  },

  /* ---------- Serializacion ----------
     El estado se genera una vez con bd/generar-modelo.js y viaja como JSON:
     unos 2.000 equipos con cuatro numeros cada uno pesan menos que un escudo. */

  serializar(estado, extra = {}) {
    const redondear = (valor) => Number(valor.toFixed(5));
    return {
      version: 4,
      ...extra,
      parametros: this.PARAMETROS,
      global: estado.global,
      ligas: Object.fromEntries(estado.ligas),
      equipos: Object.fromEntries([...estado.equipos].map(([id, e]) => [id, [
        redondear(e.atk), redondear(e.def), redondear(e.corAtk), redondear(e.corDef),
        redondear(e.tpAtk), redondear(e.tpDef), e.pj, e.pjCorners, e.pjTiros,
        redondear(e.tarAtk || 0), redondear(e.tarDef || 0), e.pjTarjetas || 0,
      ]])),
    };
  },

  hidratar(json) {
    if (!json || !json.equipos) return null;
    const estado = this.nuevo();
    estado.global = json.global || estado.global;
    for (const [slug, liga] of Object.entries(json.ligas || {})) estado.ligas.set(slug, liga);
    for (const [id, v] of Object.entries(json.equipos)) {
      estado.equipos.set(id, {
        atk: v[0], def: v[1], corAtk: v[2], corDef: v[3], tpAtk: v[4], tpDef: v[5],
        pj: v[6], pjCorners: v[7], pjTiros: v[8],
        tarAtk: v[9] ?? 0, tarDef: v[10] ?? 0, pjTarjetas: v[11] ?? 0,
      });
    }
    estado.calibracion = json.calibracion || null;
    estado.rachas = json.rachas || null;
    estado.generadoEn = json.generadoEn || null;
    return estado;
  },
};

if (typeof module !== "undefined" && module.exports) module.exports = { Modelo };
