# Apuestas — estadísticas de jugadores y equipos

Herramienta con **cinco modos de consulta** pensados para mercados de apuestas:

1. **Tiros por jugador** — tiros y tiros a puerta de un futbolista, partido a partido.
2. **Partidos de un equipo** — resultados recientes, forma, goles a favor/en contra y porterías a cero.
3. **Córners por partido** — córners que saca y concede un equipo en cada partido.
4. **Comparar dos equipos** — se escribe «América vs Tigres» y se enfrentan sus promedios
   (puntos, goles, córners, tiros, tiros a puerta y posesión) en barras cara a cara, más el
   historial de enfrentamientos directos.
5. **Partidos** — agenda de hoy y mañana agrupada por competición, con acceso directo al análisis
   y la proyección de cada encuentro.

> **Sobre los goles esperados (xG):** la API pública de ESPN **no los publica** — se
> comprobó buscando `expectedGoals`/`xG` en el resumen de partido, en el boxscore, en las
> estadísticas de jugador y en el marcador. No se inventa un xG estimado: la comparativa
> usa **tiros, tiros a puerta y posesión**, que son los datos reales de dominio que sí
> devuelve ESPN. Para xG de verdad haría falta otra fuente (FBref/Understat), que sí
> bloquean el acceso desde el navegador.

Los modos de equipo funcionan con **clubes y con selecciones nacionales** (misma
consulta, mismo peso): la app detecta que la "liga por defecto" del equipo es una
competición de selecciones (`fifa.world`, `uefa.euro`…) y entonces consulta Mundial,
amistosos, Eurocopa, Nations League, Copa América, Copa Oro y eliminatorias en vez de
liga + copas + Europa. Como el buscador de ESPN solo entiende inglés, hay un mapa de
alias español→inglés ("españa"→"spain", "alemania"→"germany"…), y la búsqueda filtra
otros deportes (el buscador también devuelve equipos de rugby o cricket con el mismo
nombre).

## ¿Por qué ESPN y no SofaScore?

Se probó primero SofaScore (`api.sofascore.com` y `www.sofascore.com/api/v1`): ambas
devuelven **403 Forbidden** porque están protegidas por Cloudflare y bloquean cualquier
petición que no venga de un navegador real. Para saltarse eso harían falta herramientas
tipo `cloudscraper` o un navegador automatizado (Playwright/Selenium), que son frágiles
y pueden dejar de funcionar en cualquier momento.

En cambio, **ESPN expone endpoints JSON públicos** que normalmente permiten la consulta
directa desde el navegador, aunque puede aplicar límites temporales por IP/User-Agent.
Endpoints usados:

| Para qué | Endpoint |
|---|---|
| Buscar jugador o equipo | `https://site.web.api.espn.com/apis/search/v2?query=NOMBRE&limit=10` (grupos `player` y `team`) |
| Partidos + estadísticas de un jugador | `https://site.web.api.espn.com/apis/common/v3/sports/soccer/athletes/ID/gamelog` |
| **Agenda diaria agrupada** | `https://site.web.api.espn.com/apis/v2/scoreboard/header?sport=soccer&dates=YYYYMMDD` |
| **Partidos de equipo con estadísticas** | `https://site.api.espn.com/apis/site/v2/sports/soccer/LIGA/scoreboard?dates=YYYYMM&limit=300` |
| **Historial anual de un equipo** | `https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/ID/schedule?season=YYYY` |

### El truco para no hacer tantas peticiones

El **marcador** (`scoreboard`) es la clave: devuelve hasta **300 partidos con las
estadísticas de ambos equipos ya incluidas** —`wonCorners`, `totalShots`,
`shotsOnTarget`, `possessionPct`, `foulsCommitted`— en **una sola petición**. Antes los
córners se pedían con un `summary` por partido; ahora salen gratis con los goles.

Detalles medidos:

- El parámetro `limit` es obligatorio para pasar de 100 partidos, y el tope real es 300.
  En septiembre de 2026 ESPN dejó de aceptar `AAAAMMDD-AAAAMMDD` y empezó a responder
  HTTP 400. El ETL pide ahora un **mes `AAAAMM` por llamada**, filtra localmente los días
  extremos y fusiona sin duplicados. Si un mes alcanza 300, lo repite por día para no
  aceptar silenciosamente una respuesta truncada.
- Un marcador vale para **todos los equipos de esa liga a la vez**: comparar dos rivales
  de la misma liga cuesta lo mismo que consultar uno solo para goles, córners, tiros y
  posesión. El historial H2H se obtiene aparte con seis calendarios anuales.
- Las ligas se eligen por **confederación**: a un equipo mexicano se le piden Concacaf
  Champions y Leagues Cup, no la Champions de Europa. Antes se pedían siempre las
  europeas, así que los partidos de Concachampions ni aparecían.
- En amistosos y rondas menores ESPN no publica estadísticas: esos partidos se muestran
  con «–» y no cuentan en las medias (la comparativa además excluye los amistosos).

### Enfrentamientos directos sin descargar seis años de ligas

El historial H2H usa `schedule` con el slug especial **`all`**. Una petición devuelve
todo el calendario del equipo para una temporada: liga, copas, torneos continentales y
amistosos. La app pide seis temporadas y filtra localmente los eventos cuyo rival tenga
el segundo id seleccionado.

Esto reemplaza una solución mucho más cara: seis años con `scoreboard` implicarían hasta
72 consultas mensuales por cada liga y copa. Con `schedule` el coste es fijo:
**6 peticiones**. En la prueba
América–Tigres se encontraron **15 cruces en seis temporadas**.

El calendario trae resultados, sede y competición, pero no córners ni tiros. Por eso
el comparador separa deliberadamente:

- **forma y promedios**, calculados con los últimos 5/10/15/20 partidos y `scoreboard`;
- **historial directo**, calculado con seis temporadas y `schedule`.

Los calendarios se piden en paralelo y se guardan en la caché de memoria. Durante la
misma sesión, volver a usar el mismo equipo como primer lado no repite esas peticiones.

El gamelog trae por cada partido: `totalGoals, goalAssists, totalShots, shotsOnTarget,
foulsCommitted, foulsSuffered, offsides, yellowCards, redCards`, más fecha, rival,
competición, resultado y marcador.

**Importante:** el gamelog por defecto solo devuelve la liga del club (ni Champions, ni
Mundial). Cada competición se pide aparte con `?league=SLUG` (ej. `fifa.world` para el
Mundial, `uefa.champions` para Champions). Los scripts consultan automáticamente las
competiciones de club que ESPN lista en los filtros de la respuesta + una lista fija de
competiciones de selección (Mundial, amistosos, Eurocopa, Nations League, Copa América,
Copa Oro y eliminatorias), fusionan todo, quitan duplicados por id de partido y ordenan
por fecha.

## Versión web

La herramienta como página web, **sin servidor ni dependencias ni compilación**: HTML,
CSS y JavaScript de toda la vida. Abre `index.html` con doble clic (o sube la carpeta
gratis a GitHub Pages/Netlify). Funciona porque la API de ESPN envía
`Access-Control-Allow-Origin: *`, así que el navegador puede llamarla directamente sin
problema de CORS.

### Estructura

```
index.html          estructura de la página
styles.css          diseño (tokens, modo claro/oscuro automático, móvil)
js/config.js        URLs, competiciones, alias de países y ajustes de cada modo
js/formato.js       fechas, números y etiquetas en es-ES
js/logica.js        parseo, medias, rejilla Poisson y comparación — funciones puras, sin DOM ni red
js/modelo.js        ratings de ataque y defensa: entrena, proyecta y se serializa a JSON
js/api.js           llamadas a ESPN + caché de sesión
js/fuente-local.js  índice, fragmentos JSON y modelo publicados desde SQLite
js/datos.js         orquesta JSON + red y usa ESPN sólo como respaldo/fuente viva
js/ui.js            piezas de interfaz reutilizables (tarjetas, tablas, gráfico, tooltip)
js/vistas.js        arma cada una de las pantallas con esas piezas
js/app.js           controlador: estado, flujo y render
```

Son **scripts clásicos cargados en orden con `defer`**, no módulos ES: los módulos
(`import`/`export`) los bloquea el navegador al abrir un archivo con doble clic
(`file://`), y esa forma de usarlo no debía romperse. Para añadir un módulo nuevo basta
crear el archivo y añadir su `<script>` en `index.html` antes de `js/app.js`.

### Interfaz

**Rediseño de octubre de 2026.** La web adopta la identidad de la app Android («Mesa de
análisis»): neutros cálidos, Archivo para títulos, IBM Plex Mono para toda cifra,
naranja solo para navegación y acciones, azul y ámbar para los dos equipos (paleta
validada en claro y oscuro). Lo que cambió en el uso:

- **Cada modo tiene su propio estado.** Búsqueda, filtros y resultado son de cada modo:
  un «Solo local» elegido para un equipo ya no se arrastra al siguiente, a Córners ni a
  la comparativa, y el buscador de jugadores no hereda «Real Madrid vs Barcelona». Una
  búsqueda nueva empieza con los filtros por defecto (salvo la muestra). Cada modo tiene
  su dirección (`#comparar`, `#hoy`…), así que Atrás y los enlaces funcionan.
- **Filtros solo con resultado**, en una barra con controles segmentados; lo que se
  aparta de lo normal se marca y se deshace con «Restablecer».
- **Sin modal.** La proyección es una pestaña de la comparativa (Resumen · Proyección ·
  Entre ellos · Partidos), con sus apartados en una fila y la línea elegida en un
  control segmentado.
- **Móvil**: la navegación baja al pie de la pantalla, como en la app.
- **Portada** con cifras reales del índice en lugar del gráfico de adorno.

Lo que sigue es la descripción anterior de las piezas, que siguen ahí:


La portada muestra **cinco tarjetas de modo** (tiros por jugador / partidos de un equipo /
córners por partido / comparar dos equipos / partidos de hoy); al elegir una se convierten en pestañas y
aparece el buscador con ejemplos clicables. Cada modo tiene **su propio color** (azul,
verde, naranja y violeta) que tiñe pestañas, botones e insignias — pero **nunca las
barras de los gráficos**: las series de datos usan siempre la misma rampa azul, validada
para daltonismo, para que un gráfico signifique lo mismo en todas las pantallas.

Cada vista incluye una tarjeta **«Lo que dicen los datos»**: frases derivadas de los
partidos descargados, siempre con el conteo a la vista para poder contrastarlas con la
tabla («Más de 9,5 córners totales en 7 de 10 (70%)», «5 partidos seguidos sin perder»,
«Tiró a puerta en 7 de 10 partidos»). Mientras cargan los datos se muestran bloques
grises con la forma del contenido, para que la página no dé saltos.
Cada vista incluye: cabecera con foto del jugador o escudo del equipo (con inicial de
reserva si la imagen no carga), tiles de promedios con barras de proporción, gráfico de
columnas apiladas con línea de media y tooltip, y tabla completa con chips de resultado
V/E/D, sede (casa/fuera), ceros atenuados y mini-barras en la columna clave. En modo
equipo la cabecera lleva además la **racha de forma** de los últimos 5 partidos.

La comparación incorpora un resumen H2H con partidos, victorias, empates, derrotas y
goles, seguido de los marcadores de las últimas seis temporadas. Si no existe ningún
cruce en ese periodo, se muestra un estado vacío en lugar de ocultar la sección. Las
tablas recientes de ambos equipos incluyen sede (C/F) y competición en cada partido.

Los modos de equipo incluyen un filtro **Local y visita / Solo local / Solo visita**.
Se aplica antes de seleccionar los últimos N partidos, por lo que vuelve a calcular
promedios, porcentajes, lecturas automáticas, forma, gráficas y tablas. Al buscar se
precargan hasta 60 partidos por equipo; después cambiar la cantidad o la sede **no hace
ninguna petición**: todo se filtra y recalcula en memoria. En la comparación, cada
perfil usa su propia condición de localía y el H2H se interpreta desde el primer equipo
escrito.

También existe un filtro local de **competición**. Sus opciones se construyen con los
partidos ya precargados y se aplican antes del filtro de sede y del recorte a los
últimos N; cambiarlo no genera llamadas a ESPN.

La vista **Partidos** utiliza una respuesta agrupada de ESPN por fecha para construir
las agendas de hoy y mañana por competición, con hora, estado en vivo/final, marcador y escudos. Su filtro
de competición funciona en memoria. Al elegir un encuentro, la aplicación identifica la
liga habitual de ambos clubes y reutiliza el comparador y el modal de proyección; esto
evita tratar una copa ocasional como si fuera toda la historia reciente del equipo. La
muestra se configura automáticamente con el equipo A como local y el B como visitante.
Las competiciones funcionan como acordeones independientes y la que tenga partidos en
vivo se abre primero. Tras cargar, la vista vuelve al inicio de la agenda también en móvil.
El encabezado reúne partidos publicados, competiciones, encuentros en vivo y próximo
inicio; los controles de competición y tamaño de muestra quedan visibles sin abrir el
buscador. Cada partido ocupa una fila completa con estado, equipos, marcador y acción.

### Probabilidades, tendencia y distribución

Las vistas de tiros, goles y córners incorporan un panel analítico con línea
configurable. Para la serie filtrada muestra:

- frecuencia de cumplimiento y conteo visible (`7 de 10`, `70 %`);
- **cuota justa empírica** (`1 / frecuencia`), sin margen de casa;
- media simple y media ponderada, dando más peso a los partidos recientes;
- tendencia frente a la mitad anterior de la muestra;
- mediana, mínimo, máximo, desviación y volatilidad baja/media/alta.

En **Tiros por jugador** se puede cambiar el mercado entre tiros totales y tiros a
puerta. Cada mercado tiene sus propias líneas (1+, 2+, 3+ y 4+) y recalcula todo sin
volver a consultar ESPN. Un segundo panel muestra precisión de remate, conversión a
gol, goles por tiro a puerta, racha actual sobre la línea, partidos sin rematar y la
distribución de 0, 1, 2 o 3+ remates en la muestra seleccionada.

## El modelo de proyección

Todo lo que la aplicación llama «probabilidad» —el 1X2, las líneas de goles, córners y
tiros a puerta, ambos marcan, el marcador probable y el radar de oportunidades— sale de
**seis tasas**: goles, córners y tiros a puerta de cada equipo. Una sola rejilla las
reparte en mercados, de modo que una ficha no puede contradecirse a sí misma.

### De dónde salen esas tasas

`js/modelo.js` mantiene, para cada equipo, un **ataque** y una **defensa** en escala
logarítmica que se corrigen después de cada partido con el error de la predicción:

```text
λ_local     = base_de_la_liga × ataque_local × defensa_visitante × ventaja_de_campo
λ_visitante = base_de_la_liga × ataque_visitante × defensa_local ÷ ventaja_de_campo
```

La forma multiplicativa resuelve dos cosas que una media de los últimos N partidos no
puede. Normaliza por el nivel de cada competición —la Liga Profesional Argentina
promedia 2,02 goles por partido y la KNVB Beker 3,65, así que «1,4 goles a favor»
significa cosas opuestas en una y otra— y **conecta ligas distintas**: los partidos de
Libertadores, Champions, Leagues Cup, copas y amistosos que ya están en `datos/` sirven
de puente y los ratings se propagan por ellos. No hace falta inventar un coeficiente de
calidad para cada liga.

Dos correcciones más, ambas ajustadas con el backtest:

- **Credibilidad por equipo** (`n / (n + 10)`): un equipo con tres partidos vale casi
  la media de su liga y se va separando conforme hay evidencia.
- **Encogimiento del total**: los ratings estiman muy bien *quién* es mejor pero
  exageran el *ritmo* del partido, así que la suma de las dos tasas se acerca a la
  línea base de la competición conservando la proporción entre ellas. El 1X2 no se
  toca y las líneas de goles quedan calibradas.

La ventaja de campo se estima sobre los 33.188 partidos y se ajusta por competición,
porque en las copas nacionales el local suele ser el equipo pequeño: en la Copa del Rey
sólo el 27 % de los partidos los gana quien juega en casa.

Los tiros a puerta cumplen dos papeles: tienen su propio par de ratings —con su ritmo de
aprendizaje, porque promedian 4,2 por equipo frente a 1,35 goles— y además entran
mezclados al 50 % en el aprendizaje de los goles, ya que predicen el partido siguiente
algo mejor que los propios goles (0,200 frente a 0,194 de correlación) y la mezcla mejora
a las dos por separado.

Sobre la rejilla Poisson se aplica la **corrección de Dixon-Coles** (ρ = −0,06) a las
cuatro casillas de marcador bajo: dos Poisson independientes dan menos 0-0 y 1-1 de los
que ocurren de verdad.

### El catálogo de mercados

Una ficha del radar no enseña un solo pronóstico: enseña **once familias**, cada una
con sus líneas, y todas salen de las mismas tasas del modelo.

| Familia | Líneas |
|---|---|
| Resultado | gana local · empate · gana visitante |
| Línea de goles | más de 1,5 / 2,5 / 3,5 · menos de 2,5 / 3,5 |
| Ambos marcan | sí · no |
| Línea de córners | más de 8,5 / 9,5 / 10,5 / 11,5 |
| Córners por equipo | más de 3,5 / 4,5 / 5,5 de cada lado |
| Tiros a puerta | más de 6,5 / 7,5 / 8,5 en total |
| Tiros a puerta por equipo | más de 2,5 / 3,5 / 4,5 de cada lado |
| Tarjetas | más / menos de 3,5 / 4,5 / 5,5 (amarillas + rojas) |
| Tarjetas por equipo | más / menos de 1,5 / 2,5 de cada lado |
| 1ª parte | más / menos de 0,5 / 1,5 goles antes del descanso |
| Descanso | gana local · empate · gana visitante al medio tiempo |

Cada línea muestra tres cosas: su probabilidad, la del **escenario neutral** de esa
competición —dos equipos medios— y la diferencia. Medir la ventaja contra ese escenario,
en vez de contra una frecuencia histórica tabulada mercado a mercado, vale para cualquier
línea sin tener que anotarla antes y compara peras con peras: las dos cifras salen de la
misma rejilla.

#### Pestañas de mercado

La vista de oportunidades tiene **una pestaña por familia**, más dos transversales:

- **Lo que destaca** — la opción con más ventaja de cada partido, de cualquier familia.
  Anuncia un 59 % y acierta un 60 %.
- **Lo más probable** — la opción con más probabilidad, sin importar si se aparta de la
  media. Anuncia un 88 % y acierta un 89 %: son los pronósticos más seguros, no los más
  informativos.
- **Resultado · Goles · Ambos marcan · Córners · Córners por equipo · Tiros a puerta ·
  Tiros por equipo** — cada una ordena solo dentro de su familia, así que los mercados
  compiten contra sus iguales en vez de contra el 1X2.

Cambiar de pestaña **solo repinta**: los cálculos ya están en memoria y no se vuelve a
pedir nada. Cada fila enseña tres cosas — la probabilidad, cuánto se aparta de la media de
su liga, y **cuántas veces habría salido en la muestra reciente** (`7/10`, `13/20`). Ese
último número no entra en el cálculo: está para poder contrastar la cifra con la tabla,
como el resto de la aplicación.

Antes solo se mostraba un mercado por partido y, al ordenar por ventaja, el 86 % de las
veces salía un 1X2: los resultados pueden apartarse ±50 puntos de la media de su liga y
los totales solo ±25, así que aplastaban al resto. Ahora la ficha enseña las siete
familias y el titular se reparte: resultado 51 %, córners por equipo 22 %, tiros a puerta
por equipo 13 %, línea de goles 12 %.

#### Dos correcciones que destaparon los mercados por equipo

Los mercados por equipo son un test más exigente que los totales, y sacaron a la luz dos
errores que el total escondía:

- **Los córners y los tiros a puerta no tenían ventaja de campo.** El local saca 5,18
  córners por 4,14 del visitante y tira 4,76 veces a puerta por 3,81: un 25 % más en
  ambos casos. El total salía bien, pero el reparto no. `cornersVisitante+4,5` anunciaba
  un 50 % y acertaba un 39 %; ahora anuncia 39 % y acierta 39 %.
- **La ventaja de campo se estimaba promediando logaritmos**, lo que la subestima por la
  desigualdad de Jensen. Ahora es el cociente de las sumas, y el escenario neutral
  reproduce la realidad: 1,279 frente a 1,287 empírico en goles, 1,251 frente a 1,251 en
  córners.

Además, los conteos están **sobredispersos** respecto a Poisson: los córners tienen 1,87
veces más varianza que su media y los tiros a puerta 1,60 (los goles solo 1,12, y ahí
Poisson basta). Las líneas por equipo usan una binomial negativa; ignorarlo hacía que las
líneas por debajo de la media se anunciaran demasiado altas.

Los 29 mercados del catálogo quedan calibrados dentro de 0–2 puntos y todos baten al
escenario neutral de su competición. Se comprueban de una pasada con `node bd/backtest.js`.

### El radar ordena por ventaja, no por probabilidad

El mercado más probable suele ser simplemente el más común. Un 60 % de «más de 2,5
goles» en la Eredivisie, donde la tasa base ya es del 60 %, no es un hallazgo. El radar
calcula la **tasa base de cada mercado en cada competición** y ordena por la diferencia;
sólo propone lo que se aparta al menos 5 puntos. Los partidos donde nada destaca lo dicen
en vez de rellenar el hueco con la media.

Ordenar por probabilidad tenía además un efecto perverso: las predicciones más extremas
son las que más ruido acumulan, así que el orden anterior seleccionaba activamente las
peor calibradas.

### El modelo se publica, no se calcula en el navegador

`node bd/generar-modelo.js` recorre el histórico, entrena y escribe `datos/modelo.json`
—unos 140 kB: seis números por equipo más las líneas base de cada competición—. El
navegador sólo lo hidrata. Recorrer los 21 MB de JSON en cada carga no era viable.

Si `datos/modelo.json` no está disponible, la proyección **sigue funcionando**: cae en
las medias ponderadas de la muestra, encogidas hacia la línea base. Es peor, y la ficha
lo dice.

### Backtesting

```bash
node bd/backtest.js                # el modelo publicado frente a una constante
node bd/backtest.js --variantes    # compara los pasos del modelo entre sí
node bd/pruebas_modelo.js          # invariantes: que las probabilidades sumen 100, etc.
```

El backtest recorre `datos/` en orden cronológico y para cada partido predice usando
**sólo lo anterior a su fecha**. Sobre los 13.457 partidos desde enero de 2025 con al
menos 8 encuentros previos de ambos equipos:

| Mercado | Constante | Medias crudas | Ratings |
|---|---|---|---|
| 1X2 (log-loss) | 1,0676 | 1,0407 | **1,0051** |
| Más de 2,5 goles | 0,6931 | 0,6924 | **0,6747** |
| Ambos marcan | 0,6923 | 0,6958 | **0,6862** |
| Más de 9,5 córners | 0,6913 | 0,6960 | **0,6848** |

La **pendiente de calibración** —regresión de los goles reales sobre los proyectados,
donde 1,0 es perfecto— pasa de 0,355 con las medias crudas a 1,102 con los ratings.

Y la curva de calibración del 1X2, que es la promesa que la interfaz enseña:

```text
anuncia 38 %  ->  acierta 37 %
anuncia 45 %  ->  acierta 45 %
anuncia 55 %  ->  acierta 56 %
anuncia 64 %  ->  acierta 66 %
anuncia 74 %  ->  acierta 77 %
```

Esa curva se publica dentro de `datos/modelo.json` y la interfaz la muestra: en lugar de
la advertencia genérica de antes, las fichas dicen cuánto acierta el modelo de verdad
cuando anuncia un porcentaje.

**Cualquier cambio en el modelo se acepta o se descarta por lo que mueva estas cifras.**
Ya ha servido para descartar dos ideas que parecían buenas: el ajuste por
enfrentamientos directos (no mejora el log-loss, así que su peso está a 0) y los días de
descanso entre partidos (residuos de +0,02 a −0,04 goles, sin patrón).

### Septiembre de 2026: lo que se trajo de la app Android

La app Android (`AnalisisDP`) auditó los mismos datos de ESPN y encontró tres cosas que
también afectaban a esta web:

- **Ceros de relleno.** Cuando ESPN no tiene las estadísticas de un partido no las omite:
  las manda a 0 en los dos equipos. Había 2.827 partidos con córners 0-0, 2.034 con
  tiros y 2.134 con posesión, contados como «no pasó la línea». El ETL ahora los pasa a
  `null` al guardar (misma regla que `LimpiadorDeEstadisticas`: cero en **los dos**
  equipos; un equipo solo con cero córners se respeta). Efecto medido: el tramo peor
  calibrado de «córners del partido» pasó de ±14,5 a ±2,4 puntos.
- **Tarjetas y goles por mitad sí existen.** No vienen entre las estadísticas del equipo
  pero sí en `details[]` del marcador, con minuto. El ETL las cuenta y guarda cada
  incidencia (gol, penalti, autogol, amarilla, roja) en `eventos`. Sólo se aceptan si
  están completas —los goles contados coinciden con el marcador—; si no, quedan a
  `null`. El 92 % de los partidos las trae. ESPN tapa el descuento de la primera parte
  en 2.700 s, así que `clock ≤ 2700` es primera parte sin ambigüedad.
- **`site.api.espn.com` devuelve 403 a los navegadores.** La agenda estaba rota; ahora
  todas las llamadas vivas van a `site.web.api.espn.com`, que sirve las mismas rutas.

Con eso el modelo gana **ratings de tarjetas** (las que ve cada equipo y las que provoca
al rival, casi Poisson: varianza 1,03 veces la media) y la **fracción de goles antes del
descanso** de cada liga (0,43 de media), y el catálogo cuatro familias. Los parámetros de
tarjetas salen de `node bd/barrer-tarjetas.js`.

`generar-modelo.js` publica ahora la calibración de **cada familia**, con su Brier frente
al de predecir el escenario neutral de la liga. Sobre 24.525 partidos desde 2025:

| Familia | Brier modelo | Brier liga | Mejora | Peor tramo |
|---|---|---|---|---|
| Resultado | 0,2390 | 0,2597 | +8,0 % | ±4,0 |
| Goles | 0,2091 | 0,2113 | +1,0 % | ±3,1 |
| Ambos marcan | 0,2468 | 0,2481 | +0,5 % | ±2,0 |
| Tarjetas | 0,2134 | 0,2178 | +2,0 % | ±0,5 |
| Tarjetas por equipo | 0,2060 | 0,2112 | +2,5 % | ±2,1 |
| 1ª parte | 0,2139 | 0,2150 | +0,5 % | ±4,2 |
| Descanso | 0,2454 | 0,2517 | +2,5 % | ±3,4 |
| Córners | 0,2274 | 0,2292 | +0,8 % | ±2,4 |
| Córners por equipo | 0,2022 | 0,2105 | +3,9 % | ±0,9 |
| Tiros a puerta | 0,2173 | 0,2202 | +1,3 % | ±5,1 |
| Tiros por equipo | 0,1771 | 0,1873 | +5,4 % | ±2,7 |

Todas baten a la liga, pero goles, ambos marcan, 1ª parte y córners del partido por
poco: ahí casi todo lo explica la competición. Donde los equipos concretos más pesan es
en el 1X2 y en los mercados de un solo equipo — lo mismo que midió el backtest de la app
Android. El mismo cuadro está en la web (radar y rankings → «Fiabilidad del modelo»).

### Gráficos

`js/graficos.js` reúne las piezas nuevas; todas con tooltip, leyenda y versión en tabla
o texto, y colores de la paleta ya validada (azul de un tono para magnitud, azul/ámbar
para los dos equipos, gris para la referencia):

- **Explorador de líneas** (pestaña «Líneas» de la proyección): para cada mercado, el %
  de «más de» en todo su rango frente al escenario neutral, con el filo marcado. Es la
  «curva % por línea» de la app Android.
- **Mapa de calor de marcadores** exactos 0-5 × 0-5 en la pestaña Resultado.
- **Reparto del total** de goles, córners y tarjetas en la proyección.
- **Cuándo marca y cuándo encaja**: goles y tarjetas por tramos de 15' en la vista de
  equipo y en la comparativa.
- **Perfil de la competición** (rankings): goles, ambos marcan, 1X2, 1ª parte, córners y
  tarjetas de los últimos doce meses, con el histograma de goles.
- **Mapa de fuerza** (rankings): cada equipo según los goles que marcaría y encajaría
  contra un rival medio de su liga, leído de los ratings.
- **Diagrama de calibración** por familia, con la tabla de Brier.

### Lo que sigue faltando

- **Cobertura de córners desigual**: 100 % en las grandes ligas europeas, 64 % en
  Ecuador, 53 % en Turquía, 11 % en Paraguay y 2 % en Uruguay. El modelo sólo proyecta
  córners cuando conoce al menos 3 partidos con datos de cada equipo.
- **xG, alineaciones, lesiones y cuotas del mercado**: harían falta fuentes que ahora
  mismo no hay.

En el comparador, el botón **Ver proyección** abre un modal separado para no recargar la
pantalla principal. Dentro hay cuatro apartados —Resultado, Goles, Córners y Tiros— que
se muestran uno a la vez, además de sus líneas configurables. Todo responde a los filtros
actuales de competición, sede y número de partidos.

Las dos tablas de forma reciente del comparador usan un componente reutilizable de
**tabla paginada**. Enseñan cinco partidos por página, conservan todos los partidos de
la muestra seleccionada y tienen navegación independiente para cada equipo. Cambiar de
página opera únicamente sobre los datos en memoria.

> El modelo está calibrado sobre su propio histórico, pero no considera alineaciones,
> lesiones, sanciones, árbitro ni motivación competitiva, y el fútbol tiene un techo de
> predictibilidad bajo: un log-loss de 1,01 en el 1X2 está cerca de lo que se puede
> conseguir sin xG ni cuotas de mercado. Es una referencia estadística, no una
> recomendación de apuesta.

## ETL SQLite y datos para GitHub Pages

`bd/` construye la base SQLite privada que alimenta los JSON publicados:

```powershell
py bd\carga_inicial.py       # catálogo completo, histórico reanudable
py bd\carga_incremental.py   # refresca sólo la ventana reciente de cada competición
py bd\exportar.py --limpiar  # genera datos/ por competición y temporada
py bd\pruebas_etl.py         # validación local, sin red
py bd\auditar_datos.py       # frescura y cobertura por mercado
```

La incremental comienza en el último partido guardado menos siete días para recoger
correcciones y aplazados. Cada intervalo queda auditado en SQLite y el contador de la
ejecución conserva el número real de peticiones mensuales.

El catálogo incluye también `esp.2`, `eng.2` a `eng.5`, `ita.2`, `ger.2`, `fra.2`,
`ned.2`, `sco.2`, `mex.2`, `bra.2`, `usa.usl.1` y `usa.usl.l1`. La cobertura se mide
por mercado: que una liga tenga marcadores no implica que todos sus partidos publiquen
córners o tiros.

La base `apuestas.db` se queda fuera de Git. Lo que se publica es `datos/`: un índice
y un JSON por competición/temporada. La aplicación los usa primero para búsquedas,
partidos de equipo, córners, comparaciones y H2H; si falta cobertura conserva ESPN
como respaldo en memoria. La agenda de hoy/mañana y los tiros de jugadores siguen
consultando ESPN, pues requieren actualización inmediata o un ETL de detalle distinto.

Al buscar un equipo se **prioriza la coincidencia exacta** y se ocultan los equipos
femeninos y juveniles salvo que se pidan, así que «américa vs chivas» resuelve solo
(América y Guadalajara) sin listas intermedias.

## IndexedDB (retirada)

La versión actual ya no crea una base dentro del navegador. `js/bd.js` y
`js/repositorio.js` fueron eliminados: los equipos salen de `datos/` y las consultas
vivas van a ESPN sin persistencia. La descripción siguiente se conserva únicamente
como registro histórico de la arquitectura anterior.

La aplicación **descarga de ESPN una sola vez y luego consulta su propia base**, que
vive en el navegador. Un partido ya jugado no cambia nunca, así que guardarlo es
seguro y elimina casi todo el tráfico.

### Esquema

Modelo normalizado: **el partido se guarda una vez**, en forma neutral (local y
visitante), y la vista de cada equipo se deriva al consultarlo.

| Almacén | Clave | Índices | Contiene |
|---|---|---|---|
| `ligas` | `slug` | — | Competiciones vistas (`mex.1`, `esp.1`, `uefa.champions`…) |
| `equipos` | `id` | `porLiga` | Nombre, abreviatura, escudo |
| `participaciones` | `[idEquipo, ligaSlug]` | `porLiga`, `porEquipo` | Qué equipo juega qué competición |
| `partidos` | `eventId` | `porFecha`, `porLigaFecha`, `porEquipo` | Fecha, liga, local/visitante y marcador |
| `estadisticas` | `[eventId, idEquipo]` | `porPartido`, `porEquipoFecha`, `porLigaFecha` | Córners, tiros, tiros a puerta, posesión, faltas, tarjetas |
| `eventos` | `id` | `porPartido`, `porJugador`, `porTipo` | Goles, penaltis, tarjetas y cambios, con minuto |
| `jugadores` | `id` | `porEquipo` | Nombre y posición |
| `actuaciones` | `[eventId, idJugador]` | `porPartido`, `porJugadorFecha`, `porEquipo` | Lo que hizo cada jugador en cada partido: tiros, goles, tarjetas |
| `cobertura` | `[ligaSlug, rango]` | `porLiga` | Qué rangos de fechas ya se han descargado |

Tres decisiones que hacen que esto funcione:

- **Índice `[idEquipo, fecha]` en `estadisticas`.** Los últimos N partidos de un equipo
  salen en **una sola consulta y ya ordenados**, sin recorrer nada ni ordenar en memoria.
  Medido: 5 partidos en **2,1 ms**.
- **`participaciones` como tabla de unión.** Un equipo juega liga, copa y continental;
  con esta tabla se puede preguntar «qué equipos tengo de la Liga MX» sin duplicar equipos.
- **`cobertura`.** Sin ella no se puede distinguir *«no hay partidos»* de *«no lo he
  descargado»*, y se acabaría pidiendo a ESPN igual que antes.

### Sobre los remates

**ESPN no publica remates individuales**: se comprobó que en el resumen de partido no
existen `shotData`, coordenadas, tipo de remate ni xG. Por eso **no hay una tabla
`remates`** que nunca podría llenarse. Los remates se guardan donde sí hay datos reales:

- **por equipo y partido** en `estadisticas` (`tiros`, `tirosPuerta`);
- **por jugador y partido** en `actuaciones` (los tiros de cada futbolista);
- y los que acabaron en gol, en `eventos`, con minuto y autor.

### Qué permite

Consultas que antes eran imposibles y ahora salen de local, sin red: ranking de córners
de una competición, porcentaje de partidos que superan una línea, histórico largo de un
equipo, o los remates de cada jugador en un partido concreto. En la prueba con datos
reales: 164 partidos de dos ligas guardados en **118 ms**, ocupando **448 KB**.

Ese comportamiento pertenecía a la versión anterior y ya no aplica.

### Cómo se ahorran peticiones

Seis mecanismos, medidos con datos reales:

1. **La base local.** Lo ya descargado no se vuelve a pedir, ni siquiera tras cerrar el
   navegador. Sólo se refresca el tramo que llega hasta hoy, porque los partidos
   antiguos no cambian.
2. **Un marcador sirve para toda la liga.** Comparar dos rivales de la misma liga cuesta
   lo mismo que consultar uno solo.
3. **Precarga por meses.** Se piden grupos de 4 meses hasta reunir una reserva de
   hasta 60 partidos por equipo o alcanzar 12 meses. Esa carga ocurre una sola vez;
   cambiar entre 5/10/15/20 o todos/local/visita no vuelve a consultar ESPN.
4. **Caché de sesión.** Respuestas en memoria y búsquedas en `sessionStorage`.
5. **Lista de ligas muertas.** Si una liga responde 404 (no existe para ese país), se
   apunta y no se vuelve a pedir en toda la sesión.
6. **Calendario H2H anual.** Seis años de enfrentamientos cuestan seis peticiones fijas,
   no una descarga por cada competición y ventana de fechas.

La parte de estadísticas recientes mantiene la medición: **América vs Chivas con
«últimos 5» = 5 peticiones** (antes 10). La primera comparación añade las **6 peticiones
fijas** del historial; repetirla durante la sesión usa la caché. Bajo el buscador se
muestra siempre el coste total de la consulta.

> **Si ESPN te limita:** haciendo muchas consultas seguidas, ESPN/Akamai puede empezar a
> responder «Access Denied» (403). Se ha comprobado que el filtro mira el *User-Agent*:
> con muchas peticiones desde una misma IP puede rechazar las que parecen de navegador
> aunque `curl` siga recibiendo 200. La app lo detecta y lo dice explícitamente
> («No se pudo conectar con ESPN…»), en lugar de confundirlo con que no haya datos.
> Se pasa solo esperando un rato, y la base local es justo lo que evita provocarlo.

**Sobre la columna TA (tarjetas amarillas):** no está rota — simplemente los
delanteros ven pocas tarjetas, así que en los últimos 5 partidos suele ser 0 real.
Se verificó con jugadores con muchas amarillas (aparecen los 1 correctamente); por eso
ahora los ceros se pintan atenuados, para que se distinga "cero de verdad" de un vistazo.

## Uso (Python)

Requiere `requests` (ya instalado con `py -m pip install requests`). Desde esta carpeta:

```powershell
py jugador.py "lamine yamal"
py jugador.py "mbappe" --partidos 10       # últimos 10 en vez de 5
py jugador.py "luis diaz" --indice 2       # si hay varios con ese nombre, elige el 2º
```

Si el nombre coincide con varios jugadores, el script lista todos los candidatos con su
liga para que elijas el correcto con `--indice`.

Además de la tabla, muestra **promedios de tiros y tiros a puerta** y en cuántos de los
últimos partidos registró al menos 1 tiro — lo relevante para mercados de tiros.

## Versión PowerShell (alternativa, sin dependencias)

`jugador.ps1` hace lo mismo sin necesitar Python:

```powershell
.\jugador.ps1 -Jugador "lamine yamal" -Partidos 5
.\jugador.ps1 -Jugador "vinicius" -Csv               # además exporta un CSV en esta carpeta
```

> Si PowerShell bloquea el script por política de ejecución:
> `powershell -ExecutionPolicy Bypass -File .\jugador.ps1 -Jugador "lamine yamal"`

## Limitaciones

- ESPN cubre las grandes ligas y competiciones internacionales; en ligas menores puede
  faltar detalle de estadísticas.
- El gamelog devuelve los partidos de la(s) temporada(s) recientes (~25-30 partidos).
- Es una API no documentada oficialmente: ESPN podría cambiarla, aunque lleva años estable.
