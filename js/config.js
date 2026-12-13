"use strict";

/* ============================================================
   Configuracion — URLs, competiciones y alias
   Se carga primero: el resto de modulos lee de aqui.
   ============================================================ */
const CONFIG = {
  buscadorBase: "https://site.web.api.espn.com",
  // No site.api.espn.com: desde septiembre de 2026 ese host devuelve 403 a
  // cualquier User-Agent de navegador (comprobado también en la app Android),
  // y el navegador no deja cambiarlo. site.web.api.espn.com sirve las mismas
  // rutas —agenda, marcador, calendario y resumen— con CORS abierto.
  sitioBase: "https://site.web.api.espn.com",

  // Cuanto vale una respuesta guardada antes de volver a pedirla
  cacheMinutos: 30,

  // Grupos de meses del marcador: 4 meses cada tramo, hasta 3 tramos
  ventana: {
    meses: 4,
    tramosMaximos: 3,
    // Reserva amplia para filtrar hasta 20 partidos de local o visitante
    // sin volver a consultar ESPN al cambiar los controles.
    precargaEquipos: 60,
  },

  // Competiciones de seleccion: ESPN no las lista en los filtros del club
  ligasSeleccion: [
    "fifa.world", "fifa.friendly", "uefa.euro", "uefa.nations",
    "conmebol.america", "concacaf.gold",
    "fifa.worldq.uefa", "fifa.worldq.conmebol", "fifa.worldq.concacaf",
  ],

  // Competiciones continentales por confederacion, para no pedir Champions a
  // un equipo mexicano ni Concachampions a uno español
  ligasContinentales: {
    uefa: ["uefa.champions", "uefa.europa", "uefa.europa.conf", "uefa.super_cup"],
    // OJO: la Leagues Cup lleva punto, no guion bajo. Con "leagues_cup" ESPN
    // responde 400 y los partidos de esa competición no aparecían.
    concacaf: ["concacaf.champions", "concacaf.leagues.cup"],
    conmebol: ["conmebol.libertadores", "conmebol.sudamericana"],
  },

  // A que confederacion pertenece cada pais (prefijo de la liga)
  confederacionPorPais: {
    esp: "uefa", eng: "uefa", ita: "uefa", ger: "uefa", fra: "uefa",
    por: "uefa", ned: "uefa", sco: "uefa", bel: "uefa", tur: "uefa",
    mex: "concacaf", usa: "concacaf",
    arg: "conmebol", bra: "conmebol", col: "conmebol", chi: "conmebol",
    uru: "conmebol", per: "conmebol", ecu: "conmebol", par: "conmebol",
  },

  // Copas nacionales por prefijo de la liga por defecto ("esp.1" -> "esp").
  // Todos comprobados uno a uno contra ESPN: los que respondían 400 se han
  // corregido o retirado, porque cada uno costaba una petición inútil.
  // Portugal no está: ESPN no publica sus copas con ningún identificador
  // conocido. La Copa MX tampoco: no se juega desde 2020.
  copasPorPais: {
    esp: ["esp.copa_del_rey", "esp.super_cup"],
    eng: ["eng.fa", "eng.league_cup"],
    ita: ["ita.coppa_italia", "ita.super_cup"],
    ger: ["ger.dfb_pokal", "ger.super_cup"],
    fra: ["fra.coupe_de_france", "fra.super_cup"],
    ned: ["ned.cup"],
    arg: ["arg.copa"],
    bra: ["bra.copa_do_brazil"],
  },

  // Torneos de clubes sin pais concreto
  ligasClubGlobales: ["club.friendly", "fifa.cwc"],

  // El buscador de ESPN solo entiende nombres en ingles
  aliasEquipos: {
    "españa": "spain", "espana": "spain", "francia": "france", "alemania": "germany",
    "italia": "italy", "inglaterra": "england", "paises bajos": "netherlands",
    "holanda": "netherlands", "belgica": "belgium", "brasil": "brazil",
    "japon": "japan", "marruecos": "morocco", "croacia": "croatia",
    "suiza": "switzerland", "turquia": "turkey", "estados unidos": "usa",
    "escocia": "scotland", "gales": "wales", "irlanda": "ireland",
    "polonia": "poland", "suecia": "sweden", "noruega": "norway",
    "dinamarca": "denmark", "grecia": "greece", "republica checa": "czechia",
    "ucrania": "ukraine", "egipto": "egypt", "camerun": "cameroon",
    "argelia": "algeria", "tunez": "tunisia", "arabia saudita": "saudi arabia",
    "corea del sur": "south korea", "costa de marfil": "ivory coast",
  },

  // Que pide cada modo y con que ejemplos se presenta en la portada
  modos: {
    tiros: {
      tipo: "player",
      titulo: "Tiros de un jugador",
      descripcion: "Tiros y tiros a puerta partido a partido, con su probabilidad de pasar cada línea.",
      placeholder: "Nombre del jugador, ej: Lamine Yamal",
      ejemplos: ["Lamine Yamal", "Haaland", "Vinícius Júnior"],
    },
    partidos: {
      tipo: "team",
      titulo: "Un equipo",
      descripcion: "Resultados, forma, goles por tramo y tarjetas de un club o una selección.",
      placeholder: "Equipo o selección, ej: Real Madrid, España",
      ejemplos: ["Real Madrid", "América", "España"],
    },
    corners: {
      tipo: "team",
      titulo: "Córners de un equipo",
      descripcion: "Los que saca y los que concede, partido a partido y frente a cada línea.",
      placeholder: "Equipo o selección, ej: Real Madrid, España",
      ejemplos: ["Barcelona", "Tigres", "Liverpool"],
    },
    comparar: {
      tipo: "duelo",
      titulo: "Comparar dos equipos",
      descripcion: "Cara a cara, proyección del partido e historial entre los dos.",
      placeholder: "Dos equipos separados por «vs», ej: América vs Tigres",
      ejemplos: ["América vs Tigres", "Real Madrid vs Barcelona", "Chivas vs Cruz Azul"],
    },
    hoy: {
      tipo: "agenda",
      titulo: "Partidos",
      descripcion: "La agenda de hoy y mañana. Busca oportunidades o abre el informe de cualquier partido.",
      placeholder: "",
      ejemplos: [],
    },
    picks: {
      tipo: "picks",
      titulo: "Tus picks",
      descripcion: "Lo que guardaste desde Oportunidades, resuelto solo, y cuánto acierta de verdad el modelo.",
      placeholder: "",
      ejemplos: [],
    },
    rankings: {
      tipo: "ranking",
      titulo: "Ligas",
      descripcion: "Cómo es cada competición, quién es fuerte y los rankings por categoría.",
      placeholder: "",
      ejemplos: [],
    },
  },
};
