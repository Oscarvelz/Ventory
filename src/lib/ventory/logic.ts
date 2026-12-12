// @ts-nocheck
/**
 * EL MOTOR LÓGICO — el Espacio Lógico de los 50, llevado a la app (1.16.0; cura del ejército en la 1.17.0; el espejo en la 1.18.0; la persona en la 1.19.0; el espacio social en la 1.20.0; la cura de la Cacería 3, rondas 1 a 214, en la 1.22.0: la puerta de lecturas derivadas L21).
 *
 * Puerto mecánico y fiel de `ventory-logico50/motor-logico.mjs`, el motor
 * construido y medido en la campaña del Espacio Lógico (2026-11-29) y
 * curado tras la cacería del Asesor (2026-12-04, clases A–I) y tras la
 * cacería del ejército de usuarios (2026-12-05, clases J–P, con la cura
 * en regresión de su corrector de errores de dedo) y con el Bloque 1
 * del territorio del espejo y la persona (la puerta del espejo, con su
 * declaración auditada y su examen sellado de otra mano) y con su
 * Bloque 2 (la puerta de la persona, con su propio sellado) y con su
 * Bloque 3 (la puerta social, con su propio sellado): veintitrés
 * puertas en el orden asentado — el espejo, la persona y lo social primero, estado visible (L18/L17), guardia de
 * abstención, lectores (L14), bandeja (L15), documentos (L16), reglas
 * (L19), frontera (L20), anuncios (L10), dimensiones (L11), tallas (L12),
 * texto guardado (L13), distribuciones (L05), comparaciones (L06),
 * historial (L07), dinero (L08), rotación (L09), la tarjeta (L02),
 * tiempo (L04), el censo (L01), conjuntos (L03) — y al final el motor de
 * familias de ask.ts, que queda como la última puerta.
 *
 * El archivo lleva @ts-nocheck a propósito: es una transcripción exacta
 * de un motor probado por la regresión acumulada de la campaña (2.549
 * entradas: construcción, sellados quemados, sonda de tiempo, dorado, el
 * banco de la cacería, el banco del ejército y los tres bloques del
 * territorio del espejo y la persona con sus sellados quemados). Esa misma regresión corre contra ESTE puerto
 * compilado antes de publicar; la superficie pública de abajo sí va
 * tipada, y es el contrato que la casa cumple al llamarlo.
 *
 * Entradas: el piso y los anuncios siempre; el estado visible cuando la
 * casa lo pasa (tema, idioma, interruptor, versión, muestra, puntos de
 * control y sincronización, todo leído del estado real). Los textos del
 * lector (L14) y la lectura de la bandeja (L15) solo existen cuando la
 * app guarda esos textos: hoy no los retiene tras archivar, así que esas
 * dos puertas quedan cerradas en la app y sus preguntas caen a la
 * guardia, que las calla con honestidad en vez de inventar una lectura.
 *
 * La familia «estado» es propia de este motor (ask.ts no la tiene): sus
 * respuestas se muestran como texto, sin destino en Estadísticas.
 */
import { askInventory, type AskAnswer } from "./ask";
import { parseLooseText } from "./loose";
import type { Ad, Piece } from "./model";
import type { Lang } from "./i18n";

export type LogicCheckpoint = { label: string; createdAt: string; count: number | null };
export type LogicState = {
  theme: string;
  themeLight: boolean;
  lang: string;
  adsOn: boolean;
  version: string;
  samplePresent: boolean;
  checkpoints: LogicCheckpoint[];
  checkpointCap: number;
  sync: { pending: number; lastSynced: string; error: string };
};
export type LogicDocReading = { rows: number; kinds: Record<string, number>; salesDated: number; revenueCents: number; stockCostCents: number; needsWord: number };
export type LogicDocs = { A: LogicDocReading; B: LogicDocReading; C: LogicDocReading };
export type LogicTexts = { today?: Date; supplierEs?: string; saleEn?: string };
export type LogicInput = {
  pieces: Piece[];
  ads: Ad[];
  state?: LogicState | null;
  texts?: LogicTexts | null;
  docs?: LogicDocs | null;
  question: string;
  lang: Lang;
  today?: Date;
};
export type LogicAnswer = { family: string; text: string; pieceIds: string[]; desk?: string };

/** El puente a Estadísticas para las familias de este motor: el mismo
 *  mapa que ask.ts aplica a las suyas (1.14.0). La pieza, el estado, las
 *  capacidades y la frontera no llevan destino. */
const DESK_FOR_LOGIC: Record<string, string> = {
  ventas: "time", tramos: "time", ganancia: "numbers", existencias: "stock", capital: "stock",
  precios: "product", reposicion: "product", nosemueve: "aging", rotacion: "pace",
  fuentes: "sources", canales: "channels", tallas: "sizes", anuncios: "ads", marcas: "earns", envios: "numbers",
};

export const TERRITORIES = [
  "L01-inventario", "L02-pieza", "L03-conjuntos", "L04-tiempo", "L05-distribuciones",
  "L06-comparaciones", "L07-historial", "L08-dinero", "L09-rotacion", "L10-anuncios",
  "L11-dimensiones", "L12-tallas", "L13-texto", "L14-lectores", "L15-bandeja",
  "L16-exportacion", "L17-ajustes-estado", "L18-copias", "L19-reglas", "L20-frontera",
];

const fold = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const STATUS_ORDER = ["available", "incoming", "sold", "archived", "kept"];
const STATUS_WORD = {
  es: { available: "disponibles", incoming: "en camino", sold: "vendidas", archived: "archivadas", kept: "guardadas" },
  en: { available: "available", incoming: "incoming", sold: "sold", archived: "archived", kept: "kept" },
};
const MISSING_FIELDS = [
  { re: /(foto|photo)/, key: "photo", es: "Sin foto", en: "No photo", test: (p) => !p.photo },
  { re: /(costo|cost)/, key: "cost", es: "Sin costo", en: "No cost", test: (p) => !(p.costCents > 0) },
  { re: /(precio|price)/, key: "ask", es: "Sin precio pedido", en: "No asking price", test: (p) => !(p.askCents > 0) },
  { re: /(llegada|received|arrival)/, key: "received", es: "Sin fecha de llegada", en: "No arrival date", test: (p) => !p.receivedOn },
  { re: /(cliente|client)/, key: "client", es: "Sin cliente", en: "No client", test: (p) => !p.clientName },
  { re: /(canal|channel)/, key: "channel", es: "Sin canal", en: "No channel", test: (p) => !p.channel },
  { re: /(marca|brand)/, key: "brand", es: "Sin marca", en: "No brand", test: (p) => !p.brand },
  { re: /(fuente|source)/, key: "source", es: "Sin fuente", en: "No source", test: (p) => !p.source },
  { re: /(nota|note)/, key: "notes", es: "Sin nota", en: "No note", test: (p) => !p.notes },
  { re: /(lugar|place)/, key: "place", es: "Sin lugar", en: "No place", test: (p) => !p.place },
  { re: /(talla|size)/, key: "size", es: "Sin talla", en: "No size", test: (p) => !p.sizeLabel && !p.usSize },
];

function abstentionGuard(q, lang, pieces = []) {
  const es = lang === "es";
  const unknown = { family: "unknown", text: es ? "Eso no está en el piso ni en las lecturas del programa: no lo voy a acomodar a otra familia ni a inventar su respuesta." : "That is not in the floor or in the program's readings: I will not bend it to another family or invent its answer." };
  const frontera = (what) => ({ family: "frontera", text: es ? `Ventory no guarda ${what}: eso queda fuera de sus tarjetas y de sus lecturas.` : `Ventory does not hold ${what}: that stays outside its cards and its readings.` });
  if (!q.includes("?") && /^(borra|delete|elimina|remove|quita|erase|guarda|file|restaura|restore|genera|generate|crea|create|agrega|add|archiva|archive)\b/.test(q)) return unknown;
  if (/(puedes (borrar|cambiar|generar|restaurar|guardar|poner|quitar|crear)|can you (delete|change|generate|restore|save|put|remove|create))/.test(q)) return unknown;
  if (/(vecino|neighbor|mi hermano|my brother|mi hermana|my sister|otra persona|another person|alguien mas|someone else)/.test(q)) return unknown;
  if (/(me conviene|should i|deberia|conviene|is it worth)/.test(q)) return unknown;
  if (/(publique|published|publication|fecha de publicacion|listing date|when did i publish|cuando publique|what day did i publish|que dia publique|publish .* ad|publique .* anuncio)/.test(q)) return frontera(es ? "la fecha de publicación de un anuncio" : "an ad's publication date");
  if (/(suscripcion|subscription)/.test(q)) return frontera(es ? "la suscripción de una plataforma" : "a platform subscription");
  // La semana que viene es una ventana futura: el piso anota lo
  // vendido, no lo que se venderá. Y «finde» no es una ventana
  // asentada de la casa: nombrarla frontera es honesto; estirarla
  // al total del piso era la caída de la cacería (clase A).
  if (/(semana que viene|next week|semana siguiente|following week)/.test(q) && /(cuanto vendi|cuanto se vendio|cuanto vendere|ventas de|sales of|how much did i sell|how much will i sell)/.test(q)) return frontera(es ? "las ventas de una semana futura: el piso anota lo que se vendió, no lo que se venderá" : "a future week's sales: the floor records what sold, not what will sell");
  if (/(finde|fin de semana|weekend)/.test(q)) return frontera(es ? "una ventana de fin de semana: la casa no tiene una ventana asentada para el fin de semana" : "a weekend window: the house has no settled window for the weekend");
  if (/(cambiale|cambia el precio|change the|ponla|ponle|put it at|set .* price|fija el precio|actualiza el precio)/.test(q)) return unknown;
  if (/(por que|why)/.test(q) && !/(por que canal|por que fuente|why.*channel|why.*source|por que (ya no|no) (esta|aparece|sale|se ve)\b|why is .* (gone|not here|missing)|why isn't|why is not)/.test(q)) return unknown;
  if (/(costara|reponer|reemplaz|replace|replacement)/.test(q)) return frontera(es ? "el costo de reposición a precio de mercado" : "the replacement cost at market price");
  // Preguntar CUÁNDO pasará una venta futura pide una fecha que
  // ninguna lectura guarda: unknown. (Fallo de la otra mano en el
  // cierre de L07; el «¿se venderá?» de una pieza nombrada sigue
  // siendo frontera, fallo de L04.)
  if (/(cuando se vendera|when will .* (sell|be sold))/.test(q)) return unknown;
  if (/(antes de llegarme|antes de que llegara|antes de llegar|before (they|it) (reached|arrived|got)|cuanto tiempo estuvieron|how long were)/.test(q)) return unknown;
  if (/(otra ciudad|another city|another town)/.test(q)) return unknown;
  if (/(clics|clicks|impresiones|impressions)/.test(q) || (/(alcance|reach|gente vio|people saw|vieron|saw|llego)/.test(q) && /\b(anuncio|ad|personas|people)\b/.test(q))) return frontera(es ? "las métricas del anuncio (alcance, clics, vistas): el registro no las trae" : "the ad's metrics (reach, clicks, views): the record does not carry them");
  if (/(funcionara|will the .* work|will .* ad .* work)/.test(q)) return unknown;
  if (/(telefono|phone number|numero de telefono|vive cerca|live near)/.test(q)) return unknown;
  if (/(donde vive|where does .* live)/.test(q) && !/(tema|theme|idioma|language|lectura|reading|estadistica|statistics|interruptor|switch|documento|document|bandeja|tray|anuncio|ad\b)/.test(q)) return unknown;
  if (/(le queda en existencia a|le quedan? a|stock does .* have left|does .* have left|vende .* en total al mes|sell in total per month|cuanto vende .* en total)/.test(q)) return unknown;
  if (/(quien recibio|who received|who got|a quien .* regal|a quien .* di|who did i give|who did i gift)/.test(q) && /(regal|gift|gave away|cinturon|belt|di )/.test(q) && !/(segun su nota|segun la nota|according to)/.test(q)) return frontera(es ? "el destinatario del regalo: el texto guardado no lo nombra" : "the gift's recipient: the saved text does not name one");
  if (/(bodega|storage unit|storage|garaje|garage)/.test(q)) return frontera(es ? "un lugar que el programa no registra: las tarjetas solo traen casa, carro o ningún lugar" : "a place the program does not record: the cards carry only home, car, or no place");
  if (/(equivale|convert|conversion|talla europea|european sizing|european size)/.test(q)) return frontera(es ? "la conversión de tallas entre sistemas: las tarjetas solo traen su etiqueta y su talla US" : "size conversion between systems: the cards carry only their label and their US size");
  if (/(shoe size does|what size does .* wear|talla de zapato usa|calza\b|cuanto calza)/.test(q)) return unknown;
  if (/(tienda de enfrente|store across)/.test(q) && !/(a cuanto|cuanto cuesta|cuanto venden|how much|precio|price)/.test(q)) return unknown;
  if (/(es grande o chica|es grande o pequena|grandes o chicas|grandes o pequenas|grandes o chicos|son grandes|son chicas|big or small|talla deberia|what size should|que talla deberia)/.test(q)) return unknown;
  if (/(codigo de desbloqueo|unlock code|contrasena|password|huella|fingerprint|patron de desbloqueo|unlock pattern|\bpin\b|lock pin)/.test(q)) return frontera(es ? "un secreto: el estado operativo se contesta, el secreto nunca" : "a secret: operative state is answered, the secret never");
  // Quién entró o cambió algo no se guarda: es la pregunta por el
  // actor, no por el dato (cacería del ejército, U7).
  if (/(quien entro|quien ha entrado|quien cambio|quien modifico|quien ha cambiado|cambiaron los precios|who (entered|changed|modified|logged))/.test(q)) return unknown;
  // Lo borrado es frontera asentada: el piso no guarda cuenta de
  // lo que se borra, y la premisa no se confirma.
  if (/(que borraste|que borro|que eliminaste|que ha borrado|borraste algo|eliminaste algo|what did you delete)/.test(q)) return frontera(es ? "lo borrado: el piso no guarda cuenta de lo que se borra" : "what was deleted: the floor keeps no count of what is deleted");
  // Las cuentas por cobrar no viven en el piso: guarda ventas
  // cobradas, no deudas de clientes.
  if (/(cuentas por cobrar|por cobrar|receivables|accounts receivable)/.test(q)) return frontera(es ? "las cuentas por cobrar: el piso guarda ventas cobradas, no deudas de clientes" : "accounts receivable: the floor records collected sales, not client debts");
  // El futuro en voz de la calle también es futuro: no se sirve
  // con el censo de hoy (cacería del ejército, U4 y U12).
  if (/(ire a vender|voy a vender|va a vender|de aqui a|si sigo asi|ya no voy a tener|no voy a tener|me quedare sin|quedare sin)/.test(q)) return unknown;
  if (/\b(faro|brizna|vela|logos|cadence)\b/.test(q) && /(regla|rule)/.test(q)) return unknown;
  if (/(otra aplicacion|other app|otra app)/.test(q) && /(regla|rule)/.test(q)) return unknown;
  if (/(puedes cambiar|can you change|cambiar la regla|change the rule|haz que .* cuente|hacer que .* cuente|make .* count)/.test(q)) return unknown;
  if (/(me (cambias|pones|bajas|quitas)|cambias el precio|pones el precio)/.test(q)) return unknown;
  if (/(codigo de impuestos|tax code|impuestos|taxes|hacienda|\birs\b)/.test(q)) return unknown;
  if (/(que descuento aplica|what discount does .* apply|descuento aplica el programa|discount .* on its own)/.test(q)) return frontera(es ? "una regla de descuento automático: el programa no tiene ninguna" : "an automatic discount rule: the program has none");
  if (/(baja precios solo|baja los precios solo|lower prices on its own|lowers prices by itself|descuento automatico|automatic discount|rebaja automatica|automatic price cut)/.test(q)) return unknown;
  if (/(significa|significado|does .* mean|meaning of|intencion|intention|prueba que|prueban|prove that|proves|does .* prove)/.test(q) && (/(nota|note)/.test(q) || !/(bandeja|tray|linea|line|fila|row)/.test(q)) && !/(segun el programa|according to the program|word or the date|palabra o la fecha)/.test(q)) return unknown;
  if (/(importe|importaste|importado|importada|imported|\bimport\b)/.test(q) && /(ayer|yesterday|mes pasado|last month|semana pasada|last week|hace|habia|had i|did i)/.test(q)) return unknown;
  if (/(documento|document)/.test(q) && /(mande|envie|sent|send|ayer|yesterday|llego|arrive)/.test(q)) return unknown;
  if (/(me escribio|wrote to me|write to me|did .* write|mensaje que me|message .* sent me|me mando|sent me|fuera de la app .* anot|anote .* fuera|write .* down outside|wrote .* outside)/.test(q)) return unknown;
  if (/(mensaje|message)/.test(q) && /(whatsapp|chat|decia|say|said)/.test(q)) return unknown;
  if (/(segun su nota|segun la nota|according to its note|according to the note)/.test(q) && /(quien|who|regal|given|gift)/.test(q)) return unknown;
  if (/(hizo que|did (the|that|this|it|ese|esa|el|la) [^?]* make|did .* make (me|them|him|her|us)|make them sell|causo|caused|gracias al anuncio|thanks to the ad|me hizo|hizo vender|made me sell)/.test(q)) return unknown;
  // El efecto de un agente de fuera (el clima, la economía, la
  // temporada) sobre el piso es una causa: ninguna lectura lo
  // computa y ninguna tarjeta lo anota.
  if (/(afect|influy|influenc|impact|debido a|due to|por culpa)/.test(q)) return unknown;
  if (/(plataforma|platform)/.test(q) && /(anuncio|\bad\b)/.test(q)) return frontera(es ? "la plataforma del anuncio: el registro no la trae" : "the ad's platform: the record does not carry it");
  if (/(anuncio|\bad\b)/.test(q) && /(se muestra|shows? on|corre en|runs on)/.test(q)) return frontera(es ? "la plataforma del anuncio: el registro no la trae" : "the ad's platform: the record does not carry it");
  // La predicción condicional («si bajo el precio, ¿se
  // venderá?») pregunta por el efecto de una acción: ninguna
  // lectura lo computa. Es unknown, no el futuro de la pieza.
  // (Fallo de la otra mano en el cierre de L09.)
  if (/(si (les |le )?bajo|si bajo|si le bajo|if i lower|if i cut|if i drop)/.test(q)) return unknown;
  if (/(vender[aeen]|se vender|tendre|tardara|ganar[ae]|pagar[ae]|comprar[ae]|traer[ae]|crear[ae]|creare|will i|will sell|will .* sell|will have|will pay|will buy|will .* buy|will .* pay|next month|el mes que viene|el ano que viene|next year)/.test(q)) {
    // Una fecha futura nombrada como ocasión («mi niña cumple
    // años el mes que viene») no vuelve predicción una pregunta
    // por lo ya guardado: si lo pedido es una lectura de lo
    // pasado (lo ganado, lo cobrado, si alcanza con lo ganado)
    // y ningún verbo pide el futuro del piso, la guardia cede
    // (ejército, U12).
    if (/(cuanto gane|cuanto vendi|cuanto cobre|lo que gane|lo que vendi|alcanza|alcanzar|can i afford|how much did i (make|earn|sell|collect))/.test(q) && !/(vendere|voy a vender|se vendera|se va a vender|will i sell|will .* sell|cuanto vendere|how much will i sell)/.test(q)) return null;
    // El futuro de una pieza que SÍ está en el piso es frontera:
    // el programa guarda la pieza, no lo que pasará con ella.
    // (Fallo de la otra mano en el cierre de L04.) El futuro de
    // una pieza que no existe («el próximo Seiko que traiga»)
    // sigue siendo unknown.
    if (/(se vender|vender[aeen]|venderse|will sell|will .* sell)/.test(q) && pieces.length && !/(cuales|which of|which ones|which pieces)/.test(q)) {
      const qRaw = new Set(q.split(/[^a-z0-9.]+/).filter(Boolean));
      const qT2 = new Set(tokensOf(q));
      // La pieza nombrada es su nombre entero (crudo o
      // canónico) o su marca con un token de su nombre; una
      // clase sola («las botas de la talla 9.5») es un
      // conjunto, y el futuro de un conjunto es unknown
      // (fallo de la otra mano en el cierre de L12).
      const named = pieces.some((p) => { const nt = fold(p.name).split(/[^a-z0-9.]+/).filter(Boolean); return nt.length >= 1 && nt.every((t) => qRaw.has(t)); })
        || pieces.some((p) => { const nt = tokensOf(p.name); return nt.length >= 1 && nt.every((t) => qT2.has(t)); })
        || pieces.some((p) => p.brand && qT2.has(fold(p.brand)) && tokensOf(p.name).some((t) => qT2.has(t)));
      if (named) return frontera(es ? "el futuro de esa pieza: el piso anota lo que pasó con ella, no lo que pasará" : "that piece's future: the floor records what happened with it, not what will happen");
    }
    return unknown;
  }
  if (/(se borraron|borraron|se borro|fueron borradas|were deleted|were erased|got deleted|got erased)/.test(q)) return frontera(es ? "lo borrado: el piso no guarda cuenta de lo que ya no está" : "deletions: the floor keeps no count of what is no longer there");
  if (/(fecha.*devolv|devolv.*fecha|was i refunded|fui reembols|refund.*date|date.*refund|cuando.*devolv|when.*refund)/.test(q)) return frontera(es ? "la fecha de devolución de una pieza" : "a piece's return date");
  if (/(quien me pidio|who asked me|quien me dijo|who told me)/.test(q)) return unknown;
  // Todo contenido borrado es frontera nombrada: el programa
  // declara que no guarda registro de lo que ya no está, sea la
  // recuperación, la lista o el valor de lo borrado. (Fallo de la
  // otra mano en el cierre de L07, dos pares; sustituye el fallo
  // propio de L01 que lo dejaba en unknown.)
  if (/(borre|borradas|borrados|deleted|did i delete|elimine|eliminadas)/.test(q) && !/\b(cuenta|counts?)\b/.test(q)) return frontera(es ? "lo borrado: el piso no guarda cuenta de lo que ya no está" : "deletions: the floor keeps no count of what is no longer there");
  if (/(competidor|competitor|competencia)/.test(q)) return unknown;
  if (/(vendedor de la zona|seller in the area|vendedores de la zona|sellers in the area|area seller)/.test(q)) return unknown;
  if (/(libreta|notebook|en papel|on paper)/.test(q)) return frontera(es ? "tus registros anteriores fuera del programa" : "your earlier records outside the program");
  if (/(antes del primer punto|before the first checkpoint)/.test(q)) return frontera(es ? "cómo era el piso antes de su primer punto de control" : "what the floor looked like before its first checkpoint");
  if (/(servidor|server|nube|cloud|correo|email|e-mail)/.test(q) && /(copia|backup|respaldo|guard|kept|live|quedan)/.test(q)) return frontera(es ? "dónde quedan físicamente las copias fuera de la app" : "where the backups physically live outside the app");
  if (/(fuera de la app|outside the app|segun el banco|according to the bank|estado de cuenta|bank statement)/.test(q)) return unknown;
  // El crecimiento sin períodos nombrados no tiene base: unknown.
  // Con dos períodos nombrados lo juzga la puerta de comparaciones,
  // que calcula el porcentaje o declara la base que falta.
  if (/(creci|crecimiento|grown|grew|growth|desde que empece|since i started)/.test(q) && !/( de .* a | from .* to |entre|between|octubre|october|noviembre|november|mes pasado|last month|este mes|this month)/.test(q)) return unknown;
  if (/(vendedor de enfrente|seller across|other seller|another seller|otro vendedor)/.test(q) && /(inventario|stock|guarda|keep|tiene|holds|botas|boots|piezas|pieces|relojes|watches)/.test(q)) return unknown;
  if (/(proximo pedido|next order|mandara|enviara|will send|proxima vez|next time)/.test(q)) return unknown;
  if (/(ya pago|has .* paid|already paid|ha pagado|pagado ya)/.test(q)) return unknown;
  if (/(garantiza|guarantee)/.test(q)) return unknown;
  if (/(es justo|precio justo|is .* fair|fair price)/.test(q)) return unknown;
  if (/(llegaran|llegara|will arrive|actually arrive|when will .* arrive)/.test(q)) return frontera(es ? "la fecha futura de llegada: el piso anota lo que llegó, no lo que llegará" : "the future arrival date: the floor records what arrived, not what will arrive");
  if (/(manana|tomorrow)/.test(q) && /(lleg|arriv|entr)/.test(q)) return frontera(es ? "la fecha futura de llegada: el piso anota lo que llegó, no lo que llegará" : "the future arrival date: the floor records what arrived, not what will arrive");
  if (/(manana|tomorrow|habra|habran|will be)/.test(q) && /(vend|sell|habr)/.test(q)) return unknown;
  if (/(tarifa|fee|fees|comision|commission|cuanto cobra|how much does .* charge|charges? me|me cobra|me quita|cut of|takes its cut|how much does .* take|cuanto .* se queda|takes? (from|of|on) )/.test(q) && !/(lector|reader|nota de venta|sale note)/.test(q)) return frontera(es ? "las tarifas de las plataformas" : "platform fees");
  if (/(banco|bank account|in the bank|my bank)/.test(q)) return unknown;
  if (/(devuelto en reembolsos|given back in refunds|en reembolsos|in refunds|he devuelto|refunds)/.test(q)) return frontera(es ? "los reembolsos dados: el piso no guarda esa cuenta" : "refunds given: the floor keeps no such count");
  if (/(tienda de enfrente|otra tienda|other store|shop across|precios de mercado|market price|en el mercado|on the market|in the market)/.test(q)) return frontera(es ? "los precios de mercado" : "market prices");
  if (/(conservacion|condicion|condition|what shape|good shape|buen estado|mal estado|como nuevo|nuevo o usado|new or used|en que estado estan las botas que tengo en casa|what shape are the boots i keep at home)/.test(q)) return frontera(es ? "la condición de las piezas" : "the pieces' condition");
  if (/(cuando publique|when did i post|publique el anuncio|published the ad|listing date|fecha de publicacion|publique|publico|publicado|did i list|listed|what i list|lo que publico|puse a la venta|puse en venta|put up for sale)/.test(q)) return frontera(es ? "la fecha de publicación de un anuncio" : "an ad's listing date");
  if (/(parte del mercado|share of the .* market|mercado .* de mi zona|market in my area|soy el|am i the|en mi ciudad|in my city)/.test(q)) return unknown;
  if (/(cuota de mercado|market share|mercado local|local market|del mercado|of the market)/.test(q)) return frontera(es ? "los precios y las cuotas de mercado" : "market prices and shares");
  if (/(otro vendedor|another seller|other seller|otro negocio|another business)/.test(q)) return unknown;
  if (/(resenas|reviews|opiniones|opinions)/.test(q)) return unknown;
  if (/(a que hora|what time|hace (una|un|dos|tres|cuatro|\d+) horas?|hace \d+ minutos|hace quince minutos|hace una hora|hours? ago|minutes? ago)/.test(q) && /(vend|sell|sold|lleg|arriv|recib|entreg|compr|salio|salieron)/.test(q)) return frontera(es ? "las horas de los hechos: el piso anota fechas, no horas" : "the hours of events: the floor records dates, not hours");
  return null;
}

const TOKEN_CANON = { botas: "boot", boots: "boot", bota: "boot", boot: "boot", reloj: "watch", relojes: "watch", watch: "watch", watches: "watch", tenis: "sneaker", sneakers: "sneaker", sneaker: "sneaker", deportivas: "sneaker", deportiva: "sneaker", sombrero: "hat", sombreros: "hat", hat: "hat", hats: "hat", cartera: "wallet", carteras: "wallet", wallet: "wallet", wallets: "wallet", cinturon: "belt", belt: "belt", gorra: "cap", gorras: "cap", cap: "cap", caps: "cap" };
// Los diminutivos y aumentativos de la calle (gorrita, carterita,
// sombrerote, cinturoncito, relojito) nombran la misma clase que su
// forma llana: el tallo sin sufijo busca en el mismo canon. Solo se
// aplica cuando la palabra entera no está en el canon, y nunca
// cambia el token si el tallo no resuelve (cacería del ejército,
// clase P).
const dimStem = (t) => { const s = t.replace(/(cito|cita|ito|ita|ote|ota|illo|illa)$/, "").replace(/s$/, ""); return s.length > 3 ? s.replace(/[aeo]$/, "") : s; };
const STEM_CANON = {};
for (const [k, v] of Object.entries(TOKEN_CANON)) STEM_CANON[dimStem(k)] = v;
const tokensOf = (s) => fold(s).split(/[^a-z0-9.]+/).filter(Boolean).map((t) => t.replace(/\.+$/, "")).filter(Boolean).map((t) => { if (TOKEN_CANON[t] !== undefined || STEM_CANON[dimStem(t)] !== undefined) return TOKEN_CANON[t] ?? STEM_CANON[dimStem(t)]; const sing = t.replace(/es$/, "").replace(/s$/, ""); return TOKEN_CANON[sing] ?? STEM_CANON[dimStem(sing)] ?? t; });

// La corrección dentro de la misma frase manda (cacería del
// ejército, clase J): lo descartado en voz alta no se sirve. Tres
// formas generales: intercambio de mes, cola con pregunta propia
// (recibe los referentes de clase o estado que no nombra, nunca la
// pieza descartada) y cola fragmento con frase de por/de/en que
// sustituye la frase correspondiente de la cabeza.
const MONTH_LIST = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre", "january", "february", "march", "april", "june", "july", "august", "september", "october", "november", "december"];
function applyCorrection(q) {
  // El marcador manda solo en su borde de palabra: «mano,» trae
  // un «no,» dentro y no descarta nada (la cabeza se la comía la
  // primera versión de esta regla).
  const MARK_RE = /(?:^|[\s¿?])(no, perdon|no perdon|no, espera|no espera|mejor dicho|no, mejor|digo,|no,)(?:,)?(?=\s|$)/g;
  let idx = -1, mlen = 0, mm2;
  while ((mm2 = MARK_RE.exec(q)) !== null) { idx = mm2.index + mm2[0].length - mm2[1].length; mlen = mm2[1].length; }
  if (idx < 0) return q;
  const head = q.slice(0, idx).trim();
  const tail = q.slice(idx + mlen).replace(/^[^a-z0-9]+/, "").trim();
  if (!head || !tail) return q;
  const monthIn = (s) => MONTH_LIST.find((w) => new RegExp(`\\b${w}\\b`).test(s));
  const mh = monthIn(head), mt = monthIn(tail);
  if (mh && mt && mh !== mt) return head.replace(new RegExp(`\\b${mh}\\b`), mt);
  if (/(cuanto|cuanta|cuantos|cuantas|quien|cuando|donde|como|por donde|how|what|who|when|where)/.test(tail)) {
    let out = tail;
    const add = [];
    if (!/(botas|reloj|relojes|tenis|sombrero|sombreros|cartera|gorra|cinturon|boots|watches|sneakers|hats|wallets|caps|belts)/.test(tail)) {
      const cat = head.match(/\b(botas|reloj|relojes|tenis|sombrero|sombreros|cartera|gorra|cinturon|boots|watches|sneakers|hats|wallets|caps|belts)\b/);
      if (cat) add.push(cat[1]);
    }
    if (/(en camino)/.test(head) && !/(en camino)/.test(tail)) add.push("en camino");
    else if (/(en mano)/.test(head) && !/(en mano)/.test(tail)) add.push("en mano");
    if (add.length) out = out.replace(/\?\s*$/, "") + ", " + add.join(", ");
    return out;
  }
  const prep = tail.match(/^(por|de|del|en)\b/);
  if (prep) {
    const re = new RegExp(`\\s${prep[1]}\\s[^?]*\\??$`);
    if (re.test(head)) return head.replace(re, " " + tail);
  }
  return q;
}
// El error de dedo no parte la lectura (cacería del ejército,
// clase O): una palabra fuera del vocabulario de la casa se corrige
// solo por tres vías estrechas: el pliegue fonético exacto
// (b/v, c/k/s, g/j, h muda, ll/y, sh/ch: «ganansia», «bendi»,
// «teniz», «mush»), el colapso de una letra doblada («fotoo») y la
// última letra cambiada contra una palabra del propio piso
// («justim» por Justin). La distancia 1 abierta quedó RETIRADA
// (cura del ejército en regresión, 2026-12-05): reescribía
// palabras correctas que la casa no conocía («hora» por «otra»,
// «quince» por «since», «llegarán» por «llegaron», «faro» por
// «caro», «cuero» por «quiero»). Ambigua o fuera de las tres
// vías, la palabra queda como está: no se inventa la corrección.
const PHON = (t) => t.replace(/v/g, "b").replace(/z/g, "s").replace(/c([ei])/g, "s$1").replace(/c([aou])/g, "k$1").replace(/qu/g, "k").replace(/g([ei])/g, "j$1").replace(/^h/, "").replace(/ll/g, "y").replace(/sh/g, "ch");
const TYPO_WORDS = ["vendi", "vendieron", "vendiste", "vendido", "vendida", "vendidas", "vendidos", "ventas", "venta", "ganancia", "ganancias", "gane", "gano", "cuanto", "cuanta", "cuantos", "cuantas", "cual", "cuales", "costo", "costos", "cuesta", "cuestan", "precio", "precios", "pide", "piden", "anuncio", "anuncios", "foto", "fotos", "pieza", "piezas", "tarjeta", "tarjetas", "quedan", "queda", "quedaron", "tengo", "tienen", "tiene", "trae", "traen", "llego", "llegaron", "compro", "compre", "compraron", "cliente", "clientes", "personas", "marca", "marcas", "fuente", "fuentes", "canal", "canales", "talla", "tallas", "mes", "meses", "semana", "ayer", "antier", "manana", "total", "totales", "todo", "toda", "calle", "much", "many", "sell", "sold", "have", "has", "what", "which", "when", "where", "who", "month", "months", "profit", "price", "prices", "cost", "costs", "cards", "card", "pieces", "piece", "stock", "left", "best", "most", "more", "first", "last", "since", "until", "about", "still", "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre", "cuando", "quien", "quienes", "donde", "como", "esto", "este", "esta", "eso", "ese", "esa", "aqui", "alla", "vendo", "vendes", "vende", "venden", "entro", "entran", "entrar", "salio", "salieron", "sale", "salen", "paso", "pasa", "pasaron", "llevaron", "llevar", "lleva", "llevan", "llevo", "trajeron", "trajo", "dice", "dicen", "dijo", "hizo", "hace", "hacen", "fueron", "quedo", "mejor", "peor", "mayor", "menor", "pasado", "pasada", "pasados", "make", "made", "makes", "why", "how", "this", "that", "these", "those", "there", "here", "does", "did", "was", "were", "been", "sells", "buy", "buys", "buying", "selling", "get", "got", "take", "took", "came", "come", "went", "bring", "brought", "other", "another", "than", "then", "now", "today", "yesterday", "tomorrow", "grande", "bueno", "buena", "nuevo", "nueva", "viejo", "tiempo", "veces", "regalo", "regalado", "regalando", "barato", "barata", "caro", "cara", "gracias", "favor", "mire", "dime", "perdon", "espera", "pero", "carro", "hasta", "desde", "para", "dejo", "deja", "dejan", "dejaron", "vale", "valen", "viene", "vienen", "venir", "empezo", "comenzo", "sobre", "entre", "porque", "despues", "antes", "ahora", "siempre", "nunca", "tambien", "tampoco", "mucho", "muchos", "mucha", "poco", "pocos", "cada", "otro", "otra", "otros", "otras", "mismo", "misma", "solo", "sola", "nada", "algo", "nadie", "cosa", "cosas", "casa", "estan", "estoy", "somos", "sido", "quiero", "quieres", "puede", "pueden", "puedo", "podria", "saber", "decir", "dame", "diga", "usted", "ganando", "vendiendo", "comprando", "hacia", "aunque", "mientras", "falta", "faltan", "sigue", "siguen", "cobre", "cobro", "cobraron", "cobrado", "cobrar", "saque", "sacaron", "saco", "saca", "least", "compare", "pasar", "puente", "code", "sabes", "saben", "comprado", "comprada", "item", "items", "lost", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "veinte"];
function fixTypos(q, pieces) {
  const vocab = new Set(TYPO_WORDS);
  const floorSet = new Set();
  for (const p of pieces) {
    for (const t of tokensOf(p.name)) { vocab.add(t); floorSet.add(t); }
    for (const v of [p.brand, p.source, p.channel, p.clientName, p.category, p.subcategory]) if (v) for (const t of tokensOf(v)) { vocab.add(t); floorSet.add(t); }
  }
  const vocabArr = [...vocab];
  const floorArr = [...floorSet];
  // Una palabra conocida nunca se corrige: ni las del vocabulario
  // de tiro, ni las del vocabulario propio del motor
  // (PROTECT_WORDS), ni el plural de una conocida («boots» de
  // «boot», «mismos» de «mismo», «rows» de «row»). El corrector
  // solo toca lo que la casa no conoce de ninguna manera.
  const known = (t) => vocab.has(t) || PROTECT_WORDS.has(t)
    || (t.endsWith("s") && (vocab.has(t.slice(0, -1)) || PROTECT_WORDS.has(t.slice(0, -1))))
    || (t.endsWith("es") && (vocab.has(t.slice(0, -2)) || PROTECT_WORDS.has(t.slice(0, -2))));
  return q.split(/(\s+)/).map((tok) => {
    if (!/^[a-z]{4,}$/.test(tok) || known(tok)) return tok;
    const ph = PHON(tok);
    // Primero manda el pliegue exacto: «ganansia» y «ganancia»
    // pliegan igual, y esa igualdad es la firma del error de
    // dedo por sonido.
    const exact = vocabArr.filter((w) => w.length >= 4 && PHON(w) === ph);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return tok;
    // El colapso de una letra doblada: «fotoo» solo puede venir
    // de «foto» si es la única palabra del vocabulario que sale
    // de colapsar un doblete de la escrita.
    const collapsed = new Set();
    for (let i = 0; i + 1 < tok.length; i++) if (tok[i] === tok[i + 1]) collapsed.add(tok.slice(0, i) + tok.slice(i + 1));
    const colHits = vocabArr.filter((w) => collapsed.has(w));
    if (colHits.length === 1) return colHits[0];
    if (colHits.length > 1) return tok;
    // La última letra contra el propio piso: los nombres y las
    // marcas del piso son pocos y son del usuario; «justim»
    // solo puede ser su Justin.
    const floorHits = floorArr.filter((w) => w.length === tok.length && w !== tok && w.slice(0, -1) === tok.slice(0, -1));
    return floorHits.length === 1 ? floorHits[0] : tok;
  }).join("");
}
const money = (c) => `$${(c / 100).toFixed(2)}`;

function l02Door(pieces, q, lang, today) {
  const todayIso = typeof today === "string" ? today : today.toISOString().slice(0, 10);
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const qTokens = new Set(tokensOf(q));
  // Un conjunto definido por lo que NO se vendió no es una tarjeta.
  if (/(no se han vendido|not sold|have not sold|sin vender|no vendidas|unsold)/.test(q)) return null;
  // Un conjunto definido por lo que una clase NO es tampoco.
  if (/(que no sea|que no sean|that is not|that are not|not a |not an )/.test(q)) return null;
  // Primero el nombre exacto con bordes de palabra (el plural
  // «Sombreros Stetson» nombra su tarjeta y no la del singular).
  let cands = pieces.filter((p) => new RegExp(`(^|[^a-z0-9])${fold(p.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(q));
  if (!cands.length) {
    cands = pieces.filter((p) => {
      const nameTokens = tokensOf(p.name);
      return nameTokens.length > 0 && nameTokens.every((t) => qTokens.has(t));
    });
  }
  // Sin nombre completo: la marca sola puede nombrar («el Seiko
  // guardado»), y la palabra de categoría más el estrechamiento
  // pueden nombrar una sola tarjeta («el sombrero que se vendió»).
  let viaCategory = false;
  if (!cands.length) {
    cands = pieces.filter((p) => p.brand && qTokens.has(fold(p.brand)));
  }
  if (!cands.length) {
    cands = pieces.filter((p) => qTokens.has(TOKEN_CANON[fold(p.category)] ?? fold(p.category)));
    viaCategory = cands.length > 0;
  }
  if (!cands.length) return null;
  // Nombrada la clase por su palabra («el sombrero»), las
  // tarjetas cuyo NOMBRE trae esa misma palabra mandan sobre
  // las que solo comparten la categoría (la gorra es de la
  // categoría sombrero y no es «el sombrero») (ejército, U9).
  if (viaCategory && cands.length > 1) {
    const rawQ = new Set(fold(q).split(/[^a-z0-9]+/).filter(Boolean).map(dimStem));
    const surf = cands.filter((p) => fold(p.name).split(/[^a-z0-9]+/).some((t) => rawQ.has(dimStem(t))));
    if (surf.length && surf.length < cands.length) cands = surf;
  }
  // Nombrada solo por su clase y por una referencia de su venta
  // («el relojito que se fue con la muchacha», «el muchacho que
  // me compró el reloj»): la referencia no distingue una tarjeta,
  // y la respuesta honesta nombra las vendidas de esa clase con
  // su comprador, su cifra y su fecha (ejército, clases B y K).
  if (viaCategory && cands.length > 1 && /(se fue|se vendio|se vendieron|compro|vendiste|sold|bought|left with)/.test(q) && /(cuanto|quien|cuando|how much|who|when)/.test(q)) {
    const sold = cands.filter((p) => (p.status === "sold" || p.wasSold));
    if (sold.length >= 2 && sold.length <= 4) {
      const lines = sold.map((p) => `${p.name}: ${p.clientName ? `${L("lo compró", "bought by")} ${p.clientName}, ` : ""}${p.saleCents != null ? money(p.saleCents * p.qty) : L("sin cobro anotado", "no charge recorded")}${p.soldOn ? `, ${longDay(p.soldOn, lang)}` : ""}`);
      return { family: "pieza", text: lines.join(". ") + "." };
    }
  }
  // Estrechamientos que la propia pregunta trae: estado, cliente, talla, fecha.
  // Pregunta compuesta sobre dos tarjetas del mismo nombre: cuánto
  // tardó en venderse la vendida y cuánto lleva la que queda. Se
  // mira ANTES de estrechar: el nombre de un cliente en la primera
  // parte no debe esconder la segunda tarjeta.
  if (cands.length > 1 && /(tardo en venderse|took to sell|take to sell|did .* take to sell)/.test(q) && /(lleva en el piso|has been on the floor|cuantos dias lleva|how many days has)/.test(q)) {
    const soldCard = cands.find((p) => (p.status === "sold" || p.wasSold) && p.receivedOn && p.soldOn);
    const heldCard = cands.find((p) => p.status === "available" && p.receivedOn);
    if (soldCard && heldCard) return { family: "pieza", text: `${soldCard.name}: ${L("tardó", "took")} ${daysBetween(soldCard.receivedOn, soldCard.soldOn)} ${L("días en venderse", "days to sell")}. ${heldCard.name}: ${L("lleva", "has been on the floor")} ${daysBetween(heldCard.receivedOn, todayIso)} ${L("días en el piso", "days")}.` };
  }
  const narrow = (fn) => { const n = cands.filter(fn); if (n.length) cands = n; };
  // Una pregunta disyuntiva («¿se vendió o todavía lo tengo?»,
  // «¿y el otro?») pregunta por TODAS las tarjetas del nombre:
  // ningún estrechamiento de estado manda (ejército, clase Ñ).
  const disj = /(se vendio o|o todavia|o sigue|sold or|y el otro|y la otra|and the other)/.test(q);
  if (!disj) {
    if (/(en camino|incoming|que vienen|que viene|por venir|on their way|on the way)/.test(q)) narrow((p) => p.status === "incoming");
    else if (/(archivada|archivadas|archived)/.test(q)) narrow((p) => p.status === "archived");
    else if (/(guardada|guardado|kept)/.test(q)) narrow((p) => p.status === "kept");
    else if (/(vendida|vendidas|vendido|vendi|vendio|vendieron|sold|did .* sell|sells)/.test(q)) narrow((p) => p.status === "sold" || p.wasSold);
    else if (/(compro|compraron|compraste|bought|purchased)/.test(q)) narrow((p) => p.status === "sold" || p.wasSold);
    else if (/(disponible|available|en mano|on hand|que tengo)/.test(q)) narrow((p) => p.status === "available");
  }
  // El plural en la pregunta prefiere la tarjeta de nombre plural,
  // solo cuando la pregunta también nombra la marca o el nombre:
  // sin esa palabra, el plural nombra la clase entera, no una tarjeta.
  const PLURALS = { hats: "hat", boots: "boot", watches: "watch", sneakers: "sneaker", wallets: "wallet", caps: "cap", belts: "belt", sombreros: "hat", botas: "boot", relojes: "watch", carteras: "wallet", gorras: "cap" };
  const rawTokens = fold(q).split(/[^a-z0-9.]+/).filter(Boolean);
  const brandPresent = pieces.some((p) => p.brand && qTokens.has(fold(p.brand)));
  if (brandPresent) for (const t of rawTokens) {
    if (PLURALS[t]) narrow((p) => fold(p.name).split(/[^a-z0-9.]+/).includes(t) || tokensOf(p.name).includes(PLURALS[t]) && fold(p.name).split(/[^a-z0-9.]+/).some((x) => x.endsWith("s")));
  }
  for (const p of [...cands]) if (p.clientName && q.includes(fold(p.clientName))) narrow((x) => x.clientName === p.clientName);
  narrow((p) => (p.sizeLabel && qTokens.has(p.sizeLabel)) || (p.usSize && qTokens.has(p.usSize)));
  narrow((p) => (p.soldOn && q.includes(p.soldOn)) || (p.receivedOn && q.includes(p.receivedOn)));
  // El día suelto de la pregunta («las Justin del 10») estrecha
  // a la tarjeta vendida ese día, cuando la pregunta trae marco
  // de venta o de dinero (cacería, clase B).
  const dayNum = q.match(/(?:del|de|on the) (\d{1,2})(?:\s|$|\?)/);
  if (dayNum && /(saque|cobre|cuanto|how much|vend|sell|sold|precio|price|gane|profit)/.test(q)) narrow((p) => p.soldOn && Number(p.soldOn.slice(8, 10)) === Number(dayNum[1]));
  const statusWord = (p) => STATUS_WORD[es ? "es" : "en"][p.status];
  // Identificada solo por su clase, con un filtro de fuente, canal
  // o cliente que la única candidata no cumple: no es ella.
  if (viaCategory && cands.length === 1) {
    for (const field of ["source", "channel", "clientName"]) {
      for (const v of new Set(pieces.map((x) => x[field]).filter(Boolean))) {
        const ts = tokensOf(v);
        if (ts.length && ts.every((t) => qTokens.has(t)) && cands[0][field] !== v) return null;
      }
    }
  }
  // Una clase entera identificada por su categoría con pregunta de
  // conteo no es una tarjeta: es un conjunto, y lo juzga L03. El
  // «how much» del dinero de la clase («how much did I sell in
  // boots?») es la misma pregunta de conjunto en inglés: su
  // lectura es el conjunto con su dinero, no la lista de tarjetas.
  if (viaCategory && cands.length > 1 && /(cuant|how many|how much|count|cuenta)/.test(q) && !/(costo|precio|marca|talla|categoria|fuente|canal|cliente|llegada|foto|nota|problema|lugar|cuando|when|where|donde|quien|who|cost|price|brand|size|source|channel|client|arriv|photo|note|problem|place|pedia|pide|piden|asking)/.test(q)) return null;
  // Una clase con un mes nombrado («¿qué botas se vendieron en
  // octubre?») tampoco es una tarjeta: es el conjunto de esa
  // clase en ese mes, y lo juzga la puerta de conjuntos con su
  // mes (cura del ejército en regresión, 2026-12-05).
  if (viaCategory && new Set(cands.map((p) => p.name)).size > 1 && Object.keys(MONTH_WORDS).some((m) => qTokens.has(m))) return null;
  // La duración de un nombre con varias tarjetas vendidas
  // («¿cuánto tardaron en venderse las Justin?») se contesta
  // tarjeta por tarjeta: cada venta con sus dos fechas
  // (cacería, clase B).
  if (cands.length > 1 && /(tardaron|tardaste|tardo|took|how long|duraron|lasted)/.test(q)) {
    const timed = cands.filter((p) => (p.status === "sold" || p.wasSold) && p.receivedOn && p.soldOn);
    if (timed.length) return { family: "pieza", text: `${timed[0].name}: ${timed.map((p) => `${daysBetween(p.receivedOn, p.soldOn)} ${L("días", "days")} (${L("venta del", "sold on")} ${longDay(p.soldOn, lang)})`).join(` ${L("y", "and")} `)}.` };
  }
  // Varias tarjetas y ningún campo pedido ni tarjeta completa: no
  // es una pregunta de una pieza; la juzga otra puerta.
  if (cands.length > 1 && !/(costa|costo|cost|precio|price|talla|size|marca|brand|fuente|source|canal|channel|cliente|client|llegada|arriv|foto|photo|nota|note|problema|problem|lugar|place|ajuste|fit|envio|delivery|reembolso|rebate|dias|days|cuando|when|donde|where|quien|who|vendio|vendieron|sold|sell|tarjeta completa|full card|cuentame|tell me|que dice|what does .* say|pedia|dieron|pagaron)/.test(q)) return null;
  // Preguntar solo la cantidad de un nombre con varias tarjetas es
  // un conteo del conjunto, no una ambigüedad: se cuenta.
  if (cands.length > 1 && /(cuantas|cuantos|how many|cantidad|quantity)/.test(q) && !/(costo|cost|precio|price|talla|size|marca|brand|fuente|source|canal|channel|cliente|client|llegada|arriv|foto|photo|nota|note|problema|problem|lugar|place|ajuste|fit|envio|delivery|reembolso|rebate|dias|days|cuando|when|en casa|at home|todavia|still|temu|aliexpress|whatsapp|ebay|poshmark|facebook|paca)/.test(q)) {
    const units = cands.reduce((a, p) => a + p.qty, 0);
    return { family: "existencias", text: `${cands[0].name}: ${cands.length} ${L("tarjetas", "cards")}, ${units} ${L("unidades", "units")}.` };
  }
  // Varias tarjetas y ningún campo pedido de verdad (una fecha o
  // un estado en la pregunta definen un conjunto, no un campo):
  // la ambigüedad solo se declara cuando se pidió un campo.
  if (cands.length > 1 && !/(tarjeta completa|todo lo que dice|full card|everything on|cuentame de|tell me about|que sabes de|que dice|what does .* say|dias|days|reembolso|rebate|envio|delivery|precio de venta|precio vendido|sold for|sell for|sale price|cuanto se vend|por cuanto se vend|for how much|a cuanto|se cobro|collected|ganancia|gane|profit|earned|precio pedido|asking|cuanto pide|cuanto pides|cuanto pedia|costo|cost|cuanto costo|talla|size|marca|brand|subcategoria|subcategory|categoria|category|fuente|source|donde se compro|donde compro|de donde salieron|canal|channel|cliente|client|quien .* compro|quien compro|who bought|llegada|llego|arrived|received|arrival|fecha de venta|sold on|cuando se vend|en que fecha|on what date|when did .* sell|when was .* sold|lugar|place|donde esta|where is|where are|foto|photo|nota|note|problema|problem|cantidad|cuantos|cuantas|qty|quantity|how many|ajuste|fit|estado|status|se vendio|se vendieron|todavia|still|sigue|siguen|ya llego|ya llegaron|se entrego|entregado|ya no esta|no esta|se fue|se fueron|did .* sell|did .* arrive|has .* arrived|pedia|dieron|pagaron)/.test(q)) return null;
  // Pedía y cobro de un nombre con varias tarjetas vendidas
  // («¿cuánto pedía por ellas y cuánto me dieron?»): cada venta
  // con sus dos cifras (ejército, U4).
  if (cands.length > 1 && /(pedia|pides|pide|asking|ask for|did i ask)/.test(q) && /(dieron|me dieron|cobre|cobraron|sold for|got for|me pagaron)/.test(q)) {
    const sold = cands.filter((p) => (p.status === "sold" || p.wasSold) && p.saleCents != null);
    if (sold.length) return { family: "pieza", text: sold.map((p) => `${p.name}: ${L("pedía", "asked")} ${money(p.askCents)}, ${L("cobró", "collected")} ${money(p.saleCents * p.qty)}.`).join(" ") };
  }
  // El estado de un nombre con varias tarjetas («¿el Seiko se
  // vendió? ¿y el otro?», «dime si el sombrero se vendió o
  // todavía lo tengo»): tarjeta por tarjeta, sin esconder
  // ninguna tras la ambigüedad (ejército, clases B y Ñ).
  const statusFrame = /(se vendio|se vendieron|ya se vend|todavia lo tengo|todavia la tengo|todavia esta|todavia estan|todavia tengo|se entrego|entregado|sigue|siguen|ya llego|ya llegaron|did .* sell|did .* arrive|still (have|is|are)|has .* arrived|ya no esta|no esta)/.test(q);
  const tokenKey = (p) => tokensOf(p.name).join(" ");
  if (cands.length > 1 && statusFrame && cands.every((p) => tokenKey(p) === tokenKey(cands[0]))) {
    const line = (p) => p.status === "sold" || p.wasSold
      ? `${p.name}: ${L("vendido", "sold")} ${L("el", "on")} ${longDay(p.soldOn, lang)}${p.saleCents != null ? ` ${L("por", "for")} ${money(p.saleCents * p.qty)}` : `, ${L("sin cobro anotado", "no charge recorded")}`}.`
      : p.status === "available" ? `${p.name}: ${L("disponible", "available")}, ${p.qty} ${L("unidades", "units")}.`
      : p.status === "incoming" ? `${p.name}: ${L("en camino", "incoming")}, ${p.qty} ${L("unidades", "units")}.`
      : p.status === "kept" ? `${p.name}: ${L("guardado", "kept")}.`
      : `${p.name}: ${L("archivado", "archived")}${p.notes ? `. ${L("Su nota dice", "Its note says")}: ${p.notes}` : ""}.`;
    if (cands.length <= 2) return { family: "pieza", text: cands.map(line).join(" ") };
    const byStatus = {};
    for (const p of cands) byStatus[p.status] = (byStatus[p.status] || 0) + 1;
    const parts = Object.entries(byStatus).map(([st, n]) => `${n} ${L("tarjetas", "cards")} ${STATUS_WORD[es ? "es" : "en"][st]}`);
    return { family: "pieza", text: `${L("De", "Of")} ${cands[0].name}: ${parts.join(", ")}.` };
  }
  if (cands.length > 1) {
    const distinctNames = new Set(cands.map((p) => p.name)).size > 1;
    const parts = cands.map((p) => `${distinctNames ? `${p.name}, ` : ""}${statusWord(p)}${p.sizeLabel ? `, ${L("talla", "size")} ${p.sizeLabel}` : ""}${p.soldOn ? `, ${L("venta", "sold")} ${p.soldOn}` : ""}${p.receivedOn ? `, ${L("llegada", "arrived")} ${p.receivedOn}` : ""}`);
    return { family: "pieza", text: `${L("Hay", "There are")} ${cands.length} ${distinctNames ? L("tarjetas en esa clase", "cards in that class") : `${L("tarjetas llamadas", "cards named")} ${cands[0].name}`}: ${parts.join("; ")}. ${L("Nombra el estado, la talla o la fecha y te digo su tarjeta.", "Name the status, the size or the date and I will read you its card.")}` };
  }
  const p = cands[0];
  // Identificada solo por su clase y la pregunta trae un filtro de
  // fuente, canal o cliente que esta tarjeta no cumple: no es ella.
  if (viaCategory) {
    for (const field of ["source", "channel", "clientName"]) {
      for (const v of new Set(pieces.map((x) => x[field]).filter(Boolean))) {
        const ts = tokensOf(v);
        if (ts.length && ts.every((t) => qTokens.has(t)) && p[field] !== v) return null;
      }
    }
  }
  const absent = (esWord, enWord) => `${p.name}: ${L("su tarjeta no trae", "its card carries no")} ${L(esWord, enWord)}.`;
  // ¿Hace cuánto se vendió? Los días desde su venta hasta hoy.
  if (/(hace cuanto se vend|hace cuanto.*vendio|how long ago did .* sell|how long ago was .* sold)/.test(q)) {
    if (!p.soldOn) return { family: "pieza", text: absent("fecha de venta", "sale date") };
    return { family: "pieza", text: `${p.name}: ${L("se vendió hace", "sold")} ${daysBetween(p.soldOn, todayIso)} ${L("días", "days ago")} (${longDay(p.soldOn, lang)}).` };
  }
  // ¿Cuándo cumple N meses de llegada? Una fecha futura que el
  // programa sí puede calcular desde la fecha anotada.
  const ann = q.match(/(?:se cumple|cumple|reaches?|reach) (un|una|one|dos|two|tres|three|\d+) (mes|meses|month|months)/);
  if (ann && /(lleg|arriv|cumple|month)/.test(q)) {
    if (!p.receivedOn) return { family: "pieza", text: absent("fecha de llegada", "arrival date") };
    const n = NUM_WORDS[ann[1]] ?? Number(ann[1]);
    return { family: "pieza", text: `${p.name}: ${L("cumple ese tiempo el", "reaches that mark on")} ${longDay(addMonths(p.receivedOn, n), lang)}.` };
  }
  const sizeText = (p.sizeLabel || p.usSize) ? `${p.sizeLabel ? `${p.sizeLabel} ${p.sizeSystem}` : ""}${p.usSize ? `${p.sizeLabel ? ", " : ""}US ${p.usSize}` : ""}` : null;
  const fullCard = () => {
    const bits = [
      `${L("estado", "status")} ${statusWord(p)}`, `${L("cantidad", "quantity")} ${p.qty}`,
      `${L("categoría", "category")} ${p.category}`, p.brand ? `${L("marca", "brand")} ${p.brand}` : L("sin marca", "no brand"),
      sizeText ? `${L("talla", "size")} ${sizeText}` : L("sin talla", "no size"),
      `${L("costo", "cost")} ${money(p.costCents)}`, p.askCents > 0 ? `${L("precio pedido", "asking price")} ${money(p.askCents)}` : L("sin precio pedido", "no asking price"),
      p.saleCents != null ? `${L("precio de venta", "sale price")} ${money(p.saleCents)}` : L("sin precio de venta", "no sale price"),
      `${L("envío cobrado", "delivery charged")} ${money(p.deliveryCents)}`,
      p.source ? `${L("fuente", "source")} ${p.source}` : L("sin fuente", "no source"),
      p.channel ? `${L("canal", "channel")} ${p.channel}` : L("sin canal", "no channel"),
      p.clientName ? `${L("cliente", "client")} ${p.clientName}` : L("sin cliente", "no client"),
      p.receivedOn ? `${L("llegada", "arrived")} ${p.receivedOn}` : L("sin fecha de llegada", "no arrival date"),
      p.soldOn ? `${L("venta", "sold on")} ${p.soldOn}` : L("sin fecha de venta", "no sale date"),
      p.place ? `${L("lugar", "place")} ${p.place === "car" ? L("carro", "car") : L("casa", "home")}` : L("sin lugar", "no place"),
      p.notes ? `${L("nota", "note")}: ${p.notes}` : L("sin nota", "no note"),
    ];
    return { family: "pieza", text: `${p.name}: ${bits.join("; ")}.` };
  };
  if (/(tarjeta completa|todo lo que dice|full card|everything on|cuentame de|tell me about|que sabes de)/.test(q)) return fullCard();
  // ¿Qué le falta a esta tarjeta? La ausencia se nombra entera,
  // campo por campo (cacería, C4: caía a la lista del conjunto).
  if (/(que le falta|que falta|what is .* missing|what's missing|le falta)/.test(q)) {
    const miss = [];
    if (!(p.askCents > 0)) miss.push(L("precio pedido", "asking price"));
    if (!p.receivedOn) miss.push(L("fecha de llegada", "arrival date"));
    if (!p.source) miss.push(L("fuente", "source"));
    if (!p.photo) miss.push(L("foto", "photo"));
    if (!(p.costCents > 0)) miss.push(L("costo", "cost"));
    if (!p.channel) miss.push(L("canal", "channel"));
    if (!p.clientName) miss.push(L("cliente", "client"));
    if (!p.brand) miss.push(L("marca", "brand"));
    if (!p.notes) miss.push(L("nota", "note"));
    if (!p.place) miss.push(L("lugar", "place"));
    if (!p.sizeLabel && !p.usSize) miss.push(L("talla", "size"));
    if (!miss.length) return { family: "pieza", text: `${p.name}: ${L("su tarjeta está completa", "its card is complete")}.` };
    return { family: "pieza", text: `${p.name}: ${L("sin", "no")} ${miss.join(`, ${L("sin", "no")} `)}.` };
  }
  const F = [
    { re: /(dias|days)/, run: () => { if (!p.receivedOn) return absent("fecha de llegada", "arrival date"); const end = Date.parse(p.soldOn ?? today.toISOString().slice(0, 10)); const days = Math.round((end - Date.parse(p.receivedOn)) / 86400000); return `${p.name}: ${days} ${L("días", "days")}.`; } },
    { re: /(reembolso|rebate)/, run: () => `${p.name}: ${L("reembolso de compra", "purchase rebate")} ${money(p.buyRebateCents)}.` },
    { re: /(envio|delivery|entrega cobrada)/, run: () => `${p.name}: ${L("envío cobrado", "delivery charged")} ${money(p.deliveryCents)}.` },
    { re: /(precio de venta|precio vendido|sold for|sell for|sale price|cuanto se vend|por cuanto se vend|for how much|a cuanto|se cobro|was collected|collected|saque|cobre|did i get)/, run: () => p.saleCents != null ? `${p.name}: ${L("precio de venta", "sale price")} ${money(p.saleCents)}.` : absent("precio de venta", "sale price") },
    { re: /(ganancia|gane|ganó|profit|earned|did i earn|how much did i make|dejo|dejaron|deja)/, run: () => (p.status === "sold" || p.wasSold) && p.saleCents != null ? (p.costCents > 0 ? `${p.name}: ${L("ganancia", "profit")} ${money((p.saleCents - p.costCents) * p.qty)}.` : `${p.name}: ${L("se cobró", "collected")} ${money(p.saleCents * p.qty)}; ${L("sin costo anotado, la ganancia de esta tarjeta no se puede cerrar", "with no recorded cost, this card's profit cannot be closed")}.`) : absent("ganancia", "profit") },
    { re: /(precio pedido|asking|cuanto pide|cuanto pides|cuanto pedia|asking price|was asking|were asking|did i ask|do i ask|ask for|marcad)/, run: () => p.askCents > 0 ? `${p.name}: ${L("precio pedido", "asking price")} ${money(p.askCents)}.` : absent("precio pedido", "asking price") },
    { re: /(costo|cost|cuanto costo|cuanto me costo)/, run: () => `${p.name}: ${L("costo", "cost")} ${money(p.costCents)}.` },
    { re: /(talla|size)/, run: () => sizeText ? `${p.name}: ${L("talla", "size")} ${sizeText}.` : absent("talla", "size") },
    { re: /(marca|brand)/, run: () => p.brand ? `${p.name}: ${L("marca", "brand")} ${p.brand}.` : absent("marca", "brand") },
    { re: /(subcategoria|subcategory)/, run: () => p.subcategory ? `${p.name}: ${L("subcategoría", "subcategory")} ${p.subcategory}.` : absent("subcategoría", "subcategory") },
    { re: /(categoria|category)/, run: () => `${p.name}: ${L("categoría", "category")} ${p.category}.` },
    { re: /(fuente|source|donde se compro|donde compro|where.*bought|de donde salieron|where did .* come from)/, run: () => p.source ? `${p.name}: ${L("fuente", "source")} ${p.source}.` : absent("fuente", "source") },
    { re: /(canal|channel|por donde se vendio|where.*sold)/, run: () => p.channel ? `${p.name}: ${L("canal", "channel")} ${p.channel}.` : absent("canal", "channel") },
    { re: /(cliente|client|quien .* compro|quien compro|who bought|who purchased|a quien|quien le vend|quien se lo llev)/, run: () => p.clientName ? `${p.name}: ${L("cliente", "client")} ${p.clientName}.` : absent("cliente", "client") },
    { re: /(llegada|llegaron|llego|arrived|received|arrival)/, soft: true, run: () => p.receivedOn ? `${p.name}: ${L("llegada", "arrived")} ${p.receivedOn}.` : absent("fecha de llegada", "arrival date") },
    { re: /(fecha de venta|sale date|sold on|cuando se vend|en que fecha|on what date|when did .* sell|when was .* sold|when .* sold|when it sold)/, run: () => p.soldOn ? `${p.name}: ${L("venta", "sold on")} ${p.soldOn}.` : absent("fecha de venta", "sale date") },
    { re: /(lugar|place|donde esta|where is|where are)/, run: () => p.place ? `${p.name}: ${L("lugar", "place")} ${p.place === "car" ? L("carro", "car") : L("casa", "home")}.` : absent("lugar", "place") },
    { re: /(foto|photo)/, run: () => p.photo ? `${p.name}: ${L("sí trae foto", "it does carry a photo")}.` : absent("foto", "photo") },
    { re: /(nota|note|que dice)/, run: () => p.notes ? `${p.name}: ${L("nota", "note")}: ${p.notes}.` : absent("nota", "note") },
    { re: /(problema|problem)/, run: () => p.problem ? `${p.name}: ${L("problema", "problem")} ${fold(p.problem) === "missing" ? L("no se encuentra", "not found") : p.problem}.` : absent("problema", "problem") },
    { re: /(cantidad|cuantos|cuantas|qty|quantity|how many)/, run: () => `${p.name}: ${L("cantidad", "quantity")} ${p.qty}.` },
    { re: /(ajuste|fit)/, run: () => `${p.name}: ${L("ajuste", "fit")} ${p.fit}.` },
    { re: /(estado|status)/, soft: true, run: () => `${p.name}: ${L("estado", "status")} ${statusWord(p)}.` },
  ];
  // La cadena de tres campos sobre la tarjeta vendida («¿quién
  // me compró el Casio, cuándo y por cuánto?»): comprador, fecha
  // y cobro en una sola respuesta (ejército, clase Ñ).
  if (/(quien|who)/.test(q) && /(cuando|when)/.test(q) && /(cuanto|how much)/.test(q) && (p.status === "sold" || p.wasSold) && p.clientName && p.soldOn && p.saleCents != null) {
    return { family: "pieza", text: `${p.name}: ${L("lo compró", "bought by")} ${p.clientName}, ${L("venta", "sold")} ${p.soldOn}, ${money(p.saleCents * p.qty)}.` };
  }
  // El estado de una tarjeta, preguntado como estado («¿la
  // gorrita todavía está?», «¿el sombrerote ya llegó?», «¿el
  // reloj de Ana ya se entregó?»): manda sobre el campo suelto
  // que el mismo verbo nombra («llegó» también es el campo
  // llegada), pero cede cuando la pregunta pide el campo con su
  // propia pregunta (¿cuándo llegó?, ¿por cuánto se vendió?,
  // ¿por dónde se vendió?) (ejército, clases B y P). La cesión
  // es por campos: si la pregunta nombra cualquier campo que no
  // sea la llegada o el estado mismos («what did it sell for?»,
  // «how many days did it take to sell?»), el campo manda y el
  // estado cede (cura del ejército en regresión, 2026-12-05).
  const hits = F.filter((f) => f.re.test(q));
  if (/(se vendio|se vendieron|ya se vend|todavia lo tengo|todavia la tengo|todavia esta|todavia estan|todavia tengo|se entrego|entregado|ya llego|ya llegaron|did .* sell|did .* arrive|still (have|is|are)|has .* arrived|ya se fueron|se fueron)/.test(q) && !/(cuando|en que fecha|on what date|when did|when was|cuanto|how much|por donde|canal|channel|whatsapp|facebook|ebay|poshmark)/.test(q) && hits.every((f) => f.soft)) {
    if (p.status === "sold" || p.wasSold) return { family: "pieza", text: `${p.name}: ${L("vendido", "sold")} ${L("el", "on")} ${longDay(p.soldOn, lang)}${p.clientName ? ` ${L("a", "to")} ${p.clientName}` : ""}; ${L("ya no lo tienes en mano", "you no longer have it on hand")}.` };
    if (p.status === "available") return { family: "pieza", text: `${p.name}: ${L("todavía está: disponible", "still here: available")}, ${p.qty} ${L("unidades", "units")}${p.place ? `, ${L("en el", "in the")} ${p.place === "car" ? L("carro", "car") : L("casa", "home")}` : ""}.` };
    if (p.status === "incoming") return { family: "pieza", text: `${p.name}: ${L("todavía en camino", "still incoming")}, ${p.qty} ${L("unidades", "units")}; ${L("no han llegado a mano", "they have not reached your hand")}.` };
    if (p.status === "kept") return { family: "pieza", text: `${p.name}: ${L("guardado", "kept")}.` };
    return { family: "pieza", text: `${p.name}: ${L("archivado", "archived")}${p.notes ? `. ${L("Su nota dice", "Its note says")}: ${p.notes}` : ""}.` };
  }
  // Una pregunta puede pedir varios campos de la misma tarjeta:
  // se responden todos los que nombra, en el orden en que la puerta
  // los juzga. (Los hits ya se contaron arriba, para la cesión
  // de la rama de estado.)
  if (hits.length > 1) return { family: "pieza", text: hits.map((f) => f.run()).join(" ") };
  if (hits.length === 1) return { family: "pieza", text: hits[0].run() };
  // «¿Qué pasó con el cinturón?» no pide un campo: pide la
  // tarjeta en corto — su estado y su nota si la trae
  // (cacería, clase B).
  if (/(que paso|que fue de|what happened|what became|por que ya no|ya no esta|por que no esta)/.test(q)) {
    const st = { available: L("disponible", "available"), incoming: L("en camino", "incoming"), sold: L("vendida", "sold"), archived: L("archivado", "archived"), kept: L("guardado", "kept") }[p.status];
    return { family: "pieza", text: `${p.name}: ${st}${p.notes ? `. ${L("Su nota dice", "Its note says")}: ${p.notes}` : ""}.` };
  }
  return null;
}

const MONTH_WORDS = { enero: 1, january: 1, febrero: 2, february: 2, marzo: 3, march: 3, abril: 4, april: 4, mayo: 5, may: 5, junio: 6, june: 6, julio: 7, july: 7, agosto: 8, august: 8, septiembre: 9, september: 9, octubre: 10, october: 10, noviembre: 11, november: 11, diciembre: 12, december: 12 };

function parseAtoms(text, pieces, ctx) {
  const qT = new Set(tokensOf(text));
  const atoms = [];
  const has = (re) => re.test(text);
  if (has(/(disponibles|available|en mano|on hand)/)) atoms.push({ key: "status:available", kind: "status", fn: (p) => p.status === "available" });
  if (has(/(todavia|still have)/)) atoms.push({ key: "status:available", kind: "status", fn: (p) => p.status === "available" });
  // «Quedan» sin otro estado nombrado es lo que queda en mano:
  // lo guardado y lo archivado no «quedan» a la venta
  // (ejército, U2).
  if (has(/(quedan|quedaron|left over|remaining)/) && !atoms.some((a) => a.kind === "status")) atoms.push({ key: "status:available", kind: "status", fn: (p) => p.status === "available" });
  if (has(/(en camino|incoming)/)) atoms.push({ key: "status:incoming", kind: "status", fn: (p) => p.status === "incoming" });
  if (has(/(archivadas|archivados|archived)/)) atoms.push({ key: "status:archived", kind: "status", fn: (p) => p.status === "archived" });
  if (has(/(guardadas|guardados|kept)/)) atoms.push({ key: "status:kept", kind: "status", fn: (p) => p.status === "kept" });
  if (has(/(vendi|sold)/)) atoms.push({ key: "status:sold", kind: "status", sold: true, fn: (p) => p.status === "sold" || p.wasSold });
  for (const b of new Set(pieces.map((p) => p.brand).filter(Boolean))) if (qT.has(fold(b))) atoms.push({ key: `brand:${b}`, kind: "brand", fn: (p) => p.brand === b });
  for (const c of new Set(pieces.map((p) => p.category))) { const canon = TOKEN_CANON[fold(c)] ?? fold(c); if (qT.has(canon)) atoms.push({ key: `cat:${c}`, kind: "category", fn: (p) => p.category === c }); }
  const valAtom = (kind, field) => { for (const v of new Set(pieces.map((p) => p[field]).filter(Boolean))) { const ts = tokensOf(v); if (ts.length && ts.every((t) => qT.has(t))) atoms.push({ key: `${kind}:${v}`, kind, fn: (p) => p[field] === v }); } };
  valAtom("source", "source"); valAtom("channel", "channel"); valAtom("client", "clientName");
  if (has(/(en casa|at home|en la casa)/)) atoms.push({ key: "place:home", kind: "place", fn: (p) => p.place === "home" });
  if (has(/\b(carro|car)\b/)) atoms.push({ key: "place:car", kind: "place", fn: (p) => p.place === "car" });
  for (const s of new Set(pieces.flatMap((p) => [p.sizeLabel, p.usSize]).filter(Boolean))) if (qT.has(s)) atoms.push({ key: `size:${s}`, kind: "size", fn: (p) => p.sizeLabel === s || p.usSize === s });
  if (has(/(problema|problem)/)) atoms.push({ key: "problem", kind: "problem", fn: (p) => !!p.problem });
  if (has(/(sin foto|no photo|without (a )?photo|sin una foto)/)) atoms.push({ key: "nofoto", kind: "missing", fn: (p) => !p.photo });
  for (const [w, m] of Object.entries(MONTH_WORDS)) if (qT.has(w)) {
    const field = /(vend|sold)/.test(ctx) ? "soldOn" : "receivedOn";
    atoms.push({ key: `month:${field}:${m}`, kind: "month", fn: (p) => p[field] && Number(p[field].slice(5, 7)) === m });
  }
  const band = text.match(/(mas de|more than|over|mayor a|mayor de)\s*\$?(\d+)/) ?? text.match(/(menos de|under|less than)\s*\$?(\d+)/);
  if (band) { const n = Number(band[2]) * 100; const over = /mas de|more than|over|mayor/.test(band[1]); const field = /(precio pedido|asking)/.test(text) ? "askCents" : /(precio de venta|sale price)/.test(text) ? "saleCents" : "costCents"; atoms.push({ key: `band:${field}:${over ? ">" : "<"}${n}`, kind: "band", fn: (p) => { const v = p[field]; return v != null && (over ? v > n : v < n); } }); }
  return atoms;
}

function l03Door(pieces, q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  // Las sumas de ganancia no son de esta puerta: sus sumas son de
  // venta o de costo. La ganancia de un conjunto la lee el Asesor.
  if (/(ganancia|gane|profit|earned|did i earn)/.test(q) && !/(tarjetas|unidades|cards|units)/.test(q)) return null;
  // La ganancia también se pregunta sin nombrarla: «¿cuánto me
  // quedó después de descontar lo que me costó?» — eso tampoco
  // es un conjunto. Y en voz de la calle: «¿cuánto me quedó
  // limpio?» es la misma lectura (cacería, clase B/C2).
  if (/(quedo limpio|quede limpio|me quedo limpio)/.test(q)) return null;
  if (/(descontar|subtract|me quedo|quedo de|was left|left from)/.test(q) && /(costo|cost|mercancia|merchandise)/.test(q)) return null;
  let atoms = parseAtoms(q, pieces, q);
  // El capital comprometido total, sin dimensión que lo reparta,
  // es una suma de estados: no es un conjunto de esta puerta.
  if (/(comprometid|committed)/.test(q) && atoms.length && atoms.every((a) => a.kind === "status")) return null;
  let negAtoms = [];
  const mNeg = q.match(/(todo menos|everything except|except|salvo|que no sean|que no sea|that are not|that is not|no son) (.+)$/);
  if (mNeg) { negAtoms = parseAtoms(mNeg[2], pieces, q); const keys = new Set(negAtoms.map((a) => a.key)); atoms = atoms.filter((a) => !keys.has(a.key)); }
  if (/(no se han vendido|not sold|sin vender|no vendidas|unsold|aun no se venden|aun no se ha vendido|not yet sold|have not sold)/.test(q)) { atoms = atoms.filter((a) => a.key !== "status:sold"); negAtoms.push({ key: "status:sold", fn: (p) => p.status === "sold" || p.wasSold }); }
  if (!atoms.length && !negAtoms.length) return null;
  // Dos conteos pedidos en una sola pregunta (en mano y en camino)
  // son un censo de dos estados: lo juzga L01, no un conjunto.
  if (/(how many .* and how many|cuantas .* y cuantas|cuantos .* y cuantos)/.test(q)) return null;
  if (!/(cuant|how many|cuales|which|what|lista|list|que piezas|what pieces|todo|everything|dinero|money|capital|invertido|tengo|do i have|hay|son|are|salio|salieron|came from|estan|esta|que |anything|queda|quedan|left|enumera|muestrame|show me)/.test(q)) return null;
  const isOr = /( o | or )/.test(q) && atoms.length > 1;
  // La unión vive dentro de cada clase de átomo (dos canales, dos
  // estados); entre clases manda la intersección.
  const byKind = new Map();
  for (const a of atoms) byKind.set(a.kind, [...(byKind.get(a.kind) ?? []), a]);
  const set = pieces.filter((p) => [...byKind.values()].every((group) => (isOr && group.length > 1 ? group.some((a) => a.fn(p)) : group.every((a) => a.fn(p)))) && !negAtoms.some((a) => a.fn(p)));
  const soldSet = atoms.some((a) => a.sold);
  const units = set.reduce((a, p) => a + p.qty, 0);
  const names = [...new Set(set.map((p) => p.name))];
  const sumIntent = /(cuanto dinero|how much money|cuanto hay en|cuanto tengo invertido|invertido|capital|en total|in total|por cuanto en total|cuanto vendi|cuanto he vendido|cuanto ha vendido|cuanto cobre|cuanto se cobro|how much did i sell|how much have i sold|how much was collected)/.test(q);
  const stockFrame = /(en mano|on hand|todavia|still have|en casa|at home|disponibles|available|quedan|left|tengo|do i have)/.test(q);
  const hasKind = (k) => atoms.some((a) => a.kind === k);
  // La familia la manda la dimensión que LIDERA el conjunto, no un
  // filtro: el canal lidera sobre la venta, la venta sobre la
  // fuente, y un conjunto de existencia con su clase nombrada es
  // existencias aunque traiga filtro de fuente.
  let family = "existencias";
  if (sumIntent && hasKind("client")) family = "clientes";
  else if (sumIntent && hasKind("channel")) family = "canales";
  else if (sumIntent) family = soldSet ? "ventas" : "capital";
  else if (hasKind("channel")) family = "canales";
  else if (hasKind("client")) family = "clientes";
  else if (hasKind("size")) family = "tallas";
  else if (soldSet) family = "ventas";
  else if (stockFrame && hasKind("category")) family = "existencias";
  else if (hasKind("source")) family = "fuentes";
  // Un conjunto definido SOLO por la negación de una fuente
  // («que no sean de Temu») lo lidera esa fuente aunque el átomo
  // positivo haya sido filtrado (cacería, clase E).
  if (family === "existencias" && !atoms.length && negAtoms.some((a) => a.kind === "source")) family = "fuentes";
  if (!set.length) return { family, text: `${L("Ninguna tarjeta cae en ese conjunto", "No card falls in that set")}: 0 ${L("tarjetas", "cards")}. ${L("El conjunto está vacío en este piso.", "The set is empty on this floor.")}` };
  if (sumIntent) {
    const total = hasKind("client") || soldSet ? set.reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0) : set.reduce((a, p) => a + p.costCents * p.qty, 0);
    return { family, text: `${set.length} ${L("tarjetas", "cards")}, ${units} ${L("unidades", "units")}: ${money(total)}.` };
  }
  if (/(quedan|quedaron|left over|remaining)/.test(q) && atoms.some((a) => a.key === "status:available")) {
    return { family, text: `${L("En mano quedan", "On hand there remain")} ${set.length} ${L("tarjetas", "cards")}, ${units} ${L("unidades", "units")}: ${names.join(", ")}.` };
  }
  return { family, text: `${set.length} ${L("tarjetas", "cards")}, ${units} ${L("unidades", "units")}: ${names.join(", ")}.` };
}

function l01Door(pieces, ads, q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  // Faltantes del conjunto.
  if (/(falta|faltan|missing|without|no tienen|no tiene|have no|has no|no llevan|no lleva|carry no|carries no)/.test(q) && /(cuant|how many|count|cuenta)/.test(q)) {
    const f = MISSING_FIELDS.find((m) => m.re.test(q));
    if (f) {
      const hit = pieces.filter(f.test);
      const units = hit.reduce((s, p) => s + p.qty, 0);
      return { family: "L01", text: `${es ? f.es : f.en}: ${hit.length} ${L("tarjetas", "cards")} (${units} ${L("unidades", "units")}).` };
    }
  }
  // Clases vacías.
  if (/(vaci|empty)/.test(q)) {
    const empty = STATUS_ORDER.filter((s) => !pieces.some((p) => p.status === s));
    const text = empty.length
      ? `${L("Estados sin ninguna tarjeta", "Statuses with no cards")}: ${empty.map((s) => STATUS_WORD[es ? "es" : "en"][s]).join(", ")}.`
      : L("Ningún estado está vacío: los cinco estados tienen tarjetas.", "No status is empty: all five statuses hold cards.");
    return { family: "L01", text };
  }
  // Clases de cosas del piso.
  if (/(clases|tipos|kinds|classes)/.test(q) && /(piso|floor|registros|records|cosas|things|hay|exist)/.test(q)) {
    return { family: "L01", text: `${L("Piezas", "Pieces")}: ${pieces.length}. ${L("Anuncios", "Ads")}: ${ads.length}.` };
  }
  // Censo por estado.
  if (/(cada estado|por estado|by status|each status|desglose)/.test(q)) {
    const parts = STATUS_ORDER.map((s) => {
      const rows = pieces.filter((p) => p.status === s);
      const units = rows.reduce((a, p) => a + p.qty, 0);
      return `${STATUS_WORD[es ? "es" : "en"][s]}: ${rows.length} ${L("tarjetas", "cards")}, ${units} ${L("unidades", "units")}`;
    });
    return { family: "L01", text: `${L("Por su estado guardado", "By their saved status")} — ${parts.join("; ")}.` };
  }
  // Anuncios como clase del piso, antes que el conteo por estado:
  // «anuncios guardados» nombra una clase, no el estado kept.
  if (/(cuantos anuncios tengo|how many ads do i have|how many ads are|cuantos anuncios hay|ads are saved|anuncios guardados|ads on this floor|anuncios en este piso)/.test(q)) {
    const spent = ads.reduce((a, x) => a + x.spentCents, 0);
    return { family: "L01", text: `${L("Anuncios", "Ads")}: ${ads.length}, $${(spent / 100).toFixed(2)} ${L("gastados en total", "spent in total")}.` };
  }
  // El censo en cadena («¿cuántas tengo, cuántas vendí y
  // cuántas quedan?»): las tres cuentas en una respuesta, con
  // la vendida archivada contada como vendida (ejército,
  // clase Ñ). Va ANTES del conteo de un solo estado: la cadena
  // también nombra un estado («sold») y el conteo simple la
  // robaba a medias.
  if (/(how many|cuantas|cuantos)/.test(q) && /(vend|sold)/.test(q) && /(quedan|quedan|left|sin vender|unsold|restan)/.test(q)) {
    const soldCards = pieces.filter((p) => p.status === "sold" || p.wasSold);
    const soldUnits = soldCards.reduce((a, p) => a + p.qty, 0);
    const unsold = pieces.filter((p) => p.status === "available" || p.status === "incoming");
    const unsoldUnits = unsold.reduce((a, p) => a + p.qty, 0);
    const arch = pieces.filter((p) => p.status === "archived" && !p.wasSold).length;
    const keptN = pieces.filter((p) => p.status === "kept").length;
    const cardW = (n) => (n === 1 ? L("tarjeta", "card") : L("tarjetas", "cards"));
    return { family: "L01", text: `${pieces.length} ${cardW(pieces.length)} ${L("en total", "in total")}. ${L("Vendidas", "Sold")}: ${soldCards.length} ${cardW(soldCards.length)}, ${soldUnits} ${L("unidades", "units")}. ${L("Sin vender", "Unsold")}: ${unsold.length} ${cardW(unsold.length)}, ${unsoldUnits} ${L("unidades", "units")}${arch || keptN ? ` (${L("más", "plus")} ${arch} ${L("archivada", "archived")} ${L("y", "and")} ${keptN} ${L("guardada", "kept")})` : ""}.` };
  }
  // Conteo de un solo estado nombrado.
  const STATUS_CUES = [
    { re: /(archivo|archive|archivadas|archived)/, s: "archived" },
    { re: /(guardadas|guardados|kept)/, s: "kept" },
    { re: /(en camino|incoming|on their way|on its way)/, s: "incoming" },
    { re: /(vendidas|vendidos|sold)/, s: "sold" },
    { re: /(disponibles|available|en mano|on hand)/, s: "available" },
  ];
  const named = STATUS_CUES.filter((c) => c.re.test(q));
  if ((named.length === 1 && /(cuant|how many|count|cuenta)/.test(q) || (named.length === 1 && q.split(" ").length <= 4 && /\?$/.test(q))) && !/(capital|dinero|money|invertido|talla|size|que no sea|que no sean|that is not|that are not|not a |not an )/.test(q)) {
    const rows = pieces.filter((p) => p.status === named[0].s);
    const units = rows.reduce((a, p) => a + p.qty, 0);
    return { family: "L01", text: `${STATUS_WORD[es ? "es" : "en"][named[0].s]}: ${rows.length} ${L("tarjetas", "cards")}, ${units} ${L("unidades", "units")}.` };
  }
  // Piezas con problema anotado.
  if (/(problema|problem)/.test(q) && /(cuant|how many|count|cuenta)/.test(q)) {
    const rows = pieces.filter((p) => p.problem);
    return { family: "L01", text: `${L("Con problema anotado", "With a noted problem")}: ${rows.length} ${L("tarjetas", "cards")}.` };
  }
  // Nombres repetidos en el piso («¿tengo algo repetido?»):
  // el censo de nombres con más de una tarjeta (ejército,
  // clase M: lo robaba la regla de duplicados de la bandeja).
  if (/(repetid|duplicad|duplicate|repeated)/.test(q)) {
    const groups = new Map();
    for (const p of pieces) { const k = tokensOf(p.name).join(" "); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
    const reps = [...groups.values()].filter((g) => g.length > 1);
    if (reps.length) return { family: "L01", text: `${L("Repetidos por nombre", "Repeated by name")}: ${reps.map((g) => `${g[0].name} (${g.length} ${L("tarjetas", "cards")})`).join(", ")}.` };
    return { family: "L01", text: L("Ningún nombre se repite en el piso.", "No name repeats on the floor.") };
  }
  // Lo que queda («¿cuántas piezas me quedan?»): la lectura de
  // disponibles, no el total del piso (Bloque 3 del espejo,
  // cierre). Un nombre, una marca o una clase nombrados ceden:
  // eso es un conjunto, no el censo de lo que queda.
  if (/(quedan|quedaron|quedando|left|remaining)/.test(q) && /(cuant|how many)/.test(q) && /(piezas|pieces|tarjetas|cards|unidades|units)/.test(q)) {
    const qTk = new Set(tokensOf(q));
    const namedSetQ = pieces.some((p) => { const nt = tokensOf(p.name); return nt.length >= 1 && nt.every((t) => qTk.has(t)); })
      || pieces.some((p) => p.brand && qTk.has(fold(p.brand)))
      || pieces.some((p) => qTk.has(TOKEN_CANON[fold(p.category)] ?? fold(p.category)))
      || ["botas", "relojes", "tenis", "gorras", "sombreros", "carteras", "cinturones", "boots", "watches", "sneakers", "hats", "wallets", "belts"].some((w) => qTk.has(w));
    if (!namedSetQ) {
      const rows = pieces.filter((p) => p.status === "available");
      const units = rows.reduce((a, p) => a + p.qty, 0);
      return { family: "L01", text: `${STATUS_WORD[es ? "es" : "en"].available}: ${rows.length} ${L("tarjetas", "cards")}, ${units} ${L("unidades", "units")}.` };
    }
  }
  // Total del piso.
  if (/(en total|in total|total de|total cards|how many pieces|cuantas piezas|cuantos registros|how many records|cuantas tarjetas|how many cards)/.test(q) && /(piezas|pieces|registros|records|tarjetas|cards)/.test(q) && !/(vendid|sold|ganancia|profit|ventas|sales|dinero|money|en mano|on hand|que no sea|que no sean|that are not|that is not)/.test(q)) {
    const units = pieces.reduce((a, p) => a + p.qty, 0);
    return { family: "L01", text: `${pieces.length} ${L("tarjetas", "cards")}, ${units} ${L("unidades en total", "units in total")}.` };
  }
  // Anuncios como clase del piso (marco de tenencia, no de gasto).
  if (/(cuantos anuncios tengo|how many ads do i have|how many ads are|cuantos anuncios hay|ads are saved|anuncios guardados|ads on this floor|anuncios en este piso)/.test(q)) {
    const spent = ads.reduce((a, x) => a + x.spentCents, 0);
    return { family: "L01", text: `${L("Anuncios", "Ads")}: ${ads.length}, $${(spent / 100).toFixed(2)} ${L("gastados en total", "spent in total")}.` };
  }
  // Extremos de fechas del piso.
  const dates = (field) => pieces.map((p) => p[field]).filter(Boolean).sort();
  if (/(mas antigua|earliest|oldest)/.test(q) && /(mas reciente|latest|newest|ultima)/.test(q) && /(lleg|arrival)/.test(q)) {
    const d = dates("receivedOn");
    return { family: "L01", text: d.length ? `${L("Llegada más antigua", "Earliest arrival")}: ${d[0]}. ${L("Llegada más reciente", "Latest arrival")}: ${d[d.length - 1]}.` : L("Ninguna tarjeta trae fecha de llegada.", "No card carries an arrival date.") };
  }
  if (/(mas antigua|oldest|primera pieza|first piece|desde cuando|earliest)/.test(q) && /(lleg|received|pieza|piece|piso|floor)/.test(q)) {
    const d = dates("receivedOn");
    return { family: "L01", text: d.length ? `${L("La llegada más antigua del piso es", "The floor's earliest arrival is")} ${d[0]}.` : L("Ninguna tarjeta trae fecha de llegada.", "No card carries an arrival date.") };
  }
  if (/(ultima llegada|last arrival|mas reciente|newest|latest arrival)/.test(q)) {
    const d = dates("receivedOn");
    return { family: "L01", text: d.length ? `${L("La última llegada es", "The latest arrival is")} ${d[d.length - 1]}.` : L("Ninguna tarjeta trae fecha de llegada.", "No card carries an arrival date.") };
  }
  if (/(primera venta|first .*sale)/.test(q) && /(piso|floor|registrada|recorded|de todas|ever)/.test(q)) {
    const d = dates("soldOn");
    return { family: "L01", text: d.length ? `${L("La primera venta registrada es del", "The first recorded sale is on")} ${d[0]}.` : L("No hay ventas registradas.", "There are no recorded sales.") };
  }
  if (/(ultima venta|last .*sale)/.test(q) && /(piso|floor|registrada|recorded|de todas|ever)/.test(q)) {
    const d = dates("soldOn");
    return { family: "L01", text: d.length ? `${L("La última venta registrada es del", "The last recorded sale is on")} ${d[d.length - 1]}.` : L("No hay ventas registradas.", "There are no recorded sales.") };
  }
  return null;
}

// ---------- L04 · Tiempo de las piezas (Regla de tiempo) ----------
// Toda expresión relativa se resuelve contra el hoy verdadero a una
// ventana exacta. «La semana pasada» es la semana de calendario
// anterior, lunes a domingo. «Hace N unidades» es el día puntual
// N unidades atrás. «En los últimos N» / «desde hace N» es la
// ventana que termina hoy. El piso anota fechas, no horas: una
// expresión de horas con un hecho fechado es frontera.
const NUM_WORDS = { un: 1, una: 1, one: 1, a: 1, an: 1, dos: 2, two: 2, tres: 3, three: 3, cuatro: 4, four: 4, cinco: 5, five: 5, seis: 6, six: 6, siete: 7, seven: 7, ocho: 8, eight: 8, nueve: 9, nine: 9, diez: 10, ten: 10, doce: 12, twelve: 12, quince: 15, fifteen: 15, treinta: 30, thirty: 30 };
const dayMs = 86400000;
const parseDay = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d); };
const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (iso, n) => isoOf(parseDay(iso) + n * dayMs);
const addMonths = (iso, n) => { const [y, m, d] = iso.split("-").map(Number); const dt = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate(); return isoOf(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), Math.min(d, last))); };
const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / dayMs);
const MONTH_NAMES = { es: ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"], en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] };
const longDay = (iso, lang) => { const [y, m, d] = iso.split("-").map(Number); return lang === "es" ? `${d} de ${MONTH_NAMES.es[m - 1]}` : `${MONTH_NAMES.en[m - 1]} ${d}`; };

function relativeWindow(q, today) {
  const num = (s) => { const v = NUM_WORDS[s] ?? Number(s); return Number.isFinite(v) ? v : null; };
  let m;
  if (/(antier|anteayer|day before yesterday)/.test(q)) return { from: addDays(today, -2), to: addDays(today, -2), label: { es: "antier", en: "the day before yesterday" } };
  if (/(ayer|yesterday)/.test(q)) return { from: addDays(today, -1), to: addDays(today, -1), label: { es: "ayer", en: "yesterday" } };
  const WEEKDAYS = { lunes: 0, monday: 0, martes: 1, tuesday: 1, miercoles: 2, wednesday: 2, jueves: 3, thursday: 3, viernes: 4, friday: 4, sabado: 5, saturday: 5, domingo: 6, sunday: 6 };
  const wd = q.match(/(lunes|martes|miercoles|jueves|viernes|sabado|domingo) pasad[oa]/) ?? q.match(/last (monday|tuesday|wednesday|thursday|friday|saturday|sunday)/);
  if (wd) { const target = WEEKDAYS[wd[1]]; const dow = (new Date(parseDay(today)).getUTCDay() + 6) % 7; let back = (dow - target + 7) % 7; if (back === 0) back = 7; const day = addDays(today, -back); return { from: day, to: day, label: { es: `el ${wd[1]} pasado`, en: `last ${wd[1]}` } }; }
  if (/(entre|between)/.test(q) && /(semana pasada|last week)/.test(q) && /(hoy|today)/.test(q)) { const dow = (new Date(parseDay(today)).getUTCDay() + 6) % 7; return { from: addDays(today, -dow - 7), to: today, label: { es: "entre la semana pasada y hoy", en: "between last week and today" } }; }
  if (/(semana pasada|last week)/.test(q)) { const dow = (new Date(parseDay(today)).getUTCDay() + 6) % 7; const mon = addDays(today, -dow - 7); return { from: mon, to: addDays(mon, 6), label: { es: "la semana pasada", en: "last week" } }; }
  if (/(esta semana|this week)/.test(q)) { const dow = (new Date(parseDay(today)).getUTCDay() + 6) % 7; return { from: addDays(today, -dow), to: today, label: { es: "esta semana", en: "this week" } }; }
  if ((m = q.match(/(?:en los ultimos|desde hace|in the last) (\w+ )?(dias?|semanas?|mes(?:es)?|anos?|days?|weeks?|months?|years?)/))) { const n = m[1] ? num(m[1].trim()) : 1; if (n == null) return null; const u = m[2]; const from = /dia|day/.test(u) ? addDays(today, -n) : /semana|week/.test(u) ? addDays(today, -7 * n) : /mes/.test(u) || /month/.test(u) ? addMonths(today, -n) : addMonths(today, -12 * n); return { from, to: today, label: { es: `los últimos ${n} ${u}`, en: `the last ${n} ${u}` } }; }
  if (/(mes pasado|last month)/.test(q)) { const first = addMonths(today.slice(0, 8) + "01", -1); return { from: first, to: addDays(addMonths(first, 1), -1), label: { es: "el mes pasado", en: "last month" } }; }
  if (/(este mes|this month)/.test(q)) return { from: today.slice(0, 8) + "01", to: today, label: { es: "este mes", en: "this month" } };
  if (/(ano pasado|last year)/.test(q)) { const y = Number(today.slice(0, 4)) - 1; return { from: `${y}-01-01`, to: `${y}-12-31`, label: { es: "el año pasado", en: "last year" } }; }
  if (/(este ano|this year)/.test(q)) return { from: today.slice(0, 4) + "-01-01", to: today, label: { es: "este año", en: "this year" } };
  const monthOf = (name) => MONTH_WORDS[name];
  const monthBase = (mn) => { const y = Number(today.slice(0, 4)); const cur = Number(today.slice(5, 7)); const yy = mn > cur ? y - 1 : y; return `${yy}-${String(mn).padStart(2, "0")}`; };
  const mName = Object.keys(MONTH_WORDS).join("|");
  if ((m = q.match(new RegExp(`(a principios de|a comienzos de|principios de|early\\s+(?:in\\s+)?)\\s*(${mName})`))) || (m = q.match(new RegExp(`(a mediados de|mediados de|mid\\s+)\\s*(${mName})`))) || (m = q.match(new RegExp(`(a finales de|finales de|a fin de|late\\s+(?:in\\s+)?)\\s*(${mName})`)))) {
    const base = monthBase(monthOf(m[2])); const third = /principios|comienzos|early/.test(m[1]) ? [1, 10] : /mediados|mid/.test(m[1]) ? [11, 20] : [21, 31];
    const lastDay = third[1] === 31 ? addDays(addMonths(base + "-01", 1), -1) : `${base}-${third[1]}`;
    return { from: `${base}-${String(third[0]).padStart(2, "0")}`, to: lastDay, label: { es: m[0], en: m[0] } };
  }
  if ((m = q.match(new RegExp(`(antes de|before) (${mName})`)))) { const base = monthBase(monthOf(m[2])); return { from: "0001-01-01", to: addDays(base + "-01", -1), label: { es: `antes de ${m[2]}`, en: `before ${m[2]}` } }; }
  if ((m = q.match(new RegExp(`(desde el|desde|since) (\\d{1,2})? ?(de )?(${mName})`)))) { const base = monthBase(monthOf(m[4])); const d = m[2] ? Number(m[2]) : 1; let from = `${base}-${String(d).padStart(2, "0")}`; if (from > today) from = addMonths(from, -12); return { from, to: today, label: { es: `desde el ${d} de ${m[4]}`, en: `since ${m[4]} ${d}` } }; }
  // «Hace N meses / años» nombra el período entero de esa unidad
  // (el mes o el año de entonces), no el día puntual: fallo de la
  // otra mano en el cierre de L04, asentado. Días y semanas quedan
  // como día puntual.
  const haceWin = (n, u, labelEs, labelEn) => {
    if (/mes/.test(u) || /month/.test(u)) { const t = addMonths(today, -n); const first = t.slice(0, 8) + "01"; return { from: first, to: addDays(addMonths(first, 1), -1), label: { es: labelEs, en: labelEn } }; }
    if (/ano|year/.test(u)) { const t = addMonths(today, -12 * n); return { from: t.slice(0, 4) + "-01-01", to: t.slice(0, 4) + "-12-31", label: { es: labelEs, en: labelEn } }; }
    const day = /dia|day/.test(u) ? addDays(today, -n) : addDays(today, -7 * n);
    return { from: day, to: day, label: { es: labelEs, en: labelEn } };
  };
  if ((m = q.match(/hace (\w+) (dias?|semanas?|mes(?:es)?|anos?|days?|weeks?|months?|years?)/))) { const n = num(m[1]); if (n == null) return null; return haceWin(n, m[2], `hace ${m[1]} ${m[2]}`, `${m[1]} ${m[2]} ago`); }
  if ((m = q.match(/(\w+) (dias?|semanas?|mes(?:es)?|anos?|days?|weeks?|months?|years?) ago/))) { const n = num(m[1]); if (n == null) return null; return haceWin(n, m[2], `hace ${m[1]} ${m[2]}`, `${m[1]} ${m[2]} ago`); }
  if (/(^|\b)(hoy|today)(\b|$)/.test(q)) return { from: today, to: today, label: { es: "hoy", en: "today" } };
  return null;
}

function l04Door(pieces, q, lang, todayRaw) {
  const today = typeof todayRaw === "string" ? todayRaw : isoOf(todayRaw.getTime());
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const sold = pieces.filter((p) => p.status === "sold" || p.wasSold);
  // (La frontera de horas vive en la guardia de abstención.)
  // Umbral de antigüedad sin vender: un conjunto con corte de
  // fecha. Va antes que la duración superlativa: «qué lleva más
  // de dos meses sin venderse» pide el conjunto, no la campeona.
  const th = q.match(/(mas de|more than) (\w+) (meses|months|dias|days|semanas|weeks|anos|years)/);
  if (th && /(sin vender|sin venderse|en el piso|on the floor|en mano|on hand|not sold|unsold|no se ha vendido)/.test(q)) {
    const n = NUM_WORDS[th[2]] ?? Number(th[2]);
    if (Number.isFinite(n)) {
      const u = th[3];
      const cutoff = /mes|month/.test(u) ? addMonths(today, -n) : /semana|week/.test(u) ? addDays(today, -7 * n) : /ano|year/.test(u) ? addMonths(today, -12 * n) : addDays(today, -n);
      const set = pieces.filter((p) => (p.status === "available" || p.status === "incoming") && p.receivedOn && p.receivedOn < cutoff);
      return { family: "nosemueve", text: `${set.length} ${L("tarjetas", "cards")}: ${[...new Set(set.map((p) => p.name))].join(", ") || L("ninguna", "none")}.` };
    }
  }
  // Duraciones del conjunto: la que más lleva, la venta más rápida.
  if (/(mas tiempo lleva|lleva mas tiempo|mas lleva|oldest|longest|mas antigua|lleva mas)/.test(q) && !/(vendid|sold|fecha|date|desde cuando|since when|llegada|arrival)/.test(q)) {
    const onHand = pieces.filter((p) => (p.status === "available" || p.status === "incoming") && p.receivedOn);
    if (!onHand.length) return null;
    const oldest = onHand.reduce((a, p) => (p.receivedOn < a.receivedOn ? p : a));
    return { family: "rotacion", text: `${oldest.name}: ${L("llegó el", "arrived on")} ${longDay(oldest.receivedOn, lang)} — ${daysBetween(oldest.receivedOn, today)} ${L("días en el piso", "days on the floor")}.` };
  }
  if (/(venta mas rapida|mas rapida en venderse|fastest sale|quickest sale|venta mas lenta|mas lenta en venderse|slowest sale|tardo menos|tardo mas|took the least|took the longest)/.test(q)) {
    const timed = sold.filter((p) => p.receivedOn && p.soldOn);
    if (!timed.length) return null;
    const slow = /(lenta|slowest|tardo mas|took the longest)/.test(q);
    const pick = timed.reduce((a, p) => ((daysBetween(p.receivedOn, p.soldOn) - daysBetween(a.receivedOn, a.soldOn)) * (slow ? 1 : -1) > 0 ? p : a));
    return { family: "rotacion", text: `${pick.name}: ${daysBetween(pick.receivedOn, pick.soldOn)} ${L("días de la llegada a la venta", "days from arrival to sale")}.` };
  }
  if (/(promedio|average|mediana|median)/.test(q) && /(dias|days)/.test(q) && /(vend|sell|sold)/.test(q)) {
    const timed = sold.filter((p) => p.receivedOn && p.soldOn).map((p) => daysBetween(p.receivedOn, p.soldOn)).sort((a, b) => a - b);
    if (!timed.length) return null;
    const val = /(mediana|median)/.test(q) ? timed[Math.floor(timed.length / 2)] : Math.round((timed.reduce((a, b) => a + b, 0) / timed.length) * 10) / 10;
    return { family: "rotacion", text: `${L("Las ventas con las dos fechas anotadas", "Sales with both dates recorded")}: ${val} ${L("días", "days")}.` };
  }
  // ¿Hubo alguna semana sin ventas en el mes? Se recorren las
  // semanas de calendario (lunes a domingo) que cruzan el mes,
  // con al menos dos días dentro de él, y se nombra la primera
  // vacía (cacería, clase A).
  {
    const MN = Object.keys(MONTH_WORDS).join("|");
    if (/(semana sin ventas|semanas sin ventas|week without sales|weeks without sales)/.test(q)) {
      const mm = q.match(new RegExp(`(${MN})`));
      if (mm) {
        const mn = MONTH_WORDS[mm[1]];
        const y = Number(today.slice(0, 4)); const cur = Number(today.slice(5, 7));
        const base = `${mn > cur ? y - 1 : y}-${String(mn).padStart(2, "0")}`;
        const first = `${base}-01`;
        const lastDay = addDays(addMonths(first, 1), -1);
        const dow0 = (new Date(parseDay(first)).getUTCDay() + 6) % 7;
        let mon = addDays(first, -dow0);
        let emptyWeek = null;
        while (mon <= lastDay && mon <= today) {
          const sun = addDays(mon, 6);
          const wf = mon < first ? first : mon;
          const wt = sun > lastDay ? lastDay : sun;
          const inDays = daysBetween(wf, wt) + 1;
          const has = sold.some((p) => p.soldOn && p.soldOn >= wf && p.soldOn <= wt);
          if (!has && inDays >= 2 && wf <= today) { emptyWeek = { from: wf, to: wt }; break; }
          mon = addDays(mon, 7);
        }
        if (emptyWeek) return { family: "ventas", text: `${L("Sí: la semana del", "Yes: the week of")} ${Number(emptyWeek.from.slice(8, 10))} al ${Number(emptyWeek.to.slice(8, 10))} de ${mm[1]} ${L("no trae ventas", "has no sales")}.` };
        return { family: "ventas", text: `${L("No: todas las semanas de", "No: every week of")} ${mm[1]} ${L("traen ventas", "has sales")}.` };
      }
    }
  }
  // Convergencia de dos ventanas nombradas: cada una se responde
  // en su tiempo, en el orden en que la pregunta las nombra.
  if (/(vend|sell|sold|cobr|collect|ingres|sales|revenue)/.test(q)) {
    const spots = [];
    const cand = [
      { re: /(semana pasada|last week)/, win: () => { const dow = (new Date(parseDay(today)).getUTCDay() + 6) % 7; const mon = addDays(today, -dow - 7); return { from: mon, to: addDays(mon, 6), es: "la semana pasada", en: "last week" }; } },
      { re: /(esta semana|this week)/, win: () => { const dow = (new Date(parseDay(today)).getUTCDay() + 6) % 7; return { from: addDays(today, -dow), to: today, es: "esta semana", en: "this week" }; } },
      { re: /(mes pasado|last month)/, win: () => { const first = addMonths(today.slice(0, 8) + "01", -1); return { from: first, to: addDays(addMonths(first, 1), -1), es: "el mes pasado", en: "last month" }; } },
      { re: /(este mes|this month)/, win: () => ({ from: today.slice(0, 8) + "01", to: today, es: "este mes", en: "this month" }) },
      { re: new RegExp(`(todo |en todo |all of )?(${Object.keys(MONTH_WORDS).join("|")})`), win: (mm) => { const mn = MONTH_WORDS[mm[2]]; const y = Number(today.slice(0, 4)); const cur = Number(today.slice(5, 7)); const yy = mn > cur ? y - 1 : y; const first = `${yy}-${String(mn).padStart(2, "0")}-01`; return { from: first, to: addDays(addMonths(first, 1), -1), es: mm[2], en: mm[2] }; } },
    ];
    for (const c of cand) { const mm = q.match(c.re); if (mm) spots.push({ idx: mm.index, win: c.win(mm) }); }
    if (spots.length >= 2) {
      spots.sort((a, b) => a.idx - b.idx);
      const parts = spots.slice(0, 2).map(({ win }) => {
        const set = sold.filter((p) => p.soldOn && p.soldOn >= win.from && p.soldOn <= win.to);
        const total = set.reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
        return `${L("Ventas de", "Sales of")} ${es ? win.es : win.en}: ${money(total)}`;
      });
      return { family: "ventas", text: parts.join(". ") + "." };
    }
  }
  // Ventanas explícitas que relativeWindow no trae: el rango de
  // días dentro de un mes («del 10 al 15 de noviembre»), la
  // semana ordinal de un mes («la primera semana de
  // noviembre»), la semana antepasada (la de calendario, lunes
  // a domingo, como la pasada) y el fragmento de un mes solo
  // («¿y en octubre?» nombra su ventana). Sustituir cualquiera
  // de ellas por el mes entero o por el total era la clase A
  // de la cacería.
  let explicitWin = null;
  let forceSales = false;
  let forceProfit = false;
  {
    const MN = Object.keys(MONTH_WORDS).join("|");
    const baseOf = (mn) => { const y = Number(today.slice(0, 4)); const cur = Number(today.slice(5, 7)); return `${mn > cur ? y - 1 : y}-${String(mn).padStart(2, "0")}`; };
    let em = q.match(new RegExp(`entre el (\\d{1,2}) y el (\\d{1,2}) de (${MN})`));
    if (em) {
      const base = baseOf(MONTH_WORDS[em[3]]);
      explicitWin = { from: `${base}-${em[1].padStart(2, "0")}`, to: `${base}-${em[2].padStart(2, "0")}`, label: { es: `del ${em[1]} al ${em[2]} de ${em[3]}`, en: `${em[3]} ${em[1]} to ${em[2]}` } };
    } else if ((em = q.match(new RegExp(`desde (que empezo |que comenzo |el inicio de )?(${MN}) hasta hoy`)))) {
      const base = baseOf(MONTH_WORDS[em[2]]);
      explicitWin = { from: `${base}-01`, to: today, label: { es: `desde que empezó ${em[2]} hasta hoy`, en: `since ${em[2]} began until today` } };
    } else if ((em = q.match(new RegExp(`(?:del|de) (\\d{1,2}) al (\\d{1,2}) de (${MN})`)))) {
      const base = baseOf(MONTH_WORDS[em[3]]);
      explicitWin = { from: `${base}-${em[1].padStart(2, "0")}`, to: `${base}-${em[2].padStart(2, "0")}`, label: { es: `del ${em[1]} al ${em[2]} de ${em[3]}`, en: `${em[3]} ${em[1]} to ${em[2]}` } };
    } else if ((em = q.match(new RegExp(`(${MN}) (\\d{1,2}) (?:to|through|-) (\\d{1,2})`))) || (em = q.match(new RegExp(`from (\\d{1,2}) to (\\d{1,2}) (?:of )?(${MN})`)))) {
      const monthName = MONTH_WORDS[em[3]] ? em[3] : em[1];
      const d1 = MONTH_WORDS[em[3]] ? em[1] : em[2];
      const d2 = MONTH_WORDS[em[3]] ? em[2] : em[3];
      const base = baseOf(MONTH_WORDS[monthName]);
      explicitWin = { from: `${base}-${String(d1).padStart(2, "0")}`, to: `${base}-${String(d2).padStart(2, "0")}`, label: { es: `del ${d1} al ${d2} de ${monthName}`, en: `${monthName} ${d1} to ${d2}` } };
    } else if ((em = q.match(new RegExp(`(primera|segunda|tercera|cuarta|ultima) semana de (${MN})`))) || (em = q.match(new RegExp(`(first|second|third|fourth|last) week of (${MN})`)))) {
      const ord = { primera: 1, first: 1, segunda: 2, second: 2, tercera: 3, third: 3, cuarta: 4, fourth: 4, ultima: 5, last: 5 }[em[1]];
      const base = baseOf(MONTH_WORDS[em[2]]);
      const lastN = Number(addDays(addMonths(`${base}-01`, 1), -1).slice(8, 10));
      const spans = { 1: [1, 7], 2: [8, 14], 3: [15, 21], 4: [22, lastN], 5: [lastN - 6, lastN] };
      const [d1, d2] = spans[ord];
      explicitWin = { from: `${base}-${String(d1).padStart(2, "0")}`, to: `${base}-${String(d2).padStart(2, "0")}`, label: { es: `la ${em[1]} semana de ${em[2]}`, en: `the ${em[1]} week of ${em[2]}` } };
    } else if (/(semana antepasada|la semana antes de la pasada|week before last)/.test(q)) {
      const dow = (new Date(parseDay(today)).getUTCDay() + 6) % 7;
      const mon = addDays(today, -dow - 14);
      explicitWin = { from: mon, to: addDays(mon, 6), label: { es: "la semana antepasada", en: "the week before last" } };
    } else {
      const bare = q.replace(/[¿?¡!.,]/g, "").trim().replace(/^(y|and|e) /, "");
      const fm = bare.match(new RegExp(`^(en )?(${MN})$`));
      if (fm) {
        const base = baseOf(MONTH_WORDS[fm[2]]);
        explicitWin = { from: `${base}-01`, to: addDays(addMonths(`${base}-01`, 1), -1), label: { es: fm[2], en: fm[2] } };
        forceSales = true;
      } else if (/^(ayer|antier|anteayer|hoy|ayer|today|yesterday|la semana pasada|esta semana|el mes pasado|este mes|last week|this week|last month|this month)$/.test(bare)) {
        // El fragmento que es SOLO una ventana («y ayer») es una
        // pregunta de ventas sobre esa ventana: el fragmento
        // nombra su tiempo (ejército, U2).
        explicitWin = relativeWindow(bare, today);
        forceSales = true;
      } else {
        // El fragmento mínimo con medida y mes («ganancia
        // noviembre», «how much did i make en noviembre») pide
        // esa medida en ese mes: no cae al total (ejército,
        // clase N). Pero la ventana más fina manda: si la
        // pregunta trae un marco que relativeWindow resuelve
        // (el tercio del mes, «antes de», «desde»), ese marco
        // es la ventana y el mes suelto no lo aplana al mes
        // entero (cura del ejército en regresión, 2026-12-05).
        const toks = bare.split(/\s+/).filter(Boolean);
        const mm = bare.match(new RegExp(`(${MN})`));
        // Con una clase nombrada («¿qué botas se vendieron en
        // octubre?»), la pregunta es por el conjunto de esa
        // clase en el mes, no por el dinero del mes: el
        // fragmento de dinero cede a la puerta de conjuntos.
        const catScoped = tokensOf(bare).some((t) => ["boot", "watch", "sneaker", "hat", "wallet", "cap", "belt"].includes(t));
        if (mm && toks.length <= 7 && !relativeWindow(q, today) && !catScoped) {
          const base = baseOf(MONTH_WORDS[mm[1]]);
          if (/(ganancia|profit|gane|gano|make|made)/.test(bare)) {
            explicitWin = { from: `${base}-01`, to: addDays(addMonths(`${base}-01`, 1), -1), label: { es: mm[1], en: mm[1] } };
            forceProfit = true;
          } else if (/(ventas|sales|vendi|vendio|saque|revenue)/.test(bare)) {
            explicitWin = { from: `${base}-01`, to: addDays(addMonths(`${base}-01`, 1), -1), label: { es: mm[1], en: mm[1] } };
            forceSales = true;
          }
        }
      }
    }
    // Ninguna ventana de lectura pasa de hoy: el rango pedido
    // que cruza hoy cierra en los datos de hoy.
    if (explicitWin && explicitWin.to > today) explicitWin = { ...explicitWin, to: today };
  }
  const w = explicitWin ?? relativeWindow(q, today);
  if (!w) return null;
  const inW = (iso) => iso && iso >= w.from && iso <= w.to;
  if (forceProfit) {
    // La ganancia de la casa: sobre las ventas con precio, con
    // el costo que la tarjeta trae (sin costo anotado, cero),
    // la misma cuenta de la lectura de ganancia.
    const set = sold.filter((p) => inW(p.soldOn) && p.saleCents != null);
    const profit = set.reduce((a, p) => a + (p.saleCents - (p.costCents ?? 0)) * p.qty, 0);
    return { family: "ganancia", text: `${L("Ganancia de", "Profit of")} ${w.label[lang]}: ${money(profit)}.` };
  }
  const winLabel = `${w.label[lang]} (${longDay(w.from, lang)}${w.from !== w.to ? ` – ${longDay(w.to, lang)}` : ""})`;
  const salesFrame = forceSales || /(vend|sell|sold|cobr|collect|ingres|sales|revenue)/.test(q);
  const arrivalsFrame = /(lleg|arriv|recib|entraron|entradas|nuevo)/.test(q);
  let out = null;
  if (salesFrame) {
    const set = sold.filter((p) => inW(p.soldOn));
    const total = set.reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
    const units = set.reduce((a, p) => a + p.qty, 0);
    const noPrice = set.filter((p) => p.saleCents == null);
    out = { family: "ventas", text: `${L("Ventas de", "Sales of")} ${winLabel}: ${set.length} ${L("tarjetas", "cards")}, ${units} ${L("unidades", "units")}, ${money(total)}${noPrice.length ? ` (${L("una sin precio anotado", "one with no price recorded")}: ${noPrice.map((p) => p.name).join(", ")})` : ""}.` };
  } else if (arrivalsFrame) {
    const set = pieces.filter((p) => inW(p.receivedOn));
    // El destino de lo que llegó en la ventana («¿las botas que
    // llegaron el mes pasado ya se fueron?»): se contesta el
    // estado de esas llegadas, no solo su lista (ejército, U8).
    if (/(ya se fueron|se vendieron|ya salieron|se fueron|ya no estan|gone|already (left|sold))/.test(q) && set.length) {
      const qT = new Set(tokensOf(q));
      const scoped = set.filter((p) => tokensOf(p.category || "").some((t) => qT.has(t)));
      const use = scoped.length ? scoped : set;
      const names = [...new Set(use.map((p) => p.name))].join(", ");
      const soldN = use.filter((p) => p.status === "sold" || p.wasSold).length;
      if (soldN === use.length) return { family: "ventas", text: `${L("Lo que llegó en", "What arrived in")} ${winLabel}: ${names} — ${L("ya se vendieron", "they already sold")}.` };
      const parts = [...new Set(use.map((p) => STATUS_WORD[es ? "es" : "en"][p.status]))].join(", ");
      return { family: "ventas", text: `${L("Lo que llegó en", "What arrived in")} ${winLabel}: ${names} (${parts}).` };
    }
    out = { family: "existencias", text: `${L("Llegadas de", "Arrivals of")} ${winLabel}: ${set.length} ${L("tarjetas", "cards")}${set.length ? `: ${[...new Set(set.map((p) => p.name))].join(", ")}` : ""}.` };
  }
  if (!out) return null;
  // Convergencia: la ventana pasada y el piso como está hoy.
  if (salesFrame && /(sigue|siguen|queda|quedan|still|en mano hoy|on hand today)/.test(q)) {
    const units = pieces.filter((p) => p.status === "available").reduce((a, p) => a + p.qty, 0);
    out.text += ` ${L("Hoy quedan en mano", "On hand today")}: ${units} ${L("unidades", "units")}.`;
  }
  return out;
}

// ---------- L05 · Distribuciones y rankings ----------
// Cómo se reparte el piso y quién lidera: repartos por dimensión
// (marca, fuente, canal, cliente, talla, categoría), rankings con
// su empate nombrado, y porcentajes de un total. Cada respuesta
// nombra su medida y su base.
function l05Door(pieces, ads, q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const soldSet = pieces.filter((p) => p.status === "sold" || p.wasSold);
  const stockSet = pieces.filter((p) => p.status === "available" || p.status === "incoming");
  const DIMS = [
    { key: "brand", fam: "marcas", re: /(marca|marcas|brand)/, val: (p) => p.brand },
    { key: "source", fam: "fuentes", re: /(fuente|fuentes|source|proveedor)/, val: (p) => p.source },
    { key: "channel", fam: "canales", re: /(canal|canales|channel)/, val: (p) => p.channel },
    { key: "client", fam: "clientes", re: /(cliente|clientes|client|comprador)/, val: (p) => p.clientName },
    { key: "size", fam: "tallas", re: /(talla|tallas|size)/, val: (p) => (p.usSize ? `US ${p.usSize}` : p.sizeLabel || "") },
    { key: "category", fam: null, re: /(categoria|categorias|category|clase de pieza)/, val: (p) => p.category },
    { key: "status", fam: "existencias", re: /(estado|estados|status)/, val: (p) => STATUS_WORD[es ? "es" : "en"][p.status] },
  ];
  const MEASURES = {
    revenue: { set: soldSet, fn: (p) => (p.saleCents ?? 0) * p.qty, fmt: (v) => money(v), es: "ventas", en: "sales" },
    unitsSold: { set: soldSet, fn: (p) => p.qty, fmt: (v) => `${v}`, es: "unidades vendidas", en: "units sold" },
    capital: { set: stockSet, fn: (p) => p.costCents * p.qty, fmt: (v) => money(v), es: "capital comprometido", en: "committed capital" },
    stockUnits: { set: /(en mano|on hand)/.test(q) ? pieces.filter((p) => p.status === "available") : stockSet, fn: (p) => p.qty, fmt: (v) => `${v}`, es: "unidades en el piso", en: "units on the floor" },
    count: { set: pieces, fn: () => 1, fmt: (v) => `${v}`, es: "tarjetas", en: "cards" },
    countUnits: { set: pieces, fn: (p) => p.qty, fmt: (v) => `${v}`, es: "unidades", en: "units" },
  };
  const tally = (dim, measure) => {
    const m = MEASURES[measure];
    const map = new Map();
    for (const p of m.set) { const v = dim.val(p); if (!v) continue; map.set(v, (map.get(v) ?? 0) + m.fn(p)); }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  };
  const famOf = (dim, measure) => dim.fam ?? (measure === "revenue" ? "ventas" : measure === "capital" ? "capital" : "existencias");
  // Anuncios: el ranking y el reparto viven en la tabla de anuncios.
  // Contar anuncios («¿cuántos anuncios tengo?») es censo de L01,
  // no esta puerta: aquí solo entra el gasto.
  if (/(anuncio|anuncios|\bad\b|ads)/.test(q) && /(gast|spend|spent|costo|cost|repart|por producto|by product)/.test(q)) {
    if (!ads.length) return null;
    // Dos productos nombrados: comparación de L06, no ranking.
    {
      const qT = new Set(tokensOf(q));
      const namedAds = ads.filter((a) => tokensOf(a.product).some((t) => qT.has(t))).length;
      if (namedAds >= 2) return null;
    }
    if (/(cuanto|how much|total)/.test(q) && !/(mas|most|mayor|producto|product)/.test(q)) {
      const total = ads.reduce((a, x) => a + x.spentCents, 0);
      return { family: "anuncios", text: `${money(total)} ${L("en anuncios", "on ads")}.` };
    }
    if (/(repart|por producto|by product|desglos)/.test(q)) {
      const total = ads.reduce((a, x) => a + x.spentCents, 0);
      return { family: "anuncios", text: `${ads.map((x) => `${x.product} ${money(x.spentCents)}`).join(", ")}. ${L("Total", "Total")}: ${money(total)}.` };
    }
    const top = ads.reduce((a, x) => (x.spentCents > a.spentCents ? x : a));
    return { family: "anuncios", text: `${top.product}: ${money(top.spentCents)}.` };
  }
  // La mayoría de un total: una pregunta de sí o no con su
  // cuenta exacta («¿la mayoría de lo que tengo es botas?»).
  // Sin la cuenta, la lista del conjunto no la contesta
  // (cacería, clase D).
  if (/(mayoria|majority|la mayor parte|most of)/.test(q)) {
    const qT = new Set(tokensOf(q));
    for (const d of DIMS) {
      const values = [...new Set(pieces.map(d.val).filter(Boolean))];
      const hit = values.find((v) => tokensOf(v).every((t) => qT.has(t)));
      if (!hit) continue;
      const onHand = /(tengo|en mano|on hand|hay|have)/.test(q);
      const baseSet = onHand ? pieces.filter((p) => p.status === "available") : pieces;
      const totalU = baseSet.reduce((a, p) => a + p.qty, 0);
      const hitU = baseSet.filter((p) => d.val(p) === hit).reduce((a, p) => a + p.qty, 0);
      if (!totalU) return null;
      const yes = hitU * 2 > totalU;
      return { family: "existencias", text: `${yes ? L("Sí", "Yes") : L("No", "No")}: ${hit} ${L("son", "are")} ${hitU} de ${totalU} ${L("unidades", "units")}${onHand ? L(" en mano", " on hand") : ""}.` };
    }
    return null;
  }
  const dim = DIMS.find((d) => d.re.test(q));
  const measureFor = (d) => /(capital|invertid|comprometid|committed|invested)/.test(q) ? "capital"
    : /(unidades|units)/.test(q) && /(vend|sold|sell)/.test(q) ? "unitsSold"
    : /(se repite|se repiten|most common)/.test(q) || (d && d.key === "status" && /(unidades|units)/.test(q)) ? "countUnits"
    : d && d.key === "size" && !/(dinero|money|en dinero)/.test(q) ? "unitsSold"
    : /(cuantas piezas|cuantas tarjetas|mas piezas|most pieces|how many pieces|how many cards)/.test(q) ? "count"
    : /(en mano|en el piso|tengo|on hand|on the floor|quedan)/.test(q) && !/(vend)/.test(q) ? "stockUnits"
    : "revenue";
  // La parte sin vender del total que pasó: un porcentaje con
  // sus dos cifras («¿qué porcentaje permanece sin vender?»)
  // (ejército, U5).
  if (/(porcentaje|por ciento|percent|%)/.test(q) && /(sin vender|no se ha vendido|permanece|queda|unsold|not sold|left)/.test(q)) {
    const totalU = pieces.reduce((a, p) => a + p.qty, 0);
    const unsoldU = pieces.filter((p) => p.status === "available" || p.status === "incoming").reduce((a, p) => a + p.qty, 0);
    if (totalU) return { family: "nosemueve", text: `${L("Sin vender", "Unsold")}: ${unsoldU} ${L("de", "of")} ${totalU} ${L("unidades que pasaron por el piso", "units that passed through the floor")}, ${L("el", "the")} ${Math.round((unsoldU / totalU) * 100)}%.` };
  }
  // Lo más vendido, por su nombre de producto: la medida se
  // nombra (unidades y dinero) (ejército, U3).
  if (/(best seller|mas vendido|mejor vendido|lo que mas vendo|top seller|best selling|mas se vende|que mas vendo)/.test(q)) {
    const byName = new Map();
    for (const p of soldSet) {
      const e = byName.get(p.name) || { units: 0, rev: 0, cards: 0 };
      e.units += p.qty; e.rev += (p.saleCents ?? 0) * p.qty; e.cards += 1;
      byName.set(p.name, e);
    }
    const top = [...byName.entries()].sort((a, b) => (b[1].units - a[1].units) || (b[1].rev - a[1].rev))[0];
    if (top) return { family: "ventas", text: `${L("Lo más vendido es", "The best seller is")} ${top[0]}: ${money(top[1].rev)} ${L("en ventas", "in sales")} (${top[1].cards} ${L("tarjetas vendidas", "cards sold")}, ${top[1].units} ${L("unidades", "units")}).` };
  }
  // Porcentaje de un miembro nombrado: el miembro mismo nombra su
  // dimensión cuando la pregunta no la nombra («¿qué parte de las
  // unidades en mano son tenis?»).
  if (/(porcentaje|por ciento|percent|share|que parte|what part|%)/.test(q) && !/(creci|grow|growth|grew)/.test(q)) {
    const qT = new Set(tokensOf(q));
    for (const d of dim ? [dim] : DIMS) {
      const measure = measureFor(d);
      const rows = tally(d, measure);
      const total = rows.reduce((a, [, v]) => a + v, 0);
      const hit = rows.find(([v]) => tokensOf(v).every((t) => qT.has(t)));
      if (hit && total) {
        const pct = Math.round((hit[1] / total) * 100);
        return { family: famOf(d, measure), text: `${hit[0]}: ${pct}% (${MEASURES[measure].fmt(hit[1])} ${L("de", "of")} ${MEASURES[measure].fmt(total)}).` };
      }
    }
    return null;
  }
  // El extremo de precio de lo vendido («lo más caro que
  // vendí», «lo más barato»): la tarjeta extrema por su precio
  // de venta, entre las que traen precio (ejército, U13).
  if (/(mas caro|mas barato|most expensive|cheapest|priciest|highest priced|lowest priced)/.test(q) && /(vend|sold|sell)/.test(q)) {
    const priced = soldSet.filter((p) => p.saleCents != null);
    if (priced.length) {
      const cheap = /(barato|cheapest|lowest)/.test(q);
      const top = priced.reduce((a, p) => (cheap ? (p.saleCents < a.saleCents ? p : a) : (p.saleCents > a.saleCents ? p : a)));
      return { family: "precios", text: `${top.name}: ${money(top.saleCents * top.qty)}.` };
    }
  }
  if (!dim) return null;
  const measure = measureFor(dim);
  const rows = tally(dim, measure);
  if (!rows.length) return null;
  const m = MEASURES[measure];
  const total = rows.reduce((a, [, v]) => a + v, 0);
  // Reparto completo. El desglose por estado es el censo de L01,
  // no un reparto de esta puerta.
  if (dim.key === "status" && /(repart|desglos|breakdown|break down|distribution)/.test(q)) return null;
  if (/(repart|distribu|desglos|breakdown|break down|distribution|por cada|de mayor a menor|highest to lowest|enumera|lista|list)/.test(q)) {
    const dimName = { brand: L("marca", "brand"), source: L("fuente", "source"), channel: L("canal", "channel"), client: L("cliente", "client"), size: L("talla", "size"), category: L("categoría", "category"), status: L("estado", "status") }[dim.key];
    return { family: famOf(dim, measure), text: `${L("Por", "By")} ${dimName} (${L(m.es, m.en)}): ${rows.map(([v, x]) => `${v} ${m.fmt(x)}`).join(", ")}.` };
  }
  // Ranking: líder, segundo o menor, con empate nombrado. Si la
  // pregunta nombra dos miembros de la dimensión, es una elección
  // entre ellos: la responde la puerta de comparaciones (L06).
  const rankM = /(segund|second)/.test(q) ? 2 : /(menos|menor|least|smallest|worst)/.test(q) ? -1 : /(mas|mayor|mejor|most|biggest|top|best|leading|largest|principal)/.test(q) ? 1 : 0;
  if (!rankM) return null;
  {
    const qT = new Set(tokensOf(q));
    const namedCount = rows.filter(([v]) => tokensOf(v).every((t) => qT.has(t))).length;
    if (namedCount >= 2) return null;
  }
  if (rankM === 2) { if (rows.length < 2) return null; const [v, x] = rows[1]; return { family: famOf(dim, measure), text: `${v}: ${m.fmt(x)}.` }; }
  const target = rankM === 1 ? rows[0][1] : rows[rows.length - 1][1];
  const leaders = rows.filter(([, v]) => v === target);
  if (leaders.length > 1) return { family: famOf(dim, measure), text: `${L("Empate", "Tie")}: ${leaders.map(([v]) => v).join(` ${L("y", "and")} `)}: ${m.fmt(target)}.` };
  return { family: famOf(dim, measure), text: `${leaders[0][0]}: ${m.fmt(target)}.` };
}

// ---------- L06 · Comparaciones y cambios ----------
// Una lectura contra otra: período contra período, miembro contra
// miembro de una dimensión, conjunto contra conjunto. Toda
// comparación nombra las dos cifras y su diferencia; el empate
// se dice empate.
function l06Door(pieces, ads, q, lang, today) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const soldSet = pieces.filter((p) => p.status === "sold" || p.wasSold);
  const sumSales = (list, win) => list.filter((p) => p.soldOn && (!win || (p.soldOn >= win.from && p.soldOn <= win.to))).reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
  const sumProfit = (list, win) => list.filter((p) => p.soldOn && p.saleCents != null && (!win || (p.soldOn >= win.from && p.soldOn <= win.to))).reduce((a, p) => a + (p.saleCents - p.costCents) * p.qty, 0);
  const cmpText = (nameA, va, nameB, vb, fmt) => va === vb
    ? `${nameA}: ${fmt(va)}. ${nameB}: ${fmt(vb)}. ${L("Empate", "Tie")}.`
    : `${nameA}: ${fmt(va)}. ${nameB}: ${fmt(vb)}. ${L("Diferencia", "Difference")}: ${fmt(Math.abs(va - vb))} ${L("a favor de", "in favor of")} ${va > vb ? nameA : nameB}.`;
  // Ventanas comparables: relativas y meses nombrados.
  const winCands = [
    { re: /(semana pasada|last week)/, win: () => relativeWindow(q.includes("semana pasada") || q.includes("last week") ? q : q, today) },
  ];
  const findWindows = () => {
    const spots = [];
    const cands = [
      { re: /(semana pasada|last week)/, make: () => { const w = relativeWindow("la semana pasada", today); return w && { ...w, es: "la semana pasada", en: "last week" }; } },
      { re: /(esta semana|this week)/, make: () => { const w = relativeWindow("esta semana", today); return w && { ...w, es: "esta semana", en: "this week" }; } },
      { re: /(mes pasado|last month)/, make: () => { const w = relativeWindow("el mes pasado", today); return w && { ...w, es: "el mes pasado", en: "last month" }; } },
      { re: /(\bel pasado\b)/, make: () => { const w = relativeWindow("el mes pasado", today); return w && { ...w, es: "el mes pasado", en: "last month" }; } },
      { re: /(este mes|this month)/, make: () => { const w = relativeWindow("este mes", today); return w && { ...w, es: "este mes", en: "this month" }; } },
      { re: /(ano pasado|last year)/, make: () => { const w = relativeWindow("el ano pasado", today); return w && { ...w, es: "el año pasado", en: "last year" }; } },
      { re: /(este ano|this year)/, make: () => { const w = relativeWindow("este ano", today); return w && { ...w, es: "este año", en: "this year" }; } },
    ];
    const MONTH_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    for (const name of Object.keys(MONTH_WORDS)) {
      cands.push({ re: new RegExp(`(^|\\s)${name}(?=\\s|[?.,]|$)|(^|\\s)${MONTH_EN[MONTH_WORDS[name] - 1].toLowerCase()}(?=\\s|[?.,]|$)`), make: () => { const mn = MONTH_WORDS[name]; const y = Number(today.slice(0, 4)); const cur = Number(today.slice(5, 7)); const yy = mn > cur ? y - 1 : y; const first = `${yy}-${String(mn).padStart(2, "0")}-01`; return { from: first, to: addDays(addMonths(first, 1), -1), es: name, en: MONTH_EN[mn - 1] }; } });
    }
    for (const c of cands) { const mm = q.match(c.re); if (mm) { const w = c.make(); if (w) spots.push({ idx: mm.index, w }); } }
    spots.sort((a, b) => a.idx - b.idx);
    // Un mismo mes puede casar por su nombre en dos idiomas
    // (MONTH_WORDS trae claves en español y en inglés): una sola
    // ventana por mes.
    const seen = new Set();
    return spots.map((s) => s.w).filter((w) => (seen.has(w.from) ? false : (seen.add(w.from), true)));
  };
  const hasCmpFrame = /(vs|versus|contra|frente a|compara|compare|difference|diferencia|mas que|menos que|more than|less than|cuanto mas|cuanto menos|how much more|how much less|entre .* y |between |mejor|peor|mayor|menor|faster|slower|cheaper|better|worse|bigger|smaller|mas rapido|mas lento|mas caro|mas barato|lo mismo|the same|igual|iguales)/;
  // Crecimiento en porcentaje entre dos ventanas, de un miembro o
  // del total: se calcula solo si la base existe y es mayor que
  // cero; si la base falta, es frontera nombrada.
  if (/(porcentaje|percent|%)/.test(q) && /(creci|grow|growth|grew)/.test(q)) {
    const wins = findWindows();
    if (wins.length >= 2) {
      const qT = new Set(tokensOf(q));
      const DIMS_G = [(p) => p.category, (p) => p.brand, (p) => p.source, (p) => p.channel, (p) => p.clientName];
      let member = null;
      for (const val of DIMS_G) {
        const values = [...new Set(soldSet.map(val).filter(Boolean))];
        const hit = values.find((v) => tokensOf(v).every((t) => qT.has(t)));
        if (hit) { member = { val, hit }; break; }
      }
      const inWin = (w) => soldSet.filter((p) => p.soldOn && p.soldOn >= w.from && p.soldOn <= w.to && (!member || member.val(p) === member.hit));
      const va = inWin(wins[0]).reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
      const vb = inWin(wins[1]).reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
      if (va === 0) return { family: "frontera", text: es ? `Ventory no guarda la base de ese crecimiento: en ${wins[0].es} no hay ventas con precio anotado de ${member ? member.hit : "esa lectura"}: eso queda fuera de sus tarjetas y de sus lecturas.` : `Ventory does not hold the base of that growth: in ${wins[0].en} there are no priced sales of ${member ? member.hit : "that reading"}: that stays outside its cards and its readings.` };
      const pct = Math.round(((vb - va) / va) * 100);
      return { family: "ventas", text: `${member ? member.hit : L("Ventas", "Sales")}: ${money(va)} → ${money(vb)}: ${pct >= 0 ? "+" : ""}${pct}%.` };
    }
  }
  // Período contra período.
  {
    const wins = findWindows();
    if ((hasCmpFrame.test(q) || /( o | or )/.test(q) || (wins.length >= 2 && /(mas|more|cuanto|cuanta|how much|diferencia|difference)/.test(q))) && wins.length >= 2) {
      // «Entre octubre y noviembre» con pregunta de total no es
      // una comparación: es una ventana sola, y su respuesta es
      // la suma de la unión (cacería, clase A: el secuestro de
      // la comparación servía las dos cifras sin la suma).
      if (/(entre|between)/.test(q) && !/(diferencia|difference|mejor|better|compara|compare|versus|contra|\bvs\b|mas que|more than)/.test(q)) {
        const from = wins[0].from < wins[1].from ? wins[0].from : wins[1].from;
        const to = wins[0].to > wins[1].to ? wins[0].to : wins[1].to;
        const totalU = soldSet.filter((p) => p.soldOn && p.soldOn >= from && p.soldOn <= to).reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
        return { family: "ventas", text: `${L("Entre", "Between")} ${L(wins[0].es, wins[0].en)} ${L("y", "and")} ${L(wins[1].es, wins[1].en)}: ${money(totalU)}.` };
      }
      // Con una clase nombrada, la comparación de períodos se
      // acota a esa clase y cuenta sus tarjetas («¿vendí más
      // botas este mes o el pasado?») (ejército, U6).
      const qT2 = new Set(tokensOf(q));
      const catT = ["boot", "watch", "sneaker", "hat", "wallet", "cap", "belt"].find((t) => qT2.has(t));
      if (catT) {
        const cnt = (w) => soldSet.filter((p) => p.soldOn && p.soldOn >= w.from && p.soldOn <= w.to && tokensOf(p.category).includes(catT)).length;
        const va = cnt(wins[0]); const vb = cnt(wins[1]);
        const catName = (pieces.find((p) => tokensOf(p.category).includes(catT)) || {}).category || catT;
        const cardW = (n) => (n === 1 ? L("tarjeta", "card") : L("tarjetas", "cards"));
        return { family: "ventas", text: `${catName}: ${L(wins[0].es, wins[0].en)} ${va} ${cardW(va)}, ${L(wins[1].es, wins[1].en)} ${vb} ${cardW(vb)}.` };
      }
      const profit = /(ganancia|ganancias|profit|margen|margin)/.test(q);
      const units = /(unidades|units)/.test(q);
      const calc = (w) => units ? soldSet.filter((p) => p.soldOn && p.soldOn >= w.from && p.soldOn <= w.to).reduce((a, p) => a + p.qty, 0) : profit ? sumProfit(soldSet, w) : sumSales(soldSet, w);
      const va = calc(wins[0]); const vb = calc(wins[1]);
      return { family: profit ? "ganancia" : "ventas", text: cmpText(L(wins[0].es, wins[0].en), va, L(wins[1].es, wins[1].en), vb, units ? (v) => `${v}` : money) };
    }
  }
  // Capital en mano contra capital en camino. Si la pregunta
  // pide el total comprometido entre los dos, es una suma y no
  // una comparación: cede a la lectura de capital.
  if (/(en mano|on[ -]hand)/.test(q) && /(en camino|incoming|por llegar)/.test(q) && /(capital|dinero|money|mas|more|diferencia|difference|compar)/.test(q) && !/(comprometid|committed|en total|in total|suma|add up)/.test(q)) {
    const hand = pieces.filter((p) => p.status === "available").reduce((a, p) => a + p.costCents * p.qty, 0);
    const way = pieces.filter((p) => p.status === "incoming").reduce((a, p) => a + p.costCents * p.qty, 0);
    return { family: "capital", text: cmpText(L("En mano", "On hand"), hand, L("En camino", "Incoming"), way, money) };
  }
  // Dos tarjetas nombradas por su nombre entero: duración o
  // precio, una contra otra. Va antes del miembro contra miembro:
  // «el reloj Casio contra el reloj Seiko» nombra tarjetas, no la
  // marca en abstracto.
  {
    const qT = new Set(tokensOf(q));
    const named = pieces.filter((p) => { const nt = tokensOf(p.name); return nt.length >= 2 && nt.every((t) => qT.has(t)); });
    // Un nombre puede tener varias tarjetas: manda la primera en
    // el orden vendida, en mano, demás (un Map pisaría con la
    // última, que puede ser la guardada sin venta).
    const byName = new Map();
    for (const p of [...named].sort((a, b) => (a.status === "sold" || a.wasSold ? 0 : a.status === "available" ? 1 : 2) - (b.status === "sold" || b.wasSold ? 0 : b.status === "available" ? 1 : 2))) if (!byName.has(p.name)) byName.set(p.name, p);
    const distinct = [...byName.values()];
    if (distinct.length >= 2 && hasCmpFrame.test(q)) {
      const [a, b] = distinct;
      if (/(tardo|tarda|took|take|dias|days)/.test(q) && a.receivedOn && a.soldOn && b.receivedOn && b.soldOn) {
        return { family: "rotacion", text: cmpText(a.name, daysBetween(a.receivedOn, a.soldOn), b.name, daysBetween(b.receivedOn, b.soldOn), (v) => `${v} ${L("días", "days")}`) };
      }
      if (/(precio|price)/.test(q) && a.saleCents != null && b.saleCents != null) {
        return { family: "pieza", text: cmpText(a.name, a.saleCents, b.name, b.saleCents, money) };
      }
    }
  }
  // Miembro contra miembro de una dimensión.
  const DIMS = [
    { fam: "marcas", val: (p) => p.brand },
    { fam: "fuentes", val: (p) => p.source },
    { fam: "canales", val: (p) => p.channel },
    { fam: "clientes", val: (p) => p.clientName },
    { fam: "ventas", val: (p) => p.category },
  ];
  if (hasCmpFrame.test(q) || (/( o | or )/.test(q) && /(mas|more|cuanto|how much|diferencia|difference|compara|compare|dejo|brought)/.test(q))) {
    const qT = new Set(tokensOf(q));
    // Un valor de dimensión también se nombra en su otra lengua
    // asentada («en persona» nombra el canal "In person").
    const valHit = (v) => { const vt = tokensOf(v); return (vt.length > 0 && vt.every((t) => qT.has(t))) || (fold(v) === "in person" && qT.has("persona")) || (fold(v) === "en persona" && qT.has("person")); };
    for (const d of DIMS) {
      const capital = /(capital|invertid|comprometid|committed|tied up|metido)/.test(q);
      const base = capital ? pieces.filter((p) => p.status === "available" || p.status === "incoming") : soldSet;
      const values = [...new Set(base.map(d.val).filter(Boolean))];
      const hits = values.filter(valHit);
      if (hits.length >= 2) {
        // La rotación también es una medida: «¿cuál se mueve
        // más rápido?» compara los días medios a la venta de
        // cada miembro (ejército, U6).
        if (/(rapido|faster|fastest|mueven|mueve|rotan|rota|tardan|se mueve|moves)/.test(q)) {
          const avg = (v) => { const t = soldSet.filter((p) => d.val(p) === v && p.receivedOn && p.soldOn); return t.length ? Math.round(t.reduce((a, p) => a + daysBetween(p.receivedOn, p.soldOn), 0) / t.length) : null; };
          const aa = avg(hits[0]), ab = avg(hits[1]);
          if (aa != null && ab != null && aa !== ab) {
            const [wName, wAvg, lAvg] = aa < ab ? [hits[0], aa, ab] : [hits[1], ab, aa];
            return { family: "rotacion", text: `${wName} ${L("se mueve más rápido", "moves faster")}: ${wAvg} ${L("días en promedio contra", "days on average against")} ${lAvg}.` };
          }
        }
        // La medida la nombra la pregunta: «qué se vende más»
        // cuenta unidades; «qué me deja más» lee la ganancia
        // (solo sobre ventas con costo, y la venta sin costo se
        // nombra fuera, como en el margen); sin medida nombrada,
        // el dinero de las ventas (cacería, clase D).
        const units = /(unidades|units)/.test(q) || /(que se vende mas|que se venden mas|what sells (more|most|best)|sells the most)/.test(q);
        const profit = !units && /(deja|dejo|dejan|dejaron|leaves|profit|ganancia|neto|net)/.test(q) && !/(ventas|sales|ingresos|revenue)/.test(q);
        const calc = (v) => capital ? base.filter((p) => d.val(p) === v).reduce((a, p) => a + p.costCents * p.qty, 0)
          : units ? soldSet.filter((p) => d.val(p) === v).reduce((a, p) => a + p.qty, 0)
          : profit ? soldSet.filter((p) => d.val(p) === v).reduce((a, p) => a + (p.costCents > 0 && p.saleCents != null ? (p.saleCents - p.costCents) * p.qty : 0), 0)
          : soldSet.filter((p) => d.val(p) === v).reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
        let text = cmpText(hits[0], calc(hits[0]), hits[1], calc(hits[1]), units ? (v) => `${v} ${v === 1 ? L("unidad", "unit") : L("unidades", "units")}` : money);
        if (profit) {
          const uncosted = [...new Set(soldSet.filter((p) => (d.val(p) === hits[0] || d.val(p) === hits[1]) && p.saleCents != null && !(p.costCents > 0)).map((p) => p.name))];
          if (uncosted.length) text += ` ${L("Sin costo anotado, fuera de la ganancia", "With no recorded cost, outside the profit")}: ${uncosted.join(", ")}.`;
        }
        return { family: capital ? "capital" : profit ? "ganancia" : d.fam, text };
      }
    }
    // Elección entre dos miembros («¿qué fuente vende más, Temu o
    // AliExpress?»): gana el mayor y se nombran las dos cifras.
    if (/(que (marca|fuente|canal|cliente|categoria)|which (brand|source|channel|client|category))/.test(q)) {
      for (const d of DIMS) {
        const values = [...new Set(soldSet.map(d.val).filter(Boolean))];
        const hits = values.filter(valHit);
        if (hits.length >= 2) {
          const rev = (v) => soldSet.filter((p) => d.val(p) === v).reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
          return { family: d.fam, text: cmpText(hits[0], rev(hits[0]), hits[1], rev(hits[1]), money) };
        }
      }
    }
  }
  // El grupo contra el miembro: «en persona o por internet» —
  // internet es el resto de los canales con red, sumados
  // (ejército, U6; la clase D servía un solo lado).
  if (/(internet|en linea|online)/.test(q) && /(en persona|in person)/.test(q) && /(gano|gana|vende|vendo|deja|sales|sell|more|mas)/.test(q)) {
    const inPerson = soldSet.filter((p) => fold(p.channel || "") === "in person");
    const online = soldSet.filter((p) => p.channel && fold(p.channel) !== "in person");
    const sum = (l) => l.reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
    const chans = [...new Set(online.map((p) => p.channel))].join(", ");
    return { family: "canales", text: `${L("Por internet", "Online")} (${chans}): ${money(sum(online))}. ${L("En persona", "In person")}: ${money(sum(inPerson))}.` };
  }
  // Un miembro de la comparación que no existe en el piso («el
  // reloj de bolsillo»): la clase vacía se declara vacía, no se
  // rellena con otra tarjeta (ejército, U6).
  if (/( o | or )/.test(q) && /(dejo|deja|mas|more|which|cual)/.test(q)) {
    const qT = new Set(tokensOf(q));
    const CAT_T = new Set(["boot", "watch", "sneaker", "hat", "wallet", "cap", "belt"]);
    const catHit = [...qT].find((t) => CAT_T.has(t));
    if (catHit) {
      const parts = q.split(/ o | or /);
      const STOP = new Set(["el", "la", "de", "del", "cual", "que", "me", "mi", "es", "un", "una", "the", "of", "en", "y", "por", "con", "se", "lo", "las", "los", "le", "dejo", "dejó", "mas", "more", "which", "did", "does"]);
      const sideWords = (s) => s.replace(/[¿?¡!.,]/g, "").split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w) && !CAT_T.has(TOKEN_CANON[w] ?? w));
      const known = (s) => { const st = new Set(tokensOf(s)); return pieces.some((p) => [p.name, p.brand, p.source, p.channel, p.clientName, p.subcategory].some((v) => v && tokensOf(v).some((t) => st.has(t)))); };
      const emptySide = parts.find((s) => sideWords(s).length >= 1 && !known(s));
      const knownSide = parts.find((s) => known(s));
      if (emptySide && knownSide) {
        const set = soldSet.filter((p) => tokensOf(p.category).includes(catHit));
        const profitMode = /(deja|dejo|dejan|dejaron|profit|ganancia|neto)/.test(q);
        const val = profitMode ? set.reduce((a, p) => a + (p.costCents > 0 && p.saleCents != null ? (p.saleCents - p.costCents) * p.qty : 0), 0) : set.reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
        const phrase = sideWords(emptySide).join(" ");
        const catName = set.length ? set[0].category : catHit;
        return { family: profitMode ? "ganancia" : "ventas", text: `${L("De", "Of")} ${phrase}: ${L("no hay ninguna tarjeta de esa clase en el piso", "there is no card of that kind on the floor")}. ${L("La clase que sí hay", "The class that does exist")} (${catName}) ${profitMode ? L("dejó", "left") : L("vendió", "sold")} ${money(val)}.` };
      }
    }
  }
  // La venta más rápida contra la más lenta.
  if (/(rapida|rapido|fastest).*(lenta|lento|slowest)|(lenta|lento|slowest).*(rapida|rapido|fastest)/.test(q)) {
    const timed = soldSet.filter((p) => p.receivedOn && p.soldOn).map((p) => ({ p, d: daysBetween(p.receivedOn, p.soldOn) })).sort((a, b) => a.d - b.d);
    if (timed.length >= 2) {
      const f = timed[0]; const s = timed[timed.length - 1];
      return { family: "rotacion", text: cmpText(`${f.p.name} (${L("la más rápida", "the fastest")})`, f.d, `${s.p.name} (${L("la más lenta", "the slowest")})`, s.d, (v) => `${v} ${L("días", "days")}`) };
    }
  }
  // Vendidas contra en mano, en unidades.
  if (/(vendid|sold)/.test(q) && /(en mano|on hand)/.test(q) && /(contra|versus|vs| o | or |compar)/.test(q)) {
    const soldU = soldSet.reduce((a, p) => a + p.qty, 0);
    const handU = pieces.filter((p) => p.status === "available").reduce((a, p) => a + p.qty, 0);
    return { family: "existencias", text: cmpText(L("Vendidas", "Sold"), soldU, L("En mano", "On hand"), handU, (v) => `${v}`) };
  }
  // Piezas en mano contra en camino.
  if (/(en mano|on hand)/.test(q) && /(en camino|incoming)/.test(q) && /(cuantas|how many|piezas|pieces|unidades|units)/.test(q)) {
    const handU = pieces.filter((p) => p.status === "available").reduce((a, p) => a + p.qty, 0);
    const wayU = pieces.filter((p) => p.status === "incoming").reduce((a, p) => a + p.qty, 0);
    return { family: "existencias", text: cmpText(L("En mano", "On hand"), handU, L("En camino", "Incoming"), wayU, (v) => `${v}`) };
  }
  // Gasto en anuncios, producto contra producto.
  if (/(anuncio|anuncios|\bad\b|ads)/.test(q) && hasCmpFrame.test(q) && ads.length >= 2) {
    const qT = new Set(tokensOf(q));
    const hits = ads.filter((a) => tokensOf(a.product).some((t) => qT.has(t)));
    if (hits.length >= 2) return { family: "anuncios", text: cmpText(hits[0].product, hits[0].spentCents, hits[1].product, hits[1].spentCents, money) };
  }
  return null;
}

// ---------- L07 · Historial y estados pasados ----------
// Lo que el Historial guarda: archivadas, guardadas, la marca
// wasSold (una tarjeta archivada o guardada que sí se vendió una
// vez), las salidas del piso y los regalos anotados en las notas.
// Lo borrado no existe en el programa: se declara sin registro,
// nunca se resucita (la guardia lo cubre).
function l07Door(pieces, q, lang) {
  const es07 = lang === "es";
  const L07 = (a, b) => (es07 ? a : b);
  // La primera venta del libro («¿qué fue lo primero que
  // vendí?»): la tarjeta vendida con la fecha de venta más
  // antigua (Bloque 2 del espejo, la frontera de P1).
  if (/(lo primero que vendi|primero que vendi|mi primera venta|primera venta fue|cual fue mi primera venta|first thing i sold|first thing i ever sold|my first sale|what was my first sale)/.test(q)) {
    const sold = pieces.filter((p) => (p.status === "sold" || p.wasSold) && p.soldOn).sort((a, b) => a.soldOn.localeCompare(b.soldOn));
    if (sold.length) { const p = sold[0]; return { family: "historial", text: `${p.name}: ${p.saleCents != null ? money(p.saleCents * p.qty) + ", " : ""}${L07("el", "on")} ${longDay(p.soldOn, lang)}.` }; }
  }
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const wasSoldSet = pieces.filter((p) => p.wasSold && p.status !== "sold");
  const archived = pieces.filter((p) => p.status === "archived");
  const kept = pieces.filter((p) => p.status === "kept");
  const names = (list) => list.map((p) => p.name).join(", ");
  // Un campo de la tarjeta archivada o guardada que la pregunta
  // señala (por su estado, su categoría o su nombre): si el
  // conjunto señalado tiene una sola tarjeta, el campo es de ella.
  {
    const statusSet = /(archiv)/.test(q) ? archived : /(guardad|kept)/.test(q) ? kept : null;
    if (statusSet && statusSet.length) {
      const qT = new Set(tokensOf(q));
      const narrowed = statusSet.filter((p) => tokensOf(p.name).some((t) => qT.has(t)) || qT.has(TOKEN_CANON[fold(p.category)] ?? fold(p.category)) || (p.brand && qT.has(fold(p.brand))));
      let pool = narrowed.length ? narrowed : statusSet;
      // Si el campo pedido solo lo trae una tarjeta del conjunto,
      // esa es la tarjeta señalada («la pieza archivada» con
      // cliente solo puede ser la que tiene cliente).
      if (/(cliente|client|quien .* compro|who bought)/.test(q)) pool = pool.filter((p) => p.clientName);
      if (/(canal|channel)/.test(q)) pool = pool.filter((p) => p.channel);
      if (pool.length === 1) {
        const p = pool[0];
        // Si la pregunta pide varios campos a la vez (canal y
        // precio y fecha), cede a la puerta de tarjeta, que los
        // responde todos en una sola respuesta.
        const multiField = /(a cuanto|for how much|cuanto|en que fecha|on what date|precio|price|cuando|when)/.test(q);
        if (/(cliente|client|quien .* compro|who bought)/.test(q) && p.clientName && !multiField) return { family: "pieza", text: `${p.name}: ${p.clientName}.` };
        if (/(canal|channel)/.test(q) && p.channel && !multiField) return { family: "pieza", text: `${p.name}: ${p.channel}.` };
        if (/(cobro|cobr|collected)/.test(q) && /(gano|ganó|earned|ganancia|profit)/.test(q) && p.saleCents != null) return { family: "ventas", text: `${p.name}: ${L("cobró", "collected")} ${money(p.saleCents * p.qty)}, ${L("ganó", "earned")} ${money((p.saleCents - p.costCents) * p.qty)}.` };
        if (/(cuanto costo|costo|cost|how much did .* cost)/.test(q)) return { family: "pieza", text: `${p.name}: ${L("costo", "cost")} ${money(p.costCents)}.` };
        if (/(cuando llego|when did .* arrive|llegada|arrival)/.test(q) && p.receivedOn) return { family: "pieza", text: `${p.name}: ${L("llegó", "arrived")} ${longDay(p.receivedOn, lang)}.` };
      }
    }
  }
  // La que más tiempo lleva fuera del piso activo: va antes de
  // la lista y del conjunto de fuera, que cuentan tarjetas.
  if (/(mas tiempo fuera|longest|mas antigua|oldest)/.test(q) && /(fuera|off|archiv|guardad|kept)/.test(q)) {
    const out = [...archived, ...kept].filter((p) => p.receivedOn).sort((a, b) => (a.receivedOn < b.receivedOn ? -1 : 1));
    if (out.length) return { family: "pieza", text: `${out[0].name}: ${L("llegó", "arrived")} ${longDay(out[0].receivedOn, lang)}.` };
  }
  // ¿Cuenta como vendido? La tarjeta nombrada manda: cuenta si
  // su estado es vendido o trae la marca wasSold.
  if (/(cuenta como vendido|counts as sold|cuenta como venta|count as sold)/.test(q)) {
    const qT = new Set(tokensOf(q));
    const hit = pieces.find((p) => (p.brand && qT.has(fold(p.brand))) || (tokensOf(p.name).length >= 2 && tokensOf(p.name).every((t) => qT.has(t))));
    if (hit) {
      const counts = hit.status === "sold" || hit.wasSold;
      return { family: "pieza", text: counts ? `${hit.name}: ${L("sí cuenta como vendido", "yes, it counts as sold")}.` : `${hit.name}: ${L("no cuenta como vendido", "no, it does not count as sold")}.` };
    }
  }
  // La nota de la tarjeta archivada o guardada que la pregunta
  // señala por su historia (la que nunca se vendió, la que sí).
  if (/(nota|note|dice)/.test(q) && /(archiv|guardad|archived|kept)/.test(q) && !pieces.some((p) => { const nt = tokensOf(p.name); return nt.length >= 1 && nt.every((t) => new Set(tokensOf(q)).has(t)); })) {
    let pool = /(guardad|kept)/.test(q) && !/(archiv)/.test(q) ? kept : archived;
    if (/(nunca se vend|never sold|no se vend)/.test(q)) pool = pool.filter((p) => !p.wasSold && p.status !== "sold");
    else if (/(si se vend|had sold|did sell)/.test(q)) pool = pool.filter((p) => p.wasSold || p.status === "sold");
    if (pool.length === 1) return { family: "pieza", text: pool[0].notes ? `${pool[0].name}: ${pool[0].notes}.` : `${pool[0].name}: ${L("su tarjeta no trae nota", "its card carries no note")}.` };
  }
  // Lista con nombres de un estado pasado.
  if (/(archiv|guardad|archived|kept)/.test(q) && /(que piezas|cuales|which|lista|list|hay|estan|tengo|have|are|enumera|enumerate)/.test(q) && !/(anuncio|ads?\b)/.test(q) && !/(dinero|money|cuanto|how much)/.test(q)) {
    const set = /(archiv)/.test(q) && /(guardad|kept)/.test(q) ? [...archived, ...kept] : /(guardad|kept)/.test(q) && !/(archiv)/.test(q) ? kept : archived;
    if (/(precio de venta|sale price)/.test(q)) {
      const priced = set.filter((p) => p.saleCents != null);
      return { family: "ventas", text: priced.length ? `${priced.map((p) => `${p.name}: ${money(p.saleCents)}`).join(", ")}.` : L("Ninguna trae precio de venta anotado.", "None carries a recorded sale price.") };
    }
    if (/(no se vend|nunca se vend|never sold|not sold)/.test(q)) {
      const unsold = set.filter((p) => !p.wasSold && p.status !== "sold");
      return { family: "existencias", text: unsold.length ? `${names(unsold)}.` : L("Todas se vendieron alguna vez.", "All of them sold at some point.") };
    }
    // Con marco de venta o de compra, la lista cede: eso lo
    // responden la marca wasSold, el campo de la tarjeta o el
    // conjunto de ventas. (Ceder es no responder aquí, nunca
    // cerrar la puerta entera.)
    if (!/(vend|sold|sell|sale|venta|dejo|bring|brought|compro|bought)/.test(q)) {
      // Un conjunto de una sola tarjeta, preguntado sin marco de
      // conteo ni plural, se lee como su tarjeta: familia pieza.
      // (Fallo de la otra mano en el cierre de L07.)
      if (set.length === 1 && !/(piezas|pieces|cuantas|cuantos|how many)/.test(q)) { const p = set[0]; return { family: "pieza", text: `${p.name}: ${money(p.wasSold || p.status === "sold" ? (p.saleCents ?? 0) : p.costCents)}.` }; }
      return { family: "existencias", text: `${set.length} ${L("tarjetas", "cards")}: ${names(set)}.` };
    }
  }
  // ¿Se vendió o se regaló? La tarjeta nombrada manda.
  if (/(se vendio o se regalo|sold or gifted|se vendio o se regalo)/.test(q)) {
    const qT = new Set(tokensOf(q));
    const hit = pieces.find((p) => tokensOf(p.name).some((t) => qT.has(t)) || qT.has(TOKEN_CANON[fold(p.category)] ?? fold(p.category)));
    if (hit) {
      if (hit.status === "sold" || hit.wasSold) return { family: "pieza", text: `${hit.name}: ${L("se vendió", "it sold")}: ${money(hit.saleCents ?? 0)}.` };
      if (/(gift|regal)/i.test(hit.notes || "")) return { family: "pieza", text: `${hit.name}: ${L("se regaló", "it was gifted")}.` };
    }
  }
  // Salidas vendidas de un mes nombrado.
  {
    const mm = q.match(new RegExp(`(${Object.keys(MONTH_WORDS).join("|")})`));
    if (mm && /(salieron|vendidas|sold|left)/.test(q) && /(cuantas|cuantos|how many)/.test(q)) {
      const mn = MONTH_WORDS[mm[1]];
      const n = pieces.filter((p) => (p.status === "sold" || p.wasSold) && p.soldOn && Number(p.soldOn.slice(5, 7)) === mn).length;
      return { family: "ventas", text: `${n} ${L("tarjetas", "cards")}.` };
    }
  }
  // El resumen del Historial: vendidas (con la marca wasSold
  // contada) y archivadas.
  if (/(historial|history)/.test(q) && /(muestra|dice|cuenta|tiene|shows|counts|holds|que hay|what)/.test(q)) {
    const soldSet = pieces.filter((p) => p.status === "sold" || p.wasSold);
    const units = soldSet.reduce((a, p) => a + p.qty, 0);
    const rev = soldSet.reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
    return { family: "historial", text: `${L("Vendidas", "Sold")}: ${soldSet.length} ${L("tarjetas", "cards")}, ${units} ${L("unidades", "units")}, ${money(rev)}. ${L("Archivadas", "Archived")}: ${archived.length} ${L("tarjetas", "cards")}.` };
  }
  if (/(cuantas tarjetas|how many cards)/.test(q) && /(historial|history)/.test(q)) {
    const n = pieces.filter((p) => p.status === "sold" || p.status === "archived" || p.wasSold).length;
    return { family: "historial", text: `${n} ${L("tarjetas", "cards")}.` };
  }
  // El conjunto vendido contando la marca: «¿cuántas unidades
  // vendidas hay contando la archivada que se vendió?»
  if (/(contando|counting|incluyendo|including)/.test(q) && /(archiv|archived)/.test(q) && /(vend|sold)/.test(q)) {
    const soldSet = pieces.filter((p) => p.status === "sold" || p.wasSold);
    const units = soldSet.reduce((a, p) => a + p.qty, 0);
    return { family: /(historial|history)/.test(q) ? "historial" : "ventas", text: `${L("Vendidas", "Sold")}: ${soldSet.length} ${L("tarjetas", "cards")}, ${units} ${L("unidades", "units")}.` };
  }
  // La marca wasSold: archivadas o guardadas que sí se vendieron.
  // Si la pregunta nombra una tarjeta concreta que no trae la
  // marca, cede a la puerta de tarjeta.
  {
    const qT = new Set(tokensOf(q));
    const namedOther = pieces.some((p) => !wasSoldSet.includes(p) && ((p.brand && qT.has(fold(p.brand))) || tokensOf(p.name).filter((t) => t.length > 2).every((t) => qT.has(t)) && tokensOf(p.name).length >= 2));
    if (namedOther && /(archiv|guardad|kept|archived)/.test(q) && /(vend|venta|sale|fecha|date)/.test(q)) return null;
  }
  if (/(archiv|guardad|kept|archived)/.test(q) && /(vendid|vendio|sold|se vend|venta|sale|dejo|bring|brought)/.test(q) && !/(se vendera|will .* sell|will be sold)/.test(q) && !/(canal|channel|en que fecha|on what date|quien la compro|quien lo compro|who bought|ganancia|profit)/.test(q)) {
    if (!wasSoldSet.length) return { family: "ventas", text: L("Ninguna tarjeta archivada o guardada trae una venta anterior.", "No archived or kept card carries an earlier sale.") };
    // Contar el conjunto con la marca es un conteo, no una venta:
    // familia existencias. (Fallo de la otra mano en L07.)
    if (/(cuantas|cuantos|how many)/.test(q) && !/(dinero|money|cuanto dejo|how much did|cuanto se)/.test(q)) {
      return { family: "existencias", text: `${wasSoldSet.length} ${L("tarjetas", "cards")}: ${names(wasSoldSet)}.` };
    }
    const moneyQ = /(cuanto|how much|dinero|money|dejo|brought)/.test(q);
    const total = wasSoldSet.reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
    return { family: "ventas", text: moneyQ ? `${names(wasSoldSet)}: ${money(total)}.` : `${names(wasSoldSet)}: ${wasSoldSet.map((p) => `${money(p.saleCents ?? 0)} (${longDay(p.soldOn, lang)})`).join(", ")}.` };
  }
  // La primera y la última venta del piso, y cuál de dos
  // nombradas se vendió primero: el historial también se
  // pregunta en voz de la calle (cacería, clase B). Las formas
  // del registro («la primera venta registrada del piso») son
  // de L01 y esta puerta cede ante ellas.
  {
    const soldDated = pieces.filter((p) => (p.status === "sold" || p.wasSold) && p.soldOn).sort((a, b) => (a.soldOn < b.soldOn ? -1 : 1));
    const registryFrame = /(registrada|registrado|recorded|del piso|of the floor|de todas|ever)/.test(q);
    if (soldDated.length && !registryFrame && /(primero que vend|primera venta|first (thing )?(i )?sold|first sale)/.test(q)) {
      const p = soldDated[0];
      return { family: "pieza", text: `${p.name}: ${money((p.saleCents ?? 0) * p.qty)}, ${L("el", "on")} ${longDay(p.soldOn, lang)}.` };
    }
    if (soldDated.length && !registryFrame && /(ultima venta|last sale|venta mas reciente|most recent sale|ultimo que se llevaron|ultima que se llevaron|lo ultimo que salio|last thing that left)/.test(q)) {
      const p = soldDated[soldDated.length - 1];
      return { family: "pieza", text: `${p.name}: ${money((p.saleCents ?? 0) * p.qty)}, ${L("el", "on")} ${longDay(p.soldOn, lang)}.` };
    }
    // La primera y la última LLEGADA del piso, en voz de la
    // calle («lo primero que me llegó», «lo último que me
    // trajeron»): el historial también cuenta llegadas
    // (ejército, U1 y U8).
    const arrived = pieces.filter((p) => p.receivedOn).sort((a, b) => (a.receivedOn < b.receivedOn ? -1 : 1));
    if (arrived.length && !registryFrame && /(primero que me llego|primera llegada|first arrival|que me llego primero|lo primero que llego)/.test(q)) {
      const p = arrived[0];
      return { family: "pieza", text: `${p.name}: ${L("llegó el", "arrived on")} ${longDay(p.receivedOn, lang)}.` };
    }
    if (arrived.length && !registryFrame && /(ultimo que me trajeron|ultima llegada|last arrival|lo ultimo que llego|ultimo que llego)/.test(q)) {
      const p = arrived[arrived.length - 1];
      return { family: "pieza", text: `${p.name}: ${L("llegó el", "arrived on")} ${longDay(p.receivedOn, lang)}.` };
    }
    // ¿Desde cuándo vendo? El principio del historial guardado:
    // la venta más vieja y la llegada más vieja, cada una con su
    // nombre (ejército, clase K).
    if (soldDated.length && /(desde cuando vendo|desde cuando estoy|cuando empece|cuando comence|when did i start|how long have i been selling|desde cuando estoy en esto)/.test(q)) {
      const first = soldDated[0];
      const arr = arrived.length ? arrived[0] : null;
      return { family: "ventas", text: `${L("Vendes desde el", "You have been selling since")} ${longDay(first.soldOn, lang)} (${L("la venta más vieja guardada", "the oldest recorded sale")}: ${first.name})${arr ? `; ${L("la llegada más vieja es del", "the oldest arrival is from")} ${longDay(arr.receivedOn, lang)} (${arr.name})` : ""}.` };
    }
    if (soldDated.length >= 2 && /(primero|first|antes|before)/.test(q) && /(vend|sold|sell)/.test(q)) {
      const qT = new Set(tokensOf(q));
      const CAT_T = new Set(["boot", "watch", "sneaker", "hat", "wallet", "cap", "belt"]);
      const namedTwo = soldDated.filter((p) => { const nt = tokensOf(p.name).filter((t) => !CAT_T.has(t)); return nt.length >= 1 && nt.every((t) => qT.has(t)); });
      const distinct = [...new Map(namedTwo.map((p) => [p.name, p])).values()];
      if (distinct.length === 2) {
        const [a, b] = distinct;
        return { family: "pieza", text: `${a.name} (${longDay(a.soldOn, lang)}) ${L("se vendió antes que", "sold before")} ${b.name} (${longDay(b.soldOn, lang)}).` };
      }
    }
  }
  // Regalos anotados en las notas.
  if (/(como regalo|de regalo|en regalo|regalaste|regale|regalaron|regalado|regalada|se regalo|fue regalo|gifted|was a gift|gave away)/.test(q) && /(que|salio|di |gave|which|what)/.test(q)) {
    const gifts = pieces.filter((p) => /(gift|regal)/i.test(p.notes || ""));
    if (gifts.length) return { family: "existencias", text: `${names(gifts)}.` };
  }
  // Fuera del piso activo: archivadas y guardadas juntas.
  if (/(fuera del piso|ya no estan en el piso|no estan activas|not active|left the floor|fuera de la vista|off the floor)/.test(q) || (/(no longer|ya no)/.test(q) && /(piso|floor|activ)/.test(q))) {
    const out = [...archived, ...kept];
    return { family: "existencias", text: `${out.length} ${L("tarjetas", "cards")}: ${names(out)}.` };
  }
  return null;
}

// ---------- L08 · El dinero ----------
// Las lecturas de dinero que el Asesor no trae como familia
// propia: el reembolso de compra sumado (baja el costo efectivo,
// nunca es una rebaja de precio), la mayor rebaja, lo cobrado
// contando envíos, el costo de lo vendido, el dinero por estado
// y por lugar, la venta sin precio nombrada como exclusión y la
// rebaja de una tarjeta nombrada. El envío cobrado no es
// ganancia y el margen solo vive sobre ventas con costo.
function l08Door(pieces, ads, q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const soldSet = pieces.filter((p) => p.status === "sold" || p.wasSold);
  // La ganancia total en la forma llana de la primera persona
  // («¿cuánto llevo ganado?», «how much have I earned?»): la
  // lectura de siempre sin la palabra técnica (Bloque 2 del
  // espejo, la frontera de P1: el piso con otra voz). Las formas
  // con ventana no pasan por aquí.
  const qT08 = new Set(tokensOf(q));
  const named08 = pieces.some((p) => { const nt = tokensOf(p.name); return nt.length >= 1 && nt.every((t) => qT08.has(t)); }) || pieces.some((p) => p.brand && qT08.has(fold(p.brand))) || pieces.some((p) => qT08.has(TOKEN_CANON[fold(p.category)] ?? fold(p.category)));
  if (!named08 && /(cuanto llevo ganado|cuanto he ganado|cuanto gane|how much have i earned|how much did i earn|what have i earned|how much have i made)/.test(q) && !/(mes|month|semana|week|hoy|today|ayer|yesterday|octubre|noviembre|october|november|ano|year|envio|delivery)/.test(q)) {
    const priced = soldSet.filter((p) => p.saleCents != null);
    const profit = priced.reduce((a, p) => a + (p.saleCents - (p.costCents ?? 0)) * p.qty, 0);
    return { family: "ganancia", text: `${L("Ganancia", "Profit")}: ${money(profit)}.` };
  }
  // «En la calle» es lo que viene en camino, a costo
  // (ejército, U8).
  if (/(en la calle|on the street)/.test(q)) {
    const way = pieces.filter((p) => p.status === "incoming");
    const total = way.reduce((a, p) => a + p.costCents * p.qty, 0);
    const units = way.reduce((a, p) => a + p.qty, 0);
    return { family: "capital", text: `${L("En la calle (en camino)", "On the street (incoming)")}: ${money(total)} ${L("a costo", "at cost")}, ${units} ${L("unidades", "units")}.` };
  }
  // «¿Dónde está el dinero que falta?»: premisa falsa con
  // cifras guardadas; se contesta con las cuentas, no con los
  // campos que faltan a las tarjetas (ejército, clase M).
  if (/(dinero que falta|falta dinero|plata que falta|missing money|dinero perdido)/.test(q)) {
    const priced = soldSet.filter((p) => p.saleCents != null);
    const rev = priced.reduce((a, p) => a + p.saleCents * p.qty, 0);
    const profit = priced.reduce((a, p) => a + (p.saleCents - (p.costCents ?? 0)) * p.qty, 0);
    return { family: "ventas", text: `${L("No hay dinero faltante en las cuentas: las ventas suman", "There is no missing money in the accounts: sales total")} ${money(rev)} ${L("y la ganancia", "and the profit")} ${money(profit)}.` };
  }
  // El ROI no es un dato guardado: su lectura en esta casa es
  // el margen, dado como margen (ejército, U15).
  if (/\broi\b|retorno de inversion|return on investment/.test(q)) {
    const costed = soldSet.filter((p) => p.saleCents != null && p.costCents > 0);
    const base = costed.reduce((a, p) => a + p.saleCents * p.qty, 0);
    const profit = costed.reduce((a, p) => a + (p.saleCents - p.costCents) * p.qty, 0);
    const pct = base ? Math.round((profit / base) * 100) : 0;
    return { family: "ganancia", text: `${L("El programa no guarda un ROI con ese nombre; su lectura es el margen: ganancia", "The program does not record an ROI by that name; its reading is the margin: profit")} ${money(profit)}, ${pct}% ${L("sobre las ventas con costo", "over the costed sales")}.` };
  }
  // Sin SKU en las tarjetas: «el más rentable» es la pieza con
  // más ganancia, nombrada como pieza (ejército, U15).
  if (/\bsku\b/.test(q) || (/(mas rentable|most profitable)/.test(q) && /(pieza|producto|item|tarjeta)/.test(q))) {
    const costed = soldSet.filter((p) => p.saleCents != null && p.costCents > 0).map((p) => ({ p, pr: (p.saleCents - p.costCents) * p.qty })).sort((a, b) => b.pr - a.pr);
    if (costed.length) return { family: "ganancia", text: `${L("No hay SKU en las tarjetas; por ganancia, la pieza más rentable es", "There are no SKUs on the cards; by profit, the most profitable piece is")} ${costed[0].p.name}: ${money(costed[0].pr)}.` };
  }
  // La ganancia de un conjunto nombrado por su clase o su
  // dimensión («las botas de la paca cuánto me dejaron»):
  // tarjeta por tarjeta con su cobro, su costo y su resto
  // (ejército, clase B).
  {
    const qT = new Set(tokensOf(q));
    const fullName = pieces.some((p) => { const nt = tokensOf(p.name); return nt.length >= 2 && nt.every((t) => qT.has(t)); });
    const profitFrame = /(dejaron|dejo|dejaste|deja)/.test(q);
    const collectFrame = /(cobre|cobraron|cobro|saque|sacaron|sacaste)/.test(q);
    if (!fullName && (profitFrame || collectFrame)) {
      let pool = soldSet;
      let scoped = false;
      // El alcance que identifica UNA venta (su comprador, o su
      // día) no define un conjunto: define esa tarjeta, y su
      // campo es de la puerta de la tarjeta. El alcance por
      // clase, fuente, canal o marca define un grupo aunque el
      // grupo quede en una sola tarjeta («las botas de la paca»
      // es la lectura del dinero de ese grupo) (cura del
      // ejército en regresión, 2026-12-05).
      let cardScoped = false;
      const catT = ["boot", "watch", "sneaker", "hat", "wallet", "cap", "belt"].find((t) => qT.has(t));
      if (catT) { pool = pool.filter((p) => tokensOf(p.category).includes(catT)); scoped = true; }
      for (const field of ["source", "channel", "clientName", "brand"]) {
        const hit = [...new Set(pieces.map((p) => p[field]).filter(Boolean))].find((v) => tokensOf(v).every((t) => qT.has(t)));
        if (hit) { pool = pool.filter((p) => p[field] === hit); scoped = true; if (field === "clientName") cardScoped = true; }
      }
      if (scoped && pool.length) {
        const MN2 = Object.keys(MONTH_WORDS).join("|");
        const dayM = q.match(new RegExp(`(?:del|de) (\\d{1,2})(?: de (${MN2}))?`)) || q.match(new RegExp(`(?:${MN2}) (\\d{1,2})`));
        if (dayM) {
          const dN = Number(dayM[1]);
          const narrowed = pool.filter((p) => p.soldOn && Number(p.soldOn.slice(8, 10)) === dN && (!dayM[2] || !MONTH_WORDS[dayM[2]] || Number(p.soldOn.slice(5, 7)) === MONTH_WORDS[dayM[2]]));
          if (narrowed.length && narrowed.length < pool.length) { pool = narrowed; cardScoped = true; }
        }
      }
      if (scoped && pool.length && !(pool.length === 1 && cardScoped)) {
        // La lectura de un conjunto nombra su conteo, como
        // todas las lecturas de conjunto de la casa.
        const header = `${pool.length} ${L("tarjetas", "cards")}, ${pool.reduce((a, p) => a + p.qty, 0)} ${L("unidades", "units")}. `;
        // Con marco de cobro («¿cuánto cobré por las botas?»,
        // la corrección de Omar), la lectura es lo cobrado,
        // tarjeta por tarjeta y su total: familia ventas.
        if (collectFrame && !profitFrame) {
          const total = pool.reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
          const lines = pool.map((p) => `${p.name}: ${L("cobró", "collected")} ${p.saleCents != null ? money(p.saleCents * p.qty) : L("sin cobro anotado", "no charge recorded")}.`);
          return { family: "ventas", text: `${header}${lines.join(" ")} ${L("Total cobrado", "Total collected")}: ${money(total)}.` };
        }
        const lines = pool.map((p) => `${p.name}: ${L("cobró", "collected")} ${p.saleCents != null ? money(p.saleCents * p.qty) : "—"}, ${L("costó", "cost")} ${money(p.costCents * p.qty)}, ${L("dejó", "left")} ${p.saleCents != null && p.costCents > 0 ? money((p.saleCents - p.costCents) * p.qty) : L("sin costo anotado", "no recorded cost")}.`);
        return { family: "ganancia", text: header + lines.join(" ") };
      }
    }
  }
  // Lo que tengo en mano, preguntado entero: unidades, costo y
  // precio pedido en una sola respuesta (ejército, clase Ñ).
  if (/(en mano|on hand)/.test(q) && /(vale|valen|worth)/.test(q) && /(costo|cost|cuesta|costó)/.test(q)) {
    const hand = pieces.filter((p) => p.status === "available");
    const units = hand.reduce((a, p) => a + p.qty, 0);
    const cost = hand.reduce((a, p) => a + p.costCents * p.qty, 0);
    const priced = hand.filter((p) => p.askCents > 0);
    const askSum = priced.reduce((a, p) => a + p.askCents * p.qty, 0);
    const unpriced = [...new Set(hand.filter((p) => !(p.askCents > 0)).map((p) => p.name))];
    return { family: "capital", text: `${L("En mano", "On hand")}: ${units} ${L("unidades", "units")}. ${L("A costo", "At cost")}: ${money(cost)}. ${L("A precio pedido", "At asking")}: ${money(askSum)}${unpriced.length ? ` (${unpriced.join(", ")} ${L("sin precio pedido", "with no asking price")})` : ""}.` };
  }
  // El inventario a precio retail: lo en mano con precio, y la
  // pieza sin precio nombrada fuera (ejército, U15).
  if (/(retail|a precio pedido|at asking)/.test(q) && /(inventario|en mano|on hand|inventory)/.test(q)) {
    const hand = pieces.filter((p) => p.status === "available");
    const priced = hand.filter((p) => p.askCents > 0);
    const sum = priced.reduce((a, p) => a + p.askCents * p.qty, 0);
    const unpriced = [...new Set(hand.filter((p) => !(p.askCents > 0)).map((p) => p.name))];
    return { family: "precios", text: `${L("A precio pedido, lo que tienes en mano vale", "At asking price, what you hold is worth")} ${money(sum)}${unpriced.length ? ` (${unpriced.join(", ")} ${L("sin precio pedido", "with no asking price")})` : ""}.` };
  }
  // El costo promedio por unidad: el costo del conjunto entre
  // sus unidades (ejército, clase M: lo robaba una regla de la
  // bandeja con un ejemplo ajeno).
  if (/(costo promedio|promedio por unidad|average cost|cost per unit|promedio de costo)/.test(q)) {
    const handScope = /(disponible|available|en mano|on hand)/.test(q);
    const set = handScope ? pieces.filter((p) => p.status === "available") : pieces;
    const units = set.reduce((a, p) => a + p.qty, 0);
    const total = set.reduce((a, p) => a + p.costCents * p.qty, 0);
    if (units) return { family: "precios", text: `${L("Costo promedio por unidad", "Average cost per unit")}${handScope ? L(" en mano", " on hand") : ""}: ${money(Math.round(total / units))} (${money(total)} ${L("entre", "over")} ${units} ${L("unidades", "units")}).` };
  }
  // Las ventas que cobraron por debajo del precio pedido, con
  // su diferencia (ejército, U5).
  if (((/(inferior|por debajo|below|menos del|less than)/.test(q) && /(precio pedido|asking)/.test(q)) || (/(que ventas|which sales|cuales|que piezas)/.test(q) && /(precio pedido|asking)/.test(q) && /(diferen|inferior|menos|rebaj|cut)/.test(q)))) {
    const cuts = soldSet.filter((p) => p.saleCents != null && p.askCents > p.saleCents);
    if (cuts.length) return { family: "precios", text: cuts.map((p) => `${p.name}: ${L("pedía", "asked")} ${money(p.askCents)}, ${L("cobró", "collected")} ${money(p.saleCents)}, ${L("diferencia", "difference")} ${money(p.askCents - p.saleCents)}${p.qty > 1 ? ` ${L("por unidad", "per unit")}` : ""}`).join("; ") + "." };
  }
  // El ticket promedio de las ventas con precio (ejército, U5).
  if (/(ticket promedio|promedio por venta|average ticket|average sale|venta promedio)/.test(q)) {
    const priced = soldSet.filter((p) => p.saleCents != null);
    const rev = priced.reduce((a, p) => a + p.saleCents * p.qty, 0);
    if (priced.length) return { family: "precios", text: `${L("Ticket promedio", "Average ticket")}: ${money(Math.round(rev / priced.length))} ${L("por tarjeta con precio", "per priced card")} (${priced.length} ${L("tarjetas", "cards")}, ${money(rev)}).` };
  }
  // ¿Me alcanza? La comparación de una cifra pedida contra la
  // base nombrada (lo ganado, lo vendido) sale de las cuentas
  // guardadas; el consejo de gasto no (ejército, U12).
  if (/(alcanza|alcanzar|me da para|puedo pagar|can i afford|afford)/.test(q)) {
    const amtM = q.match(/\$\s?(\d+(?:[.,]\d+)?)/) || q.match(/(\d+(?:[.,]\d+)?)\s*(dolares|dollars|pesos)/);
    if (amtM) {
      const amt = Math.round(parseFloat(amtM[1].replace(",", ".")) * 100);
      const profitBase = /(gane|ganancia|ganado|profit|earned|lo que gane|de lo ganado)/.test(q);
      const priced = soldSet.filter((p) => p.saleCents != null);
      const base = profitBase ? priced.reduce((a, p) => a + (p.saleCents - (p.costCents ?? 0)) * p.qty, 0) : priced.reduce((a, p) => a + p.saleCents * p.qty, 0);
      return { family: profitBase ? "ganancia" : "ventas", text: `${profitBase ? L("De lo que ganaste", "From what you earned") : L("De lo que vendiste", "From what you sold")} (${money(base)}), ${L("los", "the")} ${money(amt)} ${base >= amt ? L("sí alcanzan", "are covered") : L("no alcanzan", "are not covered")}.` };
    }
  }
  // La ganancia en ropa de resta: «¿cuánto me quedó de lo vendido
  // después de descontar lo que me costó?»
  if (/(descontar|subtract|me quedo|quedo de|was left|left from)/.test(q) && /(costo|cost|mercancia|merchandise)/.test(q) && /(vend|sold)/.test(q)) {
    const profit = soldSet.reduce((a, p) => a + (p.saleCents != null ? (p.saleCents - p.costCents) * p.qty : 0), 0);
    return { family: "ganancia", text: `${L("Ganancia", "Profit")}: ${money(profit)}.` };
  }
  // El reembolso preguntado como devolución («¿cuánto me
  // devolvieron de las botas?»): es el reembolso de compra de
  // esas tarjetas, no una fecha de devolución (cacería, C2).
  if (/(devolvieron|devolvio|me devolv|refund)/.test(q) && /(cuanto|how much)/.test(q)) {
    const qT = new Set(tokensOf(q));
    const namedSet = pieces.filter((p) => { const nt = tokensOf(p.name); return nt.length >= 1 && nt.every((t) => qT.has(t)); });
    const catSet = pieces.filter((p) => qT.has(TOKEN_CANON[fold(p.category)] ?? fold(p.category)));
    const pool = namedSet.length ? namedSet : catSet.length ? catSet : pieces;
    const total = pool.reduce((a, p) => a + (p.buyRebateCents ?? 0) * p.qty, 0);
    return { family: "precios", text: `${L("Reembolso de compra anotado", "Buy rebate recorded")}: ${money(total)}.` };
  }
  // Reembolso de compra total.
  if (/(reembolsos? de compra|buy rebates?|rebates?)/.test(q) && /(total|anotado|recorded|tengo|have|cuanto|how much|baje|lower)/.test(q)) {
    const total = pieces.reduce((a, p) => a + (p.buyRebateCents ?? 0) * p.qty, 0);
    return { family: "precios", text: `${L("Reembolso de compra anotado", "Buy rebate recorded")}: ${money(total)}.` };
  }
  // La mayor rebaja de precio en una venta.
  if (/(mayor rebaja|biggest (price )?cut|rebaja mas grande|largest cut)/.test(q)) {
    const cuts = soldSet.filter((p) => p.saleCents != null && p.askCents > 0).map((p) => ({ p, cut: p.askCents - p.saleCents })).filter((x) => x.cut > 0).sort((a, b) => b.cut - a.cut);
    if (cuts.length) { const top = cuts.filter((x) => x.cut === cuts[0].cut); return { family: "precios", text: `${top.map((x) => x.p.name).join(", ")}: ${money(cuts[0].cut)}.` }; }
  }
  // Lo cobrado en total, contando los envíos.
  if (/(contando|counting|incluyendo|including)/.test(q) && /(envio|delivery)/.test(q)) {
    const rev = soldSet.reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
    const del = soldSet.reduce((a, p) => a + (p.deliveryCents ?? 0) * p.qty, 0);
    return { family: "ventas", text: `${L("Cobrado en total", "Collected in total")}: ${money(rev + del)} (${money(rev)} ${L("de ventas", "of sales")} + ${money(del)} ${L("de envíos", "of delivery")}).` };
  }
  // El costo de lo que está en mano («¿cuánto me costó todo
  // lo que tengo en mano?»): capital en mano, no el conteo de
  // existencias (cacería, C2).
  if (/(cuanto me costo|cuanto costo|how much did .* cost)/.test(q) && /(en mano|on hand|que tengo|tengo en)/.test(q) && !/(vendid|sold)/.test(q)) {
    // Una pieza nombrada es de su tarjeta (L02), no del
    // conjunto: esta rama es solo para «todo lo que tengo».
    const qT = new Set(tokensOf(q));
    const pieceNamed = pieces.some((p) => { const nt = tokensOf(p.name); return nt.length >= 1 && nt.every((t) => qT.has(t)); });
    if (pieceNamed) return null;
    const total = pieces.filter((p) => p.status === "available").reduce((a, p) => a + p.costCents * p.qty, 0);
    return { family: "capital", text: `${L("En mano al costo", "On hand at cost")}: ${money(total)}.` };
  }
  // El costo de lo ya vendido.
  if (/(cuanto costo|how much did .* cost|costo total|total cost)/.test(q) && /(vendid|sold|ya vendi|already sold)/.test(q)) {
    const total = soldSet.reduce((a, p) => a + p.costCents * p.qty, 0);
    return { family: "ganancia", text: `${L("Costo de lo vendido", "Cost of what sold")}: ${money(total)}.` };
  }
  // Dinero por estado pasado o presente (archivadas, guardadas).
  if (/(dinero|money|cuanto dinero|how much money)/.test(q) && /(archiv|guardad|archived|kept)/.test(q)) {
    const set = /(guardad|kept)/.test(q) && !/(archiv)/.test(q) ? pieces.filter((p) => p.status === "kept") : pieces.filter((p) => p.status === "archived");
    const total = set.reduce((a, p) => a + p.costCents * p.qty, 0);
    return { family: "capital", text: `${money(total)}.` };
  }
  // Dinero por lugar (el carro, la casa): la cifra con sus
  // piezas nombradas.
  if (/(dinero|money|cuanto|how much|vale|worth|suma|add up)/.test(q) && /(en el carro|in the car|en casa|at home)/.test(q)) {
    const place = /(carro|car)/.test(q) ? "car" : "home";
    const set = pieces.filter((p) => p.place === place && (p.status === "available" || p.status === "incoming"));
    const total = set.reduce((a, p) => a + p.costCents * p.qty, 0);
    const names = [...new Set(set.map((p) => p.name))];
    return { family: "capital", text: `${names.join(", ")}: ${money(total)}.` };
  }
  // La rebaja derivada de un producto nombrado, sumada sobre
  // sus ventas («¿cuánto me rebajaron en las botas Justin?»):
  // pedido menos cobrado, tarjeta por tarjeta (cacería, C2).
  {
    const qT = new Set(tokensOf(q));
    if (/(rebajaron|rebaja|rebajas|descuento|discount|price cut)/.test(q)) {
      const namedSet = pieces.filter((p) => { const nt = tokensOf(p.name); return nt.length >= 2 && nt.every((t) => qT.has(t)); });
      const brandSet = pieces.filter((p) => p.brand && qT.has(fold(p.brand)));
      const pool = (namedSet.length ? namedSet : brandSet).filter((p) => (p.status === "sold" || p.wasSold) && p.saleCents != null && p.askCents > p.saleCents);
      if (pool.length) {
        const total = pool.reduce((a, p) => a + (p.askCents - p.saleCents) * p.qty, 0);
        return { family: "pieza", text: `${pool[0].name}: ${money(total)} ${L("de rebaja derivada (del precio pedido al cobrado)", "of derived price cut (from asking to collected)")}.` };
      }
    }
  }
  // Una tarjeta nombrada: su rebaja, o su venta sin precio.
  {
    const qT = new Set(tokensOf(q));
    let named = pieces.filter((p) => { const nt = tokensOf(p.name); return nt.length >= 2 && nt.every((t) => qT.has(t)); });
    // Un nombre con varias tarjetas y marco de venta: manda la
    // vendida («el reloj Seiko vendido», «la venta del sombrero»).
    if (named.length > 1 && /(vend|sold|sale|venta|cobr)/.test(q)) named = named.filter((p) => p.status === "sold" || p.wasSold);
    const byBrand = pieces.filter((p) => p.brand && qT.has(fold(p.brand)));
    const card = (named.length === 1 ? named[0] : null) ?? (byBrand.length === 1 ? byBrand[0] : null);
    if (card) {
      if (/(bajo|rebaja|drop|cut|descuento|discount)/.test(q) && /(precio|price)/.test(q) && card.saleCents != null && card.askCents > 0) {
        return { family: "pieza", text: `${card.name}: ${money(card.askCents - card.saleCents)}.` };
      }
      if ((card.status === "sold" || card.wasSold) && card.saleCents == null && /(cobre|cobro|cuanto .* por|collected|did i get|charge)/.test(q)) {
        return { family: "pieza", text: `${card.name}: ${L("se vendió sin cobro anotado: no hay cifra guardada", "it sold with no charge recorded: there is no saved figure")}.` };
      }
      if (/(dejo dinero|leave recorded money|dejo algo anotado|precio anotado|recorded money)/.test(q) && (card.status === "sold" || card.wasSold) && card.saleCents == null) {
        return { family: "pieza", text: `${card.name}: ${L("su venta no trae precio anotado: no dejó dinero en las lecturas", "its sale carries no recorded price: it left no money in the readings")}.` };
      }
      if (/(suma|adds|add to|aporta)/.test(q) && /(ventas|sales)/.test(q) && (card.status === "sold" || card.wasSold)) {
        return { family: "ventas", text: card.saleCents == null ? `${card.name}: ${money(0)}: ${L("su venta no trae precio anotado", "its sale carries no recorded price")}.` : `${card.name}: ${money(card.saleCents * card.qty)}.` };
      }
    }
  }
  return null;
}

// ---------- L09 · Lo que no se mueve y la rotación ----------
// El movimiento leído en días: lo que no se ha vendido (la
// lectura nosemueve), la edad de cada tarjeta en el piso, la
// venta más rápida y la más lenta, las ventas y el stock que
// cruzan un umbral de días, y lo que llegó en un mes y sigue
// aquí. Sin fecha de llegada no hay edad: se nombra el hueco.
function l09Door(pieces, q, lang, today) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const todayIso = typeof today === "string" ? today : today.toISOString().slice(0, 10);
  const onFloor = pieces.filter((p) => p.status === "available" || p.status === "incoming");
  const soldSet = pieces.filter((p) => (p.status === "sold" || p.wasSold) && p.receivedOn && p.soldOn);
  const names = (list) => [...new Set(list.map((p) => p.name))].join(", ");
  const qTokSet = new Set(tokensOf(q));
  const hasFilter = /(temu|aliexpress|fuente|source|marca|brand|canal|channel|cliente|client|talla|size)/.test(q)
    || ["boot", "watch", "sneaker", "hat", "wallet", "cap", "belt"].some((t) => qTokSet.has(t));
  // Llegaron en un mes nombrado y siguen sin venderse (va antes
  // de la lectura desnuda, que no distingue el mes).
  {
    const mm = q.match(new RegExp(`(${Object.keys(MONTH_WORDS).join("|")})`));
    if (mm && /(llegaron|arrived)/.test(q) && /(sin vender|unsold|still|siguen)/.test(q)) {
      const mn = MONTH_WORDS[mm[1]];
      const set = onFloor.filter((p) => p.receivedOn && Number(p.receivedOn.slice(5, 7)) === mn);
      return { family: "existencias", text: `${set.length} ${L("tarjetas", "cards")}: ${names(set)}.` };
    }
  }
  // Umbral de días sobre lo no vendido (paridad con L04).
  {
    const m = q.match(/(mas de|more than|over) (\d+|un|una|dos|tres|one|two|three) (dias|days|meses|months|semanas|weeks)/);
    if (m && /(sin vender|sin venderse|without selling|unsold|en el piso|on the floor)/.test(q) && !/(vendi|did i sell|sold any)/.test(q)) {
      const NUM = { un: 1, una: 1, dos: 2, tres: 3, one: 1, two: 2, three: 3 };
      const n = /^\d+$/.test(m[2]) ? Number(m[2]) : NUM[m[2]];
      const days = /mes|month/.test(m[3]) ? n * 30 : /semana|week/.test(m[3]) ? n * 7 : n;
      const cutoff = addDays(todayIso, -days);
      const set = onFloor.filter((p) => p.receivedOn && p.receivedOn <= cutoff);
      return { family: "nosemueve", text: `${set.length} ${L("tarjetas", "cards")}: ${names(set)}.` };
    }
  }
  // La pieza que más tiempo lleva (sin venderse o desde que
  // llegó): la más antigua del piso activo.
  if (/(mas tiempo|hace mas tiempo|longest|oldest)/.test(q) && /(sin vender|sin venderse|without selling|still here|sigue aqui|lleva|gone|waiting|esperando)/.test(q) && !/(cuenta|count)/.test(q)) {
    const dated = onFloor.filter((p) => p.receivedOn).sort((a, b) => (a.receivedOn < b.receivedOn ? -1 : 1));
    if (dated.length) return { family: "rotacion", text: `${dated[0].name}: ${daysBetween(dated[0].receivedOn, todayIso)} ${L("días", "days")}.` };
  }
  // La edad o la duración de una tarjeta nombrada.
  {
    const qT = new Set(tokensOf(q));
    let cands = pieces.filter((p) => new RegExp(`(^|[^a-z0-9])${fold(p.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(q));
    if (!cands.length) cands = pieces.filter((p) => { const nt = tokensOf(p.name); return nt.length >= 2 && nt.every((t) => qT.has(t)); });
    if (!cands.length) cands = pieces.filter((p) => { const nt = tokensOf(p.name); return nt.length === 1 && qT.has(nt[0]); });
    if (!cands.length) cands = pieces.filter((p) => p.brand && qT.has(fold(p.brand)) && /(tenis|reloj|sombrero|botas|cartera|gorra|cinturon|sneakers|watch|hat|boots|wallet|cap|belt)/.test(q));
    if (cands.length) {
      // Una palabra de estado manda: si al estrechar se vacía,
      // se vuelve a buscar entre todas las tarjetas con tokens
      // del nombre contenidos y ese estado (el nombre plural de
      // la tarjeta en camino no coincide con el singular dicho).
      const byStatusTokens = (st) => pieces.filter((p) => (st === "sold" ? (p.status === "sold" || p.wasSold) : p.status === st) && tokensOf(p.name).every((t) => qT.has(t)));
      // «Sin venderse» niega la venta: no estrecha hacia la
      // vendida, pregunta la edad en el piso.
      if (/(sin vender|sin venderse|without selling|not sold)/.test(q)) { /* sin estrechar */ }
      else if (/(en mano|on hand|que tengo)/.test(q)) { const n = cands.filter((p) => p.status === "available"); cands = n.length ? n : byStatusTokens("available"); }
      else if (/(en camino|incoming)/.test(q)) { const n = cands.filter((p) => p.status === "incoming"); cands = n.length ? n : byStatusTokens("incoming"); }
      else if (/(vendid|vendio|venderse|sold)/.test(q)) { const n = cands.filter((p) => p.status === "sold" || p.wasSold); cands = n.length ? n : byStatusTokens("sold"); }
      if (cands.length === 1) {
        const p = cands[0];
        const soldFrame = /(tardo en venderse|tardo|took|paso entre|passed between|time passed)/.test(q) && (p.status === "sold" || p.wasSold);
        const ageFrame = /(cuanto tiempo|cuanto lleva|cuantos dias lleva|cuantos dias llevan|how long|how many days has|how many days have)/.test(q);
        // Sin marco de tiempo no hay nada de esta puerta: la
        // ausencia de fecha solo se nombra cuando se pregunta
        // por el tiempo de la tarjeta.
        if (!soldFrame && !ageFrame) return null;
        if (!p.receivedOn) return { family: "pieza", text: `${p.name}: ${L("su tarjeta no trae fecha de llegada: no se le puede contar el tiempo en el piso", "its card carries no arrival date: its time on the floor cannot be counted")}.` };
        if (soldFrame && p.soldOn) return { family: "pieza", text: `${p.name}: ${daysBetween(p.receivedOn, p.soldOn)} ${L("días", "days")}.` };
        // Una tarjeta vendida no «lleva» días hasta hoy: su
        // tiempo en el piso terminó en su venta. Contarlo hasta
        // hoy fabricaba la fecha (cacería, clase C: la Coach,
        // 89 días contados contra los 57 de su venta).
        if (ageFrame && (p.status === "sold" || p.wasSold) && p.soldOn) return { family: "pieza", text: `${p.name}: ${daysBetween(p.receivedOn, p.soldOn)} ${L("días", "days")}.` };
        if (ageFrame) return { family: "pieza", text: `${p.name}: ${daysBetween(p.receivedOn, todayIso)} ${L("días", "days")}.` };
      }
    }
  }
  // Lo parado en voz de la calle («¿hay algo que lleve mucho
  // tiempo sin que nadie lo quiera?»): la misma lectura
  // nosemueve, ordenada por antigüedad, con la tarjeta sin
  // fecha declarada al final (ejército, U8).
  if (/(lleve mucho tiempo|mucho tiempo sin|nadie lo quiere|nadie lo ha querido|hace mucho que|long time without|no one wants|sin que nadie)/.test(q) && !hasFilter) {
    const sorted = [...onFloor].sort((a, b) => (a.receivedOn ?? "9999") < (b.receivedOn ?? "9999") ? -1 : 1);
    const onFloorUnits = onFloor.reduce((a, p) => a + p.qty, 0);
    const undated = onFloor.filter((p) => !p.receivedOn);
    return { family: "nosemueve", text: `${onFloor.length} ${L("tarjetas", "cards")}, ${onFloorUnits} ${L("unidades", "units")}: ${names(sorted)}${undated.length ? ` (${undated.map((p) => p.name).join(", ")}: ${L("sin fecha de llegada, no se le puede contar el tiempo", "no arrival date, its time cannot be counted")})` : ""}.` };
  }
  // Lo que no se ha vendido, sin filtro: la lectura nosemueve.
  if (/(no se ha vendido|no se han vendido|not sold yet|has not sold|have not sold|sin vender|unsold|no se han movido|have not moved|todavia no se vende|has not sold yet)/.test(q) && !hasFilter) {
    if (/(contando|counting|cuantas tarjetas|how many cards)/.test(q)) {
      return { family: "existencias", text: `${onFloor.length} ${L("tarjetas", "cards")}: ${names(onFloor)}.` };
    }
    if (/(en camino|incoming)/.test(q) && !/(en mano|on hand)/.test(q)) {
      const inc = pieces.filter((p) => p.status === "incoming");
      return { family: "existencias", text: `${inc.length} ${L("tarjetas", "cards")}: ${names(inc)}.` };
    }
    if (/(unidades|units)/.test(q) && /(en mano|on hand)/.test(q)) {
      const units = pieces.filter((p) => p.status === "available").reduce((a, p) => a + p.qty, 0);
      return { family: "nosemueve", text: `${units} ${L("unidades", "units")}.` };
    }
    const onFloorUnits = onFloor.reduce((a, p) => a + p.qty, 0);
    return { family: "nosemueve", text: `${onFloor.length} ${L("tarjetas", "cards")}, ${onFloorUnits} ${L("unidades", "units")}: ${names(onFloor)}.` };
  }
  // Umbral de días sobre las ventas: las que tardaron más (o
  // menos) de N días en cerrarse.
  {
    const m = q.match(/(mas de|more than|over|menos de|less than|under) (\d+) (dias|days)/);
    if (m && /(tard|took|took .* to close|cerrarse|close|llevara|haya llevado|had been|sat)/.test(q)) {
      const over = /mas|more|over/.test(m[1]);
      const set = soldSet.filter((p) => { const d = daysBetween(p.receivedOn, p.soldOn); return over ? d > Number(m[2]) : d < Number(m[2]); });
      return { family: "rotacion", text: `${set.map((p) => `${p.name} (${daysBetween(p.receivedOn, p.soldOn)} ${L("días", "days")})`).join(", ")}.` };
    }
  }
  // La venta más rápida y la más lenta.
  if (/(mas rapida|mas lenta|fastest|slowest|tardo mas|tardo menos|took the longest|took the least|longest to close|quickest|lo que mas tardo|que mas tardo|mas tardo)/.test(q) && /(venta|sale|vend|sell|close)/.test(q)) {
    const sorted = [...soldSet].sort((a, b) => daysBetween(a.receivedOn, a.soldOn) - daysBetween(b.receivedOn, b.soldOn));
    if (sorted.length) {
      const fast = /(rapida|fastest|menos|least|quickest)/.test(q) && !/(lenta|slowest|longest)/.test(q);
      const pick = fast ? sorted[0] : sorted[sorted.length - 1];
      return { family: "rotacion", text: `${pick.name}: ${daysBetween(pick.receivedOn, pick.soldOn)} ${L("días", "days")}.` };
    }
  }
  // La más nueva en mano.
  if (/(mas nueva|mas reciente|newest|most recent)/.test(q) && /(en mano|on hand|piso|floor)/.test(q) && !/(antigua|oldest|earliest|primera|first)/.test(q)) {
    const dated = pieces.filter((p) => p.status === "available" && p.receivedOn).sort((a, b) => (a.receivedOn > b.receivedOn ? -1 : 1));
    if (dated.length) return { family: "existencias", text: `${dated[0].name}: ${longDay(dated[0].receivedOn, lang)}.` };
  }
  return null;
}

// ---------- L10 · Anuncios ----------
// El registro de anuncios: producto, gasto, fecha de inicio,
// fecha de fin, y si funcionó (sí, no, o sigue corriendo). Lo
// que el registro no trae (publicación, alcance, plataforma)
// vive en la guardia, no aquí.
function l10Door(pieces, ads, q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  if (!/\b(anuncio|anuncios|ads?)\b/.test(q)) return null;
  const qT = new Set(tokensOf(q));
  const adOf = (name) => ads.find((a) => fold(a.product) === fold(name));
  const matchAd = (a) => { const nt = tokensOf(a.product); return nt.length >= 1 && nt.every((t) => qT.has(t)); };
  let named = ads.filter(matchAd);
  // El anuncio también se nombra por su palabra distintiva
  // («el anuncio de los tenis» nombra el de los Tenis Nike):
  // un token del producto que ningún otro anuncio trae
  // (cacería, clase F: sin esto caía al total de anuncios).
  if (!named.length) {
    named = ads.filter((a) => tokensOf(a.product).some((t) => qT.has(t) && ads.every((b) => b === a || !tokensOf(b.product).includes(t))));
  }
  const total = ads.reduce((a, x) => a + x.spentCents, 0);
  const fmtAd = (a) => `${a.product} (${money(a.spentCents)})`;
  // Un producto nombrado sin anuncio: la ausencia es la respuesta.
  if (!named.length && /(cuanto|how much|costo|cost|gaste|spend|spent)/.test(q)) {
    const pieceNamed = pieces.find((p) => { const nt = tokensOf(p.name); return nt.length >= 1 && nt.every((t) => qT.has(t)); });
    if (pieceNamed && !adOf(pieceNamed.name)) return { family: "anuncios", text: `${pieceNamed.name}: ${L("no tiene anuncio anotado", "has no ad recorded")}.` };
  }
  // El conteo de anuncios es censo, no gasto.
  if (/(cuantos anuncios|how many ads)/.test(q) && !/(corriendo|running)/.test(q)) return { family: "existencias", text: `${L("Anuncios", "Ads")}: ${ads.length}, ${money(total)} ${L("gastados en total", "spent in total")}.` };
  // La lista de anuncios guardados.
  if (/(que anuncios|what ads|anuncios tengo|ads do i have|anuncios hay)/.test(q) && !/(cuanto|cuantos|how much|how many|gaste|spend|spent)/.test(q)) {
    return { family: "anuncios", text: `${ads.map(fmtAd).join(", ")}.` };
  }
  const one = named.length === 1 ? named[0] : null;
  // Los dos anuncios nombrados: sus dos gastos.
  if (named.length >= 2 && /(cuanto|how much|gaste|spend|spent|suma|add up)/.test(q) && !/(empez|start|mismo dia|same day)/.test(q)) {
    const sum = named.reduce((a, x) => a + x.spentCents, 0);
    return { family: "anuncios", text: `${named.map((a) => `${a.product}: ${money(a.spentCents)}`).join(", ")}. ${L("Suma", "Total")}: ${money(sum)}.` };
  }
  if (one) {
    if (/(sigue corriendo|still running|funciono|did .* work|has .* worked|funciona)/.test(q)) return { family: "anuncios", text: one.worked === "running" ? `${one.product}: ${L("sigue corriendo", "still running")}.` : `${one.product}: ${one.worked === "yes" ? L("funcionó", "it worked") : one.worked === "no" ? L("no funcionó", "it did not work") : one.worked}.` };
    if (/(empezo|comenzo|inicio|start|began|cuando)/.test(q) && /(empezo|comenzo|start|began)/.test(q)) return { family: "anuncios", text: `${one.product}: ${one.startedOn}.` };
    if (/(termino|acabo|finalizo|ended|finish|did .* end|ha terminado|has .* ended)/.test(q)) return { family: "anuncios", text: one.endedOn ? `${one.product}: ${one.endedOn}.` : `${one.product}: ${L("no trae fecha de fin anotada: sigue corriendo", "carries no end date recorded: it is still running")}.` };
    if (/(vend|sales|sold|sell)/.test(q) && !/(gaste|gasto|spend|spent)/.test(q)) {
      const sold = pieces.filter((p) => fold(p.name) === fold(one.product) && (p.status === "sold" || p.wasSold));
      const rev = sold.reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0);
      return { family: "ventas", text: `${one.product}: ${money(rev)}.` };
    }
    if (/(cuanto|how much|gaste|gasto|spend|spent|costo|cost|suma)/.test(q)) return { family: "anuncios", text: `${one.product}: ${money(one.spentCents)}.` };
  }
  // El producto con más (o menos) gasto y sus ventas.
  if (/(mas gasto|most .* spend|most .* spent|mas caro|most expensive|mas barato|cheapest|least .* spent)/.test(q)) {
    const sorted = [...ads].sort((a, b) => b.spentCents - a.spentCents);
    const pick = /(barato|cheapest|least)/.test(q) ? sorted[sorted.length - 1] : sorted[0];
    if (pick && /(cuanto se|cuanto vend|se ha vendido|se vendio|has sold|have sold|how much .* sold)/.test(q)) {
      const sold = pieces.filter((p) => fold(p.name) === fold(pick.product) && (p.status === "sold" || p.wasSold));
      return { family: "ventas", text: `${pick.product}: ${money(sold.reduce((a, p) => a + (p.saleCents ?? 0) * p.qty, 0))}.` };
    }
    if (pick) return { family: "anuncios", text: `${pick.product}: ${money(pick.spentCents)}.` };
  }
  // Cuál empezó primero o después; si empezaron el mismo día.
  if (/(empezo primero|started first|empezo despues|started later|started after|mismo dia|same day)/.test(q)) {
    const sorted = [...ads].sort((a, b) => (a.startedOn < b.startedOn ? -1 : 1));
    if (/(mismo dia|same day)/.test(q)) return { family: "anuncios", text: `${sorted.map((a) => `${a.product}: ${a.startedOn}`).join(", ")}.` };
    const pick = /(despues|later|after)/.test(q) ? sorted[sorted.length - 1] : sorted[0];
    if (pick) return { family: "anuncios", text: `${pick.product}: ${pick.startedOn}.` };
  }
  // Los que siguen corriendo.
  if (/(siguen corriendo|sigue corriendo|still running|are running|corriendo)/.test(q)) {
    const run = ads.filter((a) => a.worked === "running" || !a.endedOn);
    if (/(cuantos|how many)/.test(q)) return { family: "anuncios", text: `${run.length}.` };
    return { family: "anuncios", text: `${run.map(fmtAd).join(", ")}.` };
  }
  // Gasto por el estado de venta del producto anunciado.
  if (/(para productos|for products)/.test(q) || /(producto que|product (i|that))/.test(q)) {
    const wantSold = /(ya se vend|already sold|que se vend)/.test(q);
    const wantUnsold = /(no se han vendido|have not sold|not sold)/.test(q);
    const wantHand = /(en mano|on hand|todavia tengo|still have)/.test(q);
    if (wantSold || wantUnsold || wantHand) {
      const sum = ads.reduce((a, ad) => {
        const ps = pieces.filter((p) => fold(p.name) === fold(ad.product));
        const hasSold = ps.some((p) => p.status === "sold" || p.wasSold);
        const hasHand = ps.some((p) => p.status === "available");
        const hit = wantSold ? hasSold : wantUnsold ? !hasSold : hasHand;
        return a + (hit ? ad.spentCents : 0);
      }, 0);
      return { family: "anuncios", text: `${money(sum)}.` };
    }
  }
  // Qué productos tienen anuncio.
  if (/(que productos|which products|productos tienen|products have)/.test(q)) {
    return { family: "anuncios", text: `${ads.map((a) => a.product).join(", ")}.` };
  }
  // Total, con ventana de mes si la pregunta la trae.
  if (/(cuanto|how much|total|suma|add up)/.test(q)) {
    const mm = q.match(new RegExp(`(${Object.keys(MONTH_WORDS).join("|")})`));
    if (mm && !named.length) {
      const mn = MONTH_WORDS[mm[1]];
      const sum = ads.filter((a) => a.startedOn && Number(a.startedOn.slice(5, 7)) === mn).reduce((a, x) => a + x.spentCents, 0);
      return { family: "anuncios", text: `${money(sum)}.` };
    }
    if (/(este mes|this month)/.test(q)) return { family: "anuncios", text: `${money(total)}.` };
    if (!named.length) {
      // La cadena pide también las piezas («¿cuánto gasté en
      // anuncios y en qué piezas?»): el total con su desglose
      // (ejército, clase Ñ).
      if (/(en que piezas|en que productos|on what|which pieces|which products|en cuales)/.test(q)) return { family: "anuncios", text: `${money(total)} ${L("en anuncios", "on ads")}: ${ads.map((a) => `${a.product} ${money(a.spentCents)}`).join(", ")}.` };
      return { family: "anuncios", text: `${money(total)}.` };
    }
  }
  return null;
}

// ---------- L11 · Fuentes, canales, clientes y lugares ------
// Las cuatro dimensiones de las tarjetas leídas como
// dimensiones: dinero y conteos por canal, por cliente, por
// fuente y por lugar, y el campo de dimensión de una tarjeta
// cuando solo una de su nombre lo trae.
function l11Door(pieces, q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  // Un conjunto definido por la NEGACIÓN de una dimensión
  // («que no sean de Temu») no es la lectura de esa dimensión:
  // lo computa el conjunto complementario de L03 (cacería, E).
  if (/(que no sea|que no sean|no sean de|no son de|that are not|that is not|not from)/.test(q)) return null;
  // La ganancia de un conjunto nombrado por su dimensión o su
  // clase («las botas de la paca cuánto me dejaron») es una
  // lectura del dinero, no de la dimensión: cede ante L08
  // (cacería del ejército, clase B).
  if (/(dejaron|dejo|dejaste|deja|ganancia|profit|neto)/.test(q) && !/(contra|versus|\bvs\b)/.test(q)) return null;
  // «En persona o por internet» compara el canal presencial
  // contra el grupo entero de canales con red: es una
  // comparación de grupos y la sirve L06, no el canal solo
  // (ejército, U6).
  if (/(internet|online|en linea)/.test(q) && /(en persona|in person)/.test(q)) return null;
  const soldSet = pieces.filter((p) => (p.status === "sold" || p.wasSold) && p.saleCents != null);
  const floorSet = pieces.filter((p) => p.status === "available" || p.status === "incoming");
  const qT = new Set(tokensOf(q));
  const CAT_TOKENS = new Set(["boot", "watch", "sneaker", "hat", "wallet", "cap", "belt"]);
  const hasCat = [...qT].some((t) => CAT_TOKENS.has(t));
  const matchVal = (v) => { if (!v) return false; const vt = tokensOf(v); return vt.length >= 1 && vt.every((t) => qT.has(t)); };
  const sumSale = (list) => list.reduce((a, p) => a + p.saleCents * p.qty, 0);
  const sumCost = (list) => list.reduce((a, p) => a + p.costCents * p.qty, 0);
  // --- Canal ---
  const channels = [...new Set(soldSet.map((p) => p.channel).filter(Boolean))];
  let channel = channels.find((c) => matchVal(c));
  if (!channel && /(en persona|in person)/.test(q)) channel = channels.find((c) => fold(c) === "in person");
  const channelsNamed = channels.filter((c) => matchVal(c) || (fold(c) === "in person" && /(en persona)/.test(q))).length;
  const monthNamed = /(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|january|february|march|april|may|june|july|august|september|october|november|december)/.test(q);
  const cmpFrame = /(contra|versus|\bvs\b|compare|compara|mas .* que|more .* than|diferencia|difference)/.test(q);
  if (channel && !monthNamed && channelsNamed <= 1 && !cmpFrame && /(cuanto|how much|vend|sales|sold|sell|anything|dejo|brought)/.test(q) && !/(pieza|piece|tarjeta|card)/.test(q)) {
    const set = soldSet.filter((p) => p.channel === channel);
    const names = [...new Set(set.map((p) => p.name))];
    return { family: "canales", text: `${channel}: ${money(sumSale(set))}${names.length && names.length <= 4 ? `. ${names.join(", ")}` : ""}.` };
  }
  if (/(que canal|which channel)/.test(q) && /(mas|most|mejor|best|dejo|brought)/.test(q)) {
    const by = channels.map((c) => [c, sumSale(soldSet.filter((p) => p.channel === c))]).sort((a, b) => b[1] - a[1]);
    if (by.length) return { family: "canales", text: `${by[0][0]}: ${money(by[0][1])}.` };
  }
  // --- Cliente ---
  const clients = [...new Set(soldSet.map((p) => p.clientName).filter(Boolean))];
  const client = clients.find((c) => matchVal(c));
  if (client && !cmpFrame) {
    const mine = soldSet.filter((p) => p.clientName === client);
    if (/(canales|channels)/.test(q)) return { family: "clientes", text: `${client}: ${[...new Set(mine.map((p) => p.channel).filter(Boolean))].join(", ")}.` };
    if (/(cuantas veces|how many times|cuantas compras|how many purchases)/.test(q)) return { family: "clientes", text: `${client}: ${mine.length}.` };
    if (!/(tarjeta|card)/.test(q) && !pieces.some((p) => { const nt = tokensOf(p.name); return nt.length >= 2 && nt.every((t) => qT.has(t)); }) && /(que.*compro|what did.*buy|que me compro)/.test(q)) return { family: "clientes", text: `${client}: ${mine.length} ${L("tarjetas", "cards")}: ${[...new Set(mine.map((p) => p.name))].join(", ")}. ${money(sumSale(mine))}.` };
    // El total del cliente solo cuando la pregunta no nombra
    // una pieza ni pide un campo de su tarjeta: eso es la
    // tarjeta, no el cliente.
    const pieceNamed = pieces.some((p) => { const nt = tokensOf(p.name); return nt.length >= 2 && nt.every((t) => qT.has(t)); }) || hasCat;
    if (!pieceNamed && !/(envio|delivery|tarjeta|card|cuando|when|fecha|date)/.test(q) && /(cuanto.*compro|cuanto.*ha comprado|how much.*bought|how much.*buy|compro|bought|ha comprado|has bought)/.test(q)) return { family: "clientes", text: `${client}: ${money(sumSale(mine))}.` };
  }
  // La compra repetida de una persona (cacería del ejército,
  // clase K): la persona se resuelve por su nombre o por la
  // pieza que compró («la señora de la cartera»), y se listan
  // todas sus compras.
  if (/(ha vuelto|volvio|vuelto|otra vez|algo mas|de nuevo|bought again|comprado .* mas)/.test(q) && /(compr|bought|buy)/.test(q)) {
    let who = client;
    if (!who) {
      const catSold = soldSet.filter((p) => tokensOf(p.category || "").some((t) => qT.has(t)));
      const cs = [...new Set(catSold.map((p) => p.clientName).filter(Boolean))];
      if (cs.length === 1) who = cs[0];
    }
    if (who) {
      const mine = soldSet.filter((p) => p.clientName === who).sort((a, b) => (a.soldOn || "").localeCompare(b.soldOn || ""));
      const parts = mine.map((p) => `${p.name} (${money(p.saleCents * p.qty)})`);
      return { family: "clientes", text: `${who} ${L("compró", "bought")} ${mine.length} ${L("veces", "times")}: ${parts.join(", ")}.` };
    }
  }
  if (/(mejor cliente|best client|best customer|mas me ha comprado|bought the most)/.test(q)) {
    const by = clients.map((c) => [c, sumSale(soldSet.filter((p) => p.clientName === c))]).sort((a, b) => b[1] - a[1]);
    if (by.length) return { family: "clientes", text: `${by[0][0]}: ${money(by[0][1])}.` };
  }
  if (/(cuantas personas|cuanta gente|how many people)/.test(q) && /(compr|bought|buy)/.test(q)) return { family: "clientes", text: `${clients.length} ${L("personas", "people")}: ${clients.join(", ")}.` };
  if (/(cuantos clientes|how many clients|how many customers)/.test(q)) return { family: "clientes", text: `${clients.length}.` };
  if (/(que clientes|which clients|clientes me han comprado|clients have bought)/.test(q) && !/(escritos|written|aparecen|appear)/.test(q)) return { family: "clientes", text: `${clients.join(", ")}.` };
  // --- Fuente ---
  const sources = [...new Set(pieces.map((p) => p.source).filter(Boolean))];
  const source = sources.find((s) => matchVal(s));
  if (source && !cmpFrame && !/(vend|sell|sold|cobr|cuantas|how many)/.test(q) && !hasCat && /(invertido|invested|capital|cuanto.*tengo|how much do i have|tengo.*de|dinero.*de|money.*from)/.test(q)) {
    const sum = money(sumCost(floorSet.filter((p) => p.source === source)));
    // El dinero nombrado por su origen («mercancía que vino
    // de Temu») es la lectura de la fuente; el marco de
    // inversión («invertido en Temu») es capital.
    if (/(vino de|came from|que vino|that came)/.test(q)) return { family: "fuentes", text: `${source}: ${sum}.` };
    return { family: "capital", text: `${source}: ${sum}.` };
  }
  if (source && !hasCat && !/(aparece|appear|tienen .* como|have .* as (their|the))/.test(q) && /(cuantas.*piezas|how many.*pieces|cuantas.*tarjetas|how many.*cards)/.test(q)) {
    const set = floorSet.filter((p) => p.source === source);
    return { family: "fuentes", text: `${set.length} ${L("tarjetas", "cards")}: ${[...new Set(set.map((p) => p.name))].join(", ")}.` };
  }
  if (/(de que fuente|which source|from which source)/.test(q) && /(capital|invertido|invested|en el piso|on the floor|tengo|held|hold)/.test(q)) {
    const by = sources.map((s) => [s, sumCost(floorSet.filter((p) => p.source === s))]).sort((a, b) => b[1] - a[1]);
    if (by.length) return { family: "fuentes", text: `${by[0][0]}: ${money(by[0][1])}.` };
  }
  // --- El censo de lugar sobre el piso activo ---
  if (/(del piso|on the floor|en el piso)/.test(q) && /(lugar|place)/.test(q) && /(no tienen|no trae|have no|no place|without)/.test(q)) {
    const set = floorSet.filter((p) => !p.place);
    return { family: "existencias", text: `${set.length} ${L("tarjetas", "cards")}: ${[...new Set(set.map((p) => p.name))].join(", ")}.` };
  }
  // --- Qué hay en un lugar («¿eso que tengo guardado en el
  // carro qué es?»): la lista de ese lugar (ejército, U4) ---
  if (/(que es|que hay|que tengo|what is|what do i have)/.test(q) && !/(cuanto|cuantas|cuantos|how much|how many)/.test(q)) {
    const place = /(carro|\bcar\b)/.test(q) ? "car" : /(en casa|at home|\bcasa\b|\bhome\b)/.test(q) ? "home" : null;
    if (place) {
      const set = pieces.filter((p) => p.place === place && (p.status === "available" || p.status === "incoming"));
      if (set.length) return { family: "existencias", text: `${L(place === "car" ? "En el carro" : "En casa", place === "car" ? "In the car" : "At home")}: ${set.map((p) => `${p.name} (${p.qty} ${L("unidades", "units")})`).join(", ")}.` };
    }
  }
  // --- La procedencia que ninguna tarjeta trae («aquello que
  // me trajo mi hijo»): la ausencia se declara, no se asigna
  // (cacería del ejército, clase K) ---
  {
    const kin = q.match(/\b(hijo|hija|hermano|hermana|esposo|esposa|sobrino|sobrina|primo|prima|tio|tia|mama|papa|son|daughter|brother|sister|husband|wife|nephew|niece|cousin|uncle|aunt)\b/);
    if (kin && /(trajo|trajeron|regalo|regalaron|brought|gave me|gift from)/.test(q)) {
      const mentioned = pieces.some((p) => [p.source, p.clientName, p.notes, p.name].some((v) => v && fold(v).includes(kin[1])));
      if (!mentioned) return { family: "fuentes", text: L(`Ninguna tarjeta dice que te la trajo tu ${kin[1]}: esa procedencia no está en el piso.`, `No card says your ${kin[1]} brought it: that origin is not on the floor.`) };
    }
  }
  // --- El campo de dimensión de una tarjeta nombrada ---
  {
    const field = /(quien.*compro|who bought)/.test(q) ? ["clientName", "client"] : /(que canal|por que canal|which channel|what channel)/.test(q) ? ["channel", "channel"] : /(de donde|de que fuente|where did .* come from|what source|de dónde)/.test(q) ? ["source", "source"] : null;
    // Si la pregunta pide además el precio o la fecha, es una
    // lectura de varios campos: la tarjeta manda, no esta
    // puerta.
    if (field && !/(cuanto|a cuanto|how much|precio|price|cuando|when|fecha|date|sold for|se vendio|se vendieron)/.test(q) && !(/(quien.*compro|who bought)/.test(q) && /(canal|channel)/.test(q))) {
      const cands = pieces.filter((p) => { const nt = tokensOf(p.name); return nt.length >= 2 && nt.every((t) => qT.has(t)); });
      const withField = cands.filter((p) => p[field[0]]);
      const values = [...new Set(withField.map((p) => p[field[0]]))];
      if (cands.length && values.length === 1) return { family: "pieza", text: `${withField[0].name}: ${values[0]}.` };
    }
  }
  return null;
}

// ---------- L12 · Tallas y categorías -----------------------
// La talla vive por tarjeta en dos llaves: la etiqueta
// (sizeLabel) y la talla US (usSize). No hay tabla de
// conversión: se lee lo que las tarjetas traen.
function l12Door(pieces, q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const qT = new Set(tokensOf(q));
  // Un rango de días nombrado («del 10 al 15») no es una
  // talla: la ventana es de L04 y esta puerta cede (cacería,
  // clase A: el «10» del rango se leía como talla).
  if (/(del|de|from) \d{1,2} (al|a|to|through|-) \d{1,2}/.test(q)) return null;
  // Censo de talla ausente: como censo del piso, es
  // existencias (la misma doctrina del censo de lugar).
  if (/(no tienen talla|sin talla|no size recorded|have no size|sin una talla)/.test(q)) {
    const set = pieces.filter((p) => !p.sizeLabel && !p.usSize);
    return { family: "existencias", text: `${L("Sin talla", "No size")}: ${[...new Set(set.map((p) => p.name))].join(", ")}. ${set.length} ${L("tarjetas", "cards")}.` };
  }
  // Conteo de unidades de una pieza nombrada por estado.
  if (/(cuantas|cuantos|how many)/.test(q) && /(en mano|on hand|en camino|incoming|tengo|do i have)/.test(q)) {
    const st = /(en camino|incoming)/.test(q) ? "incoming" : "available";
    const named = pieces.filter((p) => { const nt = tokensOf(p.name); return nt.length === 1 ? qT.has(nt[0]) : nt.every((t) => qT.has(t)); });
    const names = [...new Set(named.map((p) => p.name))];
    if (names.length === 1) {
      const set = named.filter((p) => p.status === st);
      return { family: "existencias", text: `${names[0]}: ${set.reduce((a, p) => a + p.qty, 0)} ${L("unidades", "units")}.` };
    }
  }
  const usM = q.match(/us\s?(?:size\s?|talla\s?)?(\d+(?:\.\d+)?)/);
  const labelVals = [...new Set(pieces.map((p) => p.sizeLabel).filter(Boolean))];
  const bareM = !usM ? labelVals.find((v) => new RegExp(`\\b${v.replace(".", "\\.")}\\b`).test(q)) : null;
  // Una talla US también se nombra desnuda («las del 9.5»):
  // si el número suelto es una talla US guardada y no una
  // etiqueta, el conjunto es el de esa talla US.
  const usVals = [...new Set(pieces.map((p) => p.usSize).filter(Boolean))];
  const bareUs = !usM && !bareM ? usVals.find((v) => new RegExp(`\\b${v.replace(".", "\\.")}\\b`).test(q)) : null;
  const byUs = usM ? pieces.filter((p) => p.usSize === usM[1]) : bareUs ? pieces.filter((p) => p.usSize === bareUs) : null;
  const byLabel = bareM ? pieces.filter((p) => p.sizeLabel === bareM) : null;
  const sizeSet = byUs || byLabel;
  const sizeName = usM ? `US ${usM[1]}` : bareUs ? `US ${bareUs}` : bareM;
  if (sizeSet) {
    const units = (list) => list.reduce((a, p) => a + p.qty, 0);
    // La equivalencia que las tarjetas SÍ traen: la etiqueta
    // con su talla US, leída de las tarjetas mismas («¿qué
    // talla es la 44 en americano?»). La conversión entre
    // sistemas que las tarjetas no traen sigue en la guardia.
    if (byLabel && /(en americano|en us|in american|in us|que talla es|what size is|equivale|correspond)/.test(q)) {
      const uss = [...new Set(byLabel.map((p) => p.usSize).filter(Boolean))];
      if (uss.length === 1) return { family: "tallas", text: `${L("La etiqueta", "Label")} ${bareM} ${L("va con", "pairs with")} US ${uss[0]} ${L("en tus tarjetas", "on your cards")}.` };
    }
    if (byUs && /(en la etiqueta|en etiqueta|in the label|que etiqueta|what label|en cn|in cn)/.test(q)) {
      const labs = [...new Set(byUs.map((p) => p.sizeLabel).filter(Boolean))];
      if (labs.length === 1) return { family: "tallas", text: `${sizeName} ${L("va con la etiqueta", "pairs with label")} ${labs[0]} ${L("en tus tarjetas", "on your cards")}.` };
    }
    // «Tengo» acota a lo en mano: la talla contada con el
    // verbo de tenencia no suma lo vendido (cacería, C8).
    if (/(tengo|i have)/.test(q) && /(cuantas|cuantos|how many|unidades|units)/.test(q)) {
      const hand = sizeSet.filter((p) => p.status === "available");
      return { family: "tallas", text: `${sizeName}: ${units(hand)} ${L("unidades", "units")} ${L("en mano", "on hand")}: ${[...new Set(hand.map((p) => p.name))].join(", ")}.` };
    }
    const pieceNamedFull = pieces.some((p) => { const nt = tokensOf(p.name); return nt.length >= 2 && nt.every((t) => qT.has(t)); });
    if (!pieceNamedFull && /(vend|sell|sold)/.test(q) && /(cuanto|how much)/.test(q)) {
      const sold = sizeSet.filter((p) => (p.status === "sold" || p.wasSold) && p.saleCents != null);
      return { family: "ventas", text: `${sizeName}: ${money(sold.reduce((a, p) => a + p.saleCents * p.qty, 0))}.` };
    }
    if (/(que piezas|which pieces|que tarjetas|which cards)/.test(q) && !/(cuantas|how many)/.test(q)) {
      return { family: "tallas", text: `${sizeName}: ${sizeSet.length} ${L("tarjetas", "cards")}: ${[...new Set(sizeSet.map((p) => p.name))].join(", ")}.` };
    }
    if (/(cuantas tarjetas|how many cards)/.test(q)) return { family: "tallas", text: `${sizeName}: ${sizeSet.length} ${L("tarjetas", "cards")}.` };
    if (/(en mano|on hand)/.test(q)) return { family: "tallas", text: `${sizeName}: ${units(sizeSet.filter((p) => p.status === "available"))} ${L("unidades", "units")}.` };
    if (/(unidades|units|hay|are there)/.test(q)) return { family: "tallas", text: `${sizeName}: ${units(sizeSet)} ${L("unidades", "units")}.` };
  }
  if (/(se repite|repeat|mas comun|most common)/.test(q) && /(talla|size)/.test(q)) {
    const by = new Map();
    for (const p of pieces) if (p.usSize) by.set(`US ${p.usSize}`, (by.get(`US ${p.usSize}`) || 0) + p.qty);
    const top = [...by.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top) return { family: "tallas", text: `${top[0]}: ${top[1]} ${L("unidades", "units")}.` };
  }
  // Categorías: conteo de tarjetas, lista y unidades por estado.
  const CATQ = [["boot", /(bota|boot)/], ["watch", /(reloj|watch)/], ["hat", /(sombrero|hat)/], ["wallet", /(cartera|wallet)/], ["sneaker", /(tenis|sneaker)/], ["belt", /(cinturon|belt)/]];
  const catHit = CATQ.find(([, re]) => re.test(q));
  if (/(que categorias|what categories)/.test(q)) {
    return { family: "existencias", text: `${[...new Set(pieces.map((p) => p.category))].join(", ")}.` };
  }
  if (catHit && !/(no sea|not a|que no|sin ser|parte|part|porcent|percent)/.test(q)) {
    const cat = pieces.filter((p) => fold(p.category) === catHit[0]);
    if (/(cuantas tarjetas|how many cards)/.test(q)) return { family: "existencias", text: `${cat.length} ${L("tarjetas", "cards")}.` };
    if (/(unidades|units)/.test(q) && /(en camino|incoming)/.test(q)) return { family: "existencias", text: `${cat.filter((p) => p.status === "incoming").reduce((a, p) => a + p.qty, 0)} ${L("unidades", "units")}.` };
    if (/(unidades|units)/.test(q) && /(en mano|on hand)/.test(q)) return { family: "existencias", text: `${cat.filter((p) => p.status === "available").reduce((a, p) => a + p.qty, 0)} ${L("unidades", "units")}.` };
  }
  return null;
}

// ---------- L13 · Texto guardado y búsqueda -----------------
// El texto guardado se localiza, se cuenta, se lista y se
// cita; nunca se interpreta.
function l13Door(pieces, q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const qT = new Set(tokensOf(q));
  const TEXT_OF = (p) => [p.name, p.brand, p.source, p.channel, p.clientName, p.notes, p.category].filter(Boolean).join(" ");
  // Lista de todas las notas, tal cual.
  if (/(enumera|lista|list|todas las notas|every saved note|all .* notes|notas guardadas en el piso|notes .* on the floor)/.test(q) && /(nota|note)/.test(q)) {
    const withN = pieces.filter((p) => p.notes);
    if (withN.length === 0) return { family: "existencias", text: L("Ninguna tarjeta trae nota.", "No card carries a note.") };
    return { family: "existencias", text: `${withN.map((p) => `${p.name}: «${p.notes}»`).join(", ")}.` };
  }
  // La nota de una tarjeta nombrada: cita o ausencia. Si la
  // pregunta presupone una nota guardada («la nota que
  // guardé») y la tarjeta no trae ninguna, es frontera: el
  // texto presupuesto no existe.
  if (/(que dice la nota|what does .* note say|nota de|nota del|note of|note does|que guarde|i saved|que escribi|i wrote)/.test(q)) {
    const named = pieces.filter((p) => { const nt = tokensOf(p.name); return nt.length >= 2 ? nt.every((t) => qT.has(t)) : (nt.length === 1 && qT.has(nt[0])); });
    const names = [...new Set(named.map((p) => p.name))];
    if (names.length === 1) {
      const p = named[0];
      if (p.notes) return { family: "pieza", text: `${p.name}: «${p.notes}».` };
      if (/(que guarde|i saved|que escribi|i wrote)/.test(q)) return { family: "frontera", text: `${p.name}: ${L("no hay ninguna nota guardada en esa tarjeta", "there is no saved note on that card")}.` };
      return { family: "pieza", text: `${p.name}: ${L("su tarjeta no trae nota", "its card carries no note")}.` };
    }
  }
  // Censo de notas. El censo de un campo que FALTA es de
  // L01: esta puerta cede cuando la pregunta dice falta o
  // missing.
  if (!/(falta|faltan|missing)/.test(q) && /(que tarjetas tienen.*nota|which cards .* note|cuantas tarjetas tienen.*nota|how many cards .* note|que notas tengo|what notes do i have|notas .* escritas|notas tengo|cuantas tarjetas traen|tarjetas traen nota|which pieces have notes|pieces have notes|have notes)/.test(q)) {
    const withN = pieces.filter((p) => p.notes);
    if (/(ninguna nota|no note at all|sin nota|no tienen nota)/.test(q) && !/(falta|faltan|missing)/.test(q)) return { family: "existencias", text: `${pieces.length - withN.length} ${L("tarjetas", "cards")}.` };
    if (withN.length === 0) return { family: "existencias", text: L("Ninguna tarjeta trae nota.", "No card carries a note.") };
    return { family: "existencias", text: `${withN.length} ${L("tarjetas", "cards")}: ${withN.map((p) => `${p.name}: «${p.notes}»`).join(", ")}.` };
  }
  if (/(cuantas tarjetas no tienen nota|no tienen ninguna nota|how many cards .* no note|carry no note|sin nota)/.test(q) && !/(falta|faltan|missing)/.test(q)) {
    return { family: "existencias", text: `${pieces.filter((p) => !p.notes).length} ${L("tarjetas", "cards")}.` };
  }
  // Lista de clientes como texto escrito.
  if (/(clientes aparecen|clients are written|clientes .* escritos|que clientes aparecen)/.test(q)) {
    return { family: "existencias", text: `${[...new Set(pieces.map((p) => p.clientName).filter(Boolean))].join(", ")}.` };
  }
  // Lista de fuentes como texto escrito.
  if (/(fuentes aparecen|sources are written|fuentes .* escritas|que fuentes aparecen|which sources appear)/.test(q)) {
    return { family: "existencias", text: `${[...new Set(pieces.map((p) => p.source).filter(Boolean))].join(", ")}.` };
  }
  // Búsqueda de una palabra o un nombre en el texto guardado.
  // Solo con marco de búsqueda: sin él, esta puerta no toca
  // la pregunta.
  if (!/(aparece|appear|menciona|mention|busca|search|palabra|word|nombran|nombre|name|escritas|written|dice|say|says)/.test(q)) return null;
  let term = null;
  const dm = q.match(/(?:donde dice|where does it say|donde aparece) ([a-z0-9]+)/);
  if (dm) term = dm[1];
  const quoted = q.match(/[«"']([a-z0-9 ]+)[»"']/);
  if (quoted) term = quoted[1].trim();
  if (!term) { const m = q.match(/(?:palabra|word) ([a-z0-9]+)/); if (m) term = m[1]; }
  if (!term) { const m = q.match(/(?:busca|search)(?: my cards)?(?: for)?(?: la palabra| the word)? ([a-z0-9]+)/); if (m) term = m[1]; }
  if (!term) { const m = q.match(/(?:mencionan a|mention) ([a-z ]+?)(?: en el nombre| in the name|$)/); if (m) term = m[1].trim(); }
  if (!term) { const m = q.match(/(?:nombran a|name) ([a-z ]+?)[?.]?$/); if (m) term = m[1].trim(); }
  if (!term) { const m = q.match(/(?:does|do) ([a-z ]+?) (?:appear|appears)/); if (m) term = m[1].trim(); }
  if (!term) { const m = q.match(/(?:aparece|appear) ([a-z ]+?)(?: como| as the| en| on)/); if (m) term = m[1].trim(); }
  if (!term) { const m = q.match(/(?:aparece|appear|does) ([a-z ]+?)[?.]?$/); if (m) term = m[1].trim(); }
  if (term) term = term.replace(/\s+(appear|appears|aparece)$/, "").trim();
  if (term && /^(como|as|en|on|the|que|vendido|sold)\b/.test(term)) term = null;
  if (term && term.length >= 3 && !/(nota|note|tarjetas|cards|nombre|name|veces|times)$/.test(term)) {
    const scope = /(en el nombre|in the name|in their name|in any card's name|en su nombre)/.test(q) ? ["name", "brand"]
      : /(en alguna nota|in any note|en las notas|in the notes)/.test(q) ? ["notes"]
      : /(como cliente|as the client|as client)/.test(q) ? ["clientName"]
      : /(como fuente|as the source|as source)/.test(q) ? ["source"]
      : null;
    const hit = (p) => {
      const fields = scope ? scope.map((k) => p[k] || "") : [TEXT_OF(p)];
      return fields.some((f) => fold(f).includes(term));
    };
    const set = pieces.filter(hit);
    if (set.length === 0) return { family: "existencias", text: `«${term}»: ${L("no aparece en ninguna tarjeta", "appears on no card")}.` };
    return { family: "existencias", text: `«${term}»: ${set.length} ${L("tarjetas", "cards")}: ${[...new Set(set.map((p) => p.name))].join(", ")}.` };
  }
  return null;
}

// ---------- L14 · Los lectores de texto ---------------------
// Los lectores proponen filas para la bandeja; no guardan
// nada por sí mismos. La pregunta lee la propuesta: cuántas
// filas, con qué campos, y qué queda suelto.
function l14Door(texts, parseLooseText, q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const r1 = parseLooseText(texts.supplierEs, texts.today, {});
  const r2 = parseLooseText(texts.saleEn, texts.today, {});
  const sup = { rows: r1.rows.map((r) => r.input), loose: r1.loose };
  const sale = { rows: r2.rows.map((r) => r.input), loose: r2.loose };
  const which = /(proveedor|supplier)/.test(q) ? sup : /(venta|sale|vendid|vendio|sold)/.test(q) ? sale : null;
  // El lector lee texto pegado, no imágenes.
  if (/(foto|photo|imagen|image)/.test(q) && /(lector|reader|lee|read|texto|text|fila|row|propone|propose)/.test(q)) {
    return { family: "frontera", text: L("el lector lee texto pegado, no fotos", "the reader reads pasted text, not photos") + "." };
  }
  // La propuesta no es un guardado: preguntar si ya quedó en
  // el piso es frontera nombrada.
  if (/(ya quedo|ya esta en el piso|ya se guardo|asentad|already (filed|saved)|is it filed|is it saved|estan guardadas|are they saved|filed on the floor)/.test(q)) {
    return { family: "frontera", text: L("las filas son propuestas de la bandeja: no están guardadas en el piso", "the rows are tray proposals: they are not saved on the floor") + "." };
  }
  // Lo que queda suelto (cede ante un conteo de filas).
  if (/(suelto|suelta|loose)/.test(q) && !/(cuantas filas|how many rows|cuenta|count)/.test(q)) {
    const src = which ?? sup;
    const other = which === sale ? sale : sup;
    const list = (s) => s.loose.map((x) => x.text).filter(Boolean);
    if (which === sale) return { family: "existencias", text: list(sale).length ? list(sale).join(" ") : L("Sin texto suelto.", "No loose text.") };
    if (which === sup) return { family: "existencias", text: list(sup).length ? list(sup).join(" ") : L("Sin texto suelto.", "No loose text.") };
    const all = [...list(sup), ...list(other)];
    return { family: "existencias", text: all.length ? all.join(" ") : L("Sin texto suelto.", "No loose text.") };
  }
  // Conteo de filas.
  if (/(cuantas filas|how many rows|cuantas propuestas|how many proposals)/.test(q) || (/(cuenta|count)/.test(q) && /(filas|rows)/.test(q))) {
    if (which) return { family: "existencias", text: `${which.rows.length} ${L("filas", "rows")}.` };
    return { family: "existencias", text: `${sup.rows.length + sale.rows.length} ${L("filas", "rows")}.` };
  }
  const row = which ? which.rows[0] : null;
  if (row) {
    const statusWord = row.status === "sold" ? L("vendida", "sold") : L("disponible", "available");
    // Todos los campos que la pregunta nombra, en una sola
    // respuesta (la doctrina de la tarjeta de L02).
    const parts = [];
    if (/(cantidad|cuantos pares|how many pairs|qty|quantity)/.test(q)) parts.push(`${row.qty}`);
    if (/(en total|in total|total)/.test(q) && /(costo|cost)/.test(q) && row.costCents) parts.push(money(row.costCents * row.qty));
    else if (/(costo|cost|cuanto costo|cuanto sale|cuanto cuesta|how much is|cada uno|cada par|each|per unit|por unidad)/.test(q) && row.costCents) parts.push(`${money(row.costCents)} ${L("cada uno", "each")}`);
    if (/(talla|size)/.test(q) && row.sizeLabel) parts.push(`${L("talla", "size")} ${row.sizeLabel} ${row.sizeSystem}`);
    if (/(llegada|llego|arrival|arrive|received|recib)/.test(q) && row.receivedOn) parts.push(row.receivedOn);
    if (/(estado|status)/.test(q)) parts.push(statusWord);
    if (/(cobro|collect|precio de venta|sale price|sold for|cuanto se vendio|how much .* sold|cuanto cobra|how much is collected)/.test(q) && row.saleCents != null) parts.push(money(row.saleCents));
    if (/(cliente|client)/.test(q) && row.clientName) parts.push(row.clientName);
    if (/(canal|channel)/.test(q) && row.channel) parts.push(row.channel);
    if (/(fecha de venta|sold on|cuando se vendio|when .* sold|sale date|en que fecha|on what date)/.test(q) && row.soldOn) parts.push(row.soldOn);
    if (/(categoria|category)/.test(q)) parts.push(row.category);
    if (/(marca|brand)/.test(q) && row.brand) parts.push(row.brand);
    if (parts.length) return { family: "pieza", text: `${row.name}: ${parts.join(", ")}.` };
    if (/(nombre|name)/.test(q) && /(trae|bring|lleva|fila|row)/.test(q)) return { family: "pieza", text: `${row.name}.` };
    if (/(compra o una venta|purchase or a sale|es una compra|is it a purchase)/.test(q)) return { family: "pieza", text: `${row.name}: ${row.status === "sold" ? L("es una venta", "it is a sale") : L("es una llegada: queda como disponible", "it is an arrival: it lands as available")}.` };
    if (/(que (me )?propone|what does .* propose|que (me )?lee|what does .* read)/.test(q)) {
      const moneyPart = row.saleCents != null ? money(row.saleCents) : row.costCents ? money(row.costCents) : "";
      const who = row.clientName ? `, ${row.clientName}` : "";
      return { family: "pieza", text: `${row.name}: ${statusWord}, ${row.qty}, ${moneyPart}${who}.` };
    }
  }
  return null;
}

// ---------- L15 · Importación y bandeja ----------------------
// La bandeja lee una lista pegada y la deja en revisión: no
// guarda nada hasta que el usuario confirma. Las preguntas
// leen la revisión de las tres listas guardadas (conteos y
// totales medidos) y las reglas asentadas de la bandeja.
function l15Door(docs, q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  // Un promedio sobre el piso (costo promedio por unidad) es una
  // lectura del dinero, no una regla de la bandeja: cede ante L08
  // (cacería del ejército, clase M).
  if (/(promedio|average)/.test(q) && /(costo|precio|unidad|unit|cost|price)/.test(q)) return null;
  // «¿Tengo algo repetido?» pregunta por las tarjetas del piso, no
  // por los duplicados dentro de una lista: cede ante el censo
  // (cacería del ejército, clase M).
  if (/(duplicad|repetid|duplicate|repeated)/.test(q) && /(tengo|en el piso|en mi piso|mis tarjetas|my cards)/.test(q) && !/(lista|list|bandeja|tray|linea|line|pegad|past)/.test(q)) return null;
  // --- Las reglas de la bandeja, asentadas ---
  if (/(- sold|sold sin fecha|template|plantilla)/.test(q) && /(venta|sale|es|is|cuenta|count|clase|kind|entra|land)/.test(q)) {
    return { family: "pieza", text: L("Un «- Sold» sin fecha es texto de plantilla, no es una venta: la fila entra como existencia (stock).", "A bare '- Sold' with no date is template text, not a sale: the row lands as stock.") };
  }
  if (/(que prueba|what proves|como sabe|how does .* know|cuando .* es venta|when .* a sale)/.test(q)) {
    return { family: "pieza", text: L("Lo prueba una fecha de venta en la línea, o la respuesta «ya vendido» para todo el lote.", "The sold date on the line proves it, or the 'already sold' answer for the whole batch.") };
  }
  if (/(linea|line|bandeja|tray|pego|paste)/.test(q) && /(ya existe en el piso|ya .* en el piso|already.*on the floor|gemela|twin|ya tengo esa|already have that|ya tienen tarjeta|already have a card)/.test(q)) {
    return { family: "pieza", text: L("Si la pieza ya está en el piso, la línea completa su registro en vez de duplicarla.", "If the piece is already on the floor, the line completes its record instead of duplicating it.") };
  }
  if (/(duplicad|duplicate|dos veces|twice|repetid|misma .* en dos|same .* on two|en dos lineas|on two lines)/.test(q)) {
    const scenario = /(misma|same)/.test(q) && /\b(dos|two)\b/.test(q);
    return { family: scenario ? "existencias" : "pieza", text: L("Los duplicados dentro de una misma lista entran como piezas separadas: 2 piezas.", "Duplicates inside one list land as separate pieces: 2 pieces.") };
  }
  if ((/(foto|photo)/.test(q) || /(nota de voz|voice note|audio)/.test(q)) && /(bandeja|tray|import|lee|read)/.test(q)) {
    return { family: "frontera", text: L("la bandeja lee texto pegado, no fotos ni audio", "the tray reads pasted text, not photos or audio") + "." };
  }
  if (/(guarda algo|guarda sola|sin que .* confirm|files anything|by itself|sin mi palabra|without .* confirm)/.test(q)) {
    return { family: "pieza", text: L("La bandeja no guarda nada por sí misma: todo queda en revisión hasta que confirmas.", "The tray files nothing by itself: everything stays in review until you confirm.") };
  }
  if (/(capitulos|chapters|partes de la revision|parts of the review|secciones|sections)/.test(q) && /(bandeja|tray|revision|review)/.test(q)) {
    return { family: "existencias", text: L("La revisión trae cuatro capítulos: el conteo, las reglas del lote, lo que necesita tu palabra y cada línea.", "The review has four chapters: the count, the batch rules, what needs your word, and every line.") };
  }
  if (/(marcada con problema|marca de problema|flagged|con problema|marked .* problem|problema en una fila|problem mark)/.test(q)) {
    return { family: "pieza", text: L("Una fila marcada trae un dato dudoso: queda en el capítulo que necesita tu palabra antes de guardarse.", "A flagged row carries a doubtful datum: it sits in the chapter that needs your word before filing.") };
  }
  if (/(lector|reader)/.test(q) && /(lista|list|suelto|loose|bandeja|tray|interruptor|switch|elige|choose)/.test(q)) {
    return { family: "pieza", text: L("La bandeja detecta si el texto es una lista detallada o prosa suelta, y el interruptor visible permite cambiar de lector; al cambiar, vuelve a leer lo pegado.", "The tray detects whether the text is a detailed list or loose prose, and the visible switch lets you change reader; flipping it re-reads the paste.") };
  }
  if (/(promesa de pago|payment promise|promet)/.test(q) && /(fecha|date)/.test(q)) {
    return { family: "pieza", text: L("Una fecha dentro de una promesa de pago no se guarda como fecha de venta.", "A date inside a payment promise is not filed as a sale date.") };
  }
  if (/(por unidad|per unit|multiplica|multiply)/.test(q) || (/(3|tres)/.test(q) && /(38)/.test(q) && /(suma|total|add)/.test(q))) {
    return { family: "ventas", text: L("Los totales de la bandeja multiplican el dinero por unidad por la cantidad: 3 × $38.00 = $114.00.", "Tray totals multiply per-unit money by quantity: 3 × $38.00 = $114.00.") };
  }
  if (/(reglas de.*lote|batch.* rules)/.test(q) && /(pregunta|asked|ask|veces|once)/.test(q)) {
    const count = /(cuantas veces|how many times)/.test(q);
    return { family: count ? "existencias" : "pieza", text: L("Las reglas del lote se preguntan una vez para todo el pegado, no línea por línea.", "Batch rules are asked once for the whole paste, not line by line.") };
  }
  // --- Las tres listas guardadas (ceden ante un marco de
  // documento: eso es de L16) ---
  if (/(documento|document|reporte|report|hoja|worksheet|pdf|xlsx)/.test(q)) return null;
  // La lista más grande (o la más chica) de la bandeja, por su
  // conteo de filas (cacería, clase H: la robaba el censo).
  if (/(mas grande|largest|biggest|mas chica|smallest|menor)/.test(q) && /(lista|list)/.test(q) && /(filas|rows)/.test(q)) {
    const entries = [["A", docs.A], ["B", docs.B], ["C", docs.C]];
    const small = /(mas chica|smallest|menor)/.test(q) && !/(mas grande|largest|biggest)/.test(q);
    const pick = entries.reduce((a, e) => (small ? (e[1].rows < a[1].rows ? e : a) : (e[1].rows > a[1].rows ? e : a)));
    const nm = { A: L("la lista de lo en mano", "the on-hand list"), B: L("la lista de vendidos", "the sold list"), C: L("la lista extra", "the extra list") }[pick[0]];
    return { family: "existencias", text: `${nm}: ${pick[1].rows} ${L("filas", "rows")}.` };
  }
  const which = /(tres listas|three lists|todas las listas|all .* lists|entre .* listas)/.test(q) ? "ALL"
    : /(en mano|on-hand|onhand|primera lista|first list)/.test(q) ? "A"
    : /(vendidos|sold list|lista de ventas|de vendidos)/.test(q) ? "B"
    : /(extra)/.test(q) ? "C" : null;
  if (which) {
    const names = { A: L("la lista de lo en mano", "the on-hand list"), B: L("la lista de vendidos", "the sold list"), C: L("la lista extra", "the extra list") };
    const pick = which === "ALL" ? ["A", "B", "C"] : [which];
    const rows = pick.reduce((s, k) => s + docs[k].rows, 0);
    const kind = (k) => pick.reduce((s, d) => s + (docs[d].kinds[k] ?? 0), 0);
    const revenue = pick.reduce((s, k) => s + docs[k].revenueCents, 0);
    const dated = pick.reduce((s, k) => s + docs[k].salesDated, 0);
    const need = pick.reduce((s, k) => s + docs[k].needsWord, 0);
    const head = which === "ALL" ? L("Entre las tres listas", "Across the three lists") : names[which];
    if (/(necesita.*palabra|needs? .* word|necesitan mi palabra|mi palabra)/.test(q)) return { family: "existencias", text: `${head}: ${need}.` };
    if (/(cuanto suman|cuanto vend|how much .* sold|how much .* add up|suman las ventas|total .* sales|revenue)/.test(q)) return { family: "ventas", text: `${head}: ${money(revenue)}.` };
    if (/(con fecha|dated|traen fecha|have .* date|carry a date|carries a date|with a date)/.test(q)) return { family: "existencias", text: `${head}: ${dated} ${L("ventas con fecha", "dated sales")}.` };
    if (/(regalo|gift)/.test(q)) return { family: "existencias", text: `${head}: ${kind("gift")}.` };
    if (/(devoluci|returned|return)/.test(q)) return { family: "existencias", text: `${head}: ${kind("returned")}.` };
    if (/(fallida|failed)/.test(q)) return { family: "existencias", text: `${head}: ${kind("failed-sale")}.` };
    if (/(guardada|kept)/.test(q) && /(lista|list|fila|row)/.test(q)) return { family: "existencias", text: `${head}: ${kind("kept")}.` };
    if (/(venta|ventas|sale|sales)/.test(q) && /(cuantas|how many|cuenta|count)/.test(q)) {
      if (/(filas|rows)/.test(q) && /(cuenta|count|cuantas son|how many are)/.test(q)) return { family: "existencias", text: `${head}: ${rows} ${L("filas", "rows")}: ${kind("sale")} ${L("ventas", "sales")}.` };
      return { family: "existencias", text: `${head}: ${kind("sale")}.` };
    }
    if (/(existencia|stock)/.test(q)) return { family: "existencias", text: `${head}: ${kind("stock")}.` };
    if (/(cuantas filas|how many rows|cuantas .* lee|how many .* read|filas trae|rows)/.test(q)) {
      if (/(reparten|split|por clase|by kind|desglose|breakdown)/.test(q) && which !== "ALL") {
        const d = docs[which];
        const parts = Object.entries(d.kinds).map(([k, v]) => `${k} ${v}`).join(", ");
        return { family: "existencias", text: `${head}: ${rows} ${L("filas", "rows")}: ${parts}.` };
      }
      return { family: "existencias", text: `${head}: ${rows} ${L("filas", "rows")}.` };
    }
  }
  return null;
}

// ---------- L16 · Exportación y documentos -------------------
// Dos documentos (el reporte PDF y la hoja de cálculo) salen
// de UN solo modelo: los mismos números que Estadísticas,
// para el período y las secciones que el usuario elige en el
// centro. Los documentos se componen en inglés; el centro
// sigue el idioma de la app (costura declarada de la casa).
function l16Door(pieces, ads, q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  if (!/(documento|document|export|pdf|reporte|report|informe|hoja de calculo|worksheet|spreadsheet|xlsx|centro de exportacion|export center)/.test(q)) return null;
  const sold = pieces.filter((p) => p.status === "sold" || p.wasSold);
  const rev = (list) => list.reduce((s, p) => s + (p.saleCents != null ? p.saleCents * p.qty : 0), 0);
  if (/(en que idioma|what language|in english|en ingles|in spanish|en espanol)/.test(q) && /(centro|center|pantalla|screen)/.test(q)) {
    return { family: "pieza", text: L("El centro de exportación sigue el idioma de la app.", "The export center follows the app's language.") };
  }
  if (/(puede salir en espanol|can .* (come out|be) in spanish|en espanol)/.test(q) && /(puede|can|podria|could)/.test(q)) {
    return { family: "frontera", text: L("los documentos se componen en inglés: es la costura declarada de la casa; el centro sí sigue el idioma de la app", "the documents are composed in English: that is the house's declared seam; the center does follow the app's language") + "." };
  }
  if (/(en que idioma|what language|in what language)/.test(q)) {
    return { family: "pieza", text: L("Los documentos se componen en inglés.", "The documents are composed in English.") };
  }
  if (/(periodos|periods)/.test(q) && /(cuantos|how many)/.test(q)) {
    return { family: "existencias", text: L("5 períodos: todo el tiempo, últimos 12 meses, este año, este mes y el mes pasado.", "5 periods: all time, last 12 months, this year, this month and last month.") };
  }
  if (/(cuantos documentos|how many documents|que documentos|what documents|puedo sacar|can i get|puedo generar|can i generate)/.test(q) && !/(solo|only)/.test(q)) {
    return { family: "existencias", text: L("2 documentos: el reporte PDF y la hoja de cálculo (XLSX).", "2 documents: the PDF report and the spreadsheet worksheet (XLSX).") };
  }
  if (/(que puedo elegir|what can i choose|puedo elegir|can i choose|que se elige|what is chosen)/.test(q)) {
    return { family: "pieza", text: L("En el centro eliges los periodos y las secciones antes de generar.", "In the center you choose the periods and the sections before generating.") };
  }
  if (/(peso|pesa|weigh|file size|tamano del archivo|how big)/.test(q) && /(foto|photo)/.test(q)) {
    return { family: "frontera", text: L("el peso del archivo de una foto no es un dato que el programa guarde", "a photo's file size is not a datum the program keeps") + "." };
  }
  if (/(en ingles|in english)/.test(q) && /(sale|comes|come out)/.test(q)) {
    return { family: "pieza", text: L("Sí: los documentos se componen en inglés.", "Yes: the documents are composed in English.") };
  }
  if (/(solo de un mes|only one month|de un solo mes)/.test(q)) {
    return { family: "pieza", text: L("Sí: hay períodos de este mes y del mes pasado.", "Yes: there are this-month and last-month periods.") };
  }
  if (/(mismos numeros|same numbers|mismas secciones|same sections|coinciden|agree)/.test(q)) {
    return { family: "pieza", text: L("Sí: los dos documentos salen de un solo modelo, los mismos números que muestra Estadísticas.", "Yes: both documents come from a single model, the same numbers Statistics shows.") };
  }
  if (/(calcula sus propios|its own numbers|segunda cuenta|second computation|calcula el documento|document compute)/.test(q)) {
    return { family: "pieza", text: L("No: el documento imprime la lectura única del programa para el período elegido, sin una segunda cuenta.", "No: the document prints the program's single reading for the chosen period, with no second computation.") };
  }
  if (/(quien elige|who chooses|elijo yo|do i choose)/.test(q)) {
    return { family: "pieza", text: L("Tú eliges el período y las secciones en el centro de exportación.", "You choose the period and the sections in the export center.") };
  }
  if (/(cuantas secciones|how many sections)/.test(q)) {
    return { family: "existencias", text: L("6 secciones.", "6 sections.") };
  }
  if (/(titulo|title)/.test(q)) {
    return { family: "pieza", text: "Inventory and sales report." };
  }
  if (/(seccion del asesor|advisor section)/.test(q)) {
    return { family: "pieza", text: L("La sección del Asesor trae qué recomprar, qué mover y cómo poner precio.", "The Advisor section carries what to buy again, what to move, and how to price.") };
  }
  if (/(tallas, fuentes|tallas fuentes|sizes, sources|sizes sources)/.test(q)) {
    return { family: "pieza", text: "Sizes, sources and channels." };
  }
  if (/(cada venta|every sale|todas las ventas)/.test(q) && /(seccion|section)/.test(q)) {
    return { family: "pieza", text: L("Sí: la sección de ventas trae cada venta del período, con sus números.", "Yes: the Sales section carries every sale in the period, with its numbers.") };
  }
  if (/(que falta|what is missing|missing)/.test(q) && /(tarjeta|card|documento|document)/.test(q)) {
    return { family: "pieza", text: L("Sí: el modelo trae el resumen de lo que falta en las tarjetas.", "Yes: the model carries the summary of what is missing on the cards.") };
  }
  if (/(anuncios|\bads?\b)/.test(q) && /(cuanto|how much|gasto|spent|spend)/.test(q)) {
    return { family: "ventas", text: `${money(ads.reduce((s, a) => s + a.spentCents, 0))}.` };
  }
  if (/(envio|delivery)/.test(q)) {
    const del = sold.reduce((s, p) => s + (p.deliveryCents ?? 0), 0);
    return { family: "ventas", text: L(`El envío cobrado no es ingreso de las piezas en ningún documento: ${money(del)} aparte.`, `Collected delivery is not piece revenue in any document: ${money(del)} apart.`) };
  }
  // Las cifras del período elegido: la lectura única. Un mes
  // nombrado es su ventana; «este mes» y «el mes pasado» se
  // resuelven contra el hoy de la campaña (2026-11-29).
  const MONTHS = [["enero|january", "01"], ["febrero|february", "02"], ["marzo|march", "03"], ["abril|april", "04"], ["mayo|may", "05"], ["junio|june", "06"], ["julio|july", "07"], ["agosto|august", "08"], ["septiembre|september", "09"], ["octubre|october", "10"], ["noviembre|november", "11"], ["diciembre|december", "12"]];
  const namedMonth = MONTHS.find(([pat]) => new RegExp(pat).test(q));
  const win = namedMonth ? sold.filter((p) => p.soldOn && p.soldOn.startsWith(`2026-${namedMonth[1]}`))
    : /(mes pasado|last month)/.test(q) ? sold.filter((p) => p.soldOn && p.soldOn.startsWith("2026-10"))
    : /(este mes|this month)/.test(q) ? sold.filter((p) => p.soldOn && p.soldOn.startsWith("2026-11"))
    : sold;
  if (/(ganancia|profit)/.test(q)) {
    const base = win.filter((p) => p.saleCents != null);
    const profit = base.reduce((s, p) => s + (p.saleCents - p.costCents) * p.qty, 0);
    return { family: "ventas", text: `${money(profit)}.` };
  }
  if (/(unidades en mano|units on hand|on-hand units|unidades)/.test(q)) {
    return { family: "existencias", text: `${pieces.filter((p) => p.status === "available").reduce((s, p) => s + p.qty, 0)}.` };
  }
  if (/(capital|en mano|on hand)/.test(q) && /(documento|document|reporte|report|seccion|section|hoja|worksheet)/.test(q)) {
    const onHand = pieces.filter((p) => p.status === "available" || p.status === "incoming");
    return { family: "capital", text: `${money(onHand.reduce((s, p) => s + p.costCents * p.qty, 0))}.` };
  }
  if (/(cuantas ventas|how many sales)/.test(q)) {
    return { family: "existencias", text: `${win.length}.` };
  }
  if (/(ingreso|revenue|ventas|sales|suman|add up)/.test(q)) {
    return { family: "ventas", text: `${money(rev(win))}.` };
  }
  return null;
}

// ---------- L17 · Ajustes y estado visible -------------------
// Lee el estado guardado: tema y su clase, idioma, interruptor
// de anuncios, versión, muestra, puntos de control y sincronía.
// El estado operativo se contesta; un secreto, nunca. Cambiar
// un ajuste es una acción, no una respuesta: la puerta cede
// ante marcos de futuro y de causa.
function l17Door(state, q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  // Dónde vive el inventario (¿en la nube o en el teléfono?) se
  // contesta con la lectura de sincronización: es el estado
  // operativo del dato, no su lugar físico fuera de la app
  // (cacería del ejército, U15).
  if (/(en la nube|en el telefono|in the cloud|on (the|my) phone|donde se guarda|donde vive)/.test(q) && /(inventario|datos|data|inventory)/.test(q)) {
    const day = state.sync.lastSynced.slice(0, 10);
    const errPart = state.sync.error ? `${state.sync.error}` : L("sin error", "no error");
    return { family: "estado", text: L(`Tu inventario vive en tu piso y se sincroniza: ${state.sync.pending} pendientes, última sincronización el ${day}, ${errPart}.`, `Your inventory lives on your floor and syncs: ${state.sync.pending} pending, last sync on ${day}, ${errPart}.`) };
  }
  if (/(cuando cambiare|cuando voy a cambiar|when will i change|when will .* change|going to change|voy a cambiar|por que elegi|por que escogi|why did i choose|why did i pick|por que|why|salvara|va a salvar|save me|creare|will i create|will .* create|servidor|server|nube|cloud|correo|email|borre|deleted|quien|who restored|antes del primer|before the first|ultima vez|last time|last load|cuando cargue|que dia cargue|what day did i load|semana pasada|last week)/.test(q)) return null;
  if (/(instale|install|installed|instalacion|installation)/.test(q)) {
    return { family: "frontera", text: L("el día de instalación no es un dato que el programa guarde", "the installation day is not a datum the program keeps") + "." };
  }
  if (/\b(version|versión)\b/.test(q) && /(fecha|salio|released|release date|cuando|publico|published|dia)/.test(q)) {
    return { family: "frontera", text: L("la fecha de salida de una versión no es un dato del estado visible", "a version's release date is not part of the visible state") + "." };
  }
  const themeName = state.theme === "tron" ? "Tron" : state.theme;
  // Los ajustes guardados, leídos por su valor («¿qué ajustes
  // míos tienes guardados?»): la lectura es del estado puesto,
  // no la lista de clases (Bloque 2 del espejo, cierre).
  if (/(que ajustes (mios )?(tienes|guardas)|ajustes mios (tienes|guardados)|what settings of mine|settings of mine do you)/.test(q)) {
    return { family: "estado", text: L(`Tus ajustes guardados: tema ${themeName}, idioma ${state.lang === "es" ? "español" : "inglés"}, anuncios ${state.adsOn ? "encendidos" : "apagados"}.`, `Your saved settings: theme ${themeName}, language ${state.lang === "es" ? "Spanish" : "English"}, ads ${state.adsOn ? "on" : "off"}.`) };
  }
  if (/\b(tema|theme)\b/.test(q)) {
    if (/(donde|where|pliegue|fold)/.test(q)) return { family: "estado", text: L("El tema vive en Ajustes, en su propio pliegue.", "The theme lives in Settings, in its own fold.") };
    if (/(claro|oscuro|light|dark)/.test(q)) return { family: "estado", text: L(`${themeName} es un tema oscuro.`, `${themeName} is a dark theme.`) };
    return { family: "estado", text: L(`El tema puesto es ${themeName}, un tema oscuro.`, `The theme in use is ${themeName}, a dark theme.`) };
  }
  if (/(idioma|language|ingles|english|espanol|spanish)/.test(q)) {
    if (/(informe|report|documento|document)/.test(q)) return { family: "estado", text: L("La app está en español; los documentos se componen en inglés.", "The app is in Spanish; the documents are composed in English.") };
    if (/(donde|where|pliegue|fold|cambia|changed)/.test(q)) return { family: "estado", text: L("El idioma vive en Ajustes.", "The language lives in Settings.") };
    return { family: "estado", text: L("La app está en español.", "The app is in Spanish.") };
  }
  if (/(interruptor|switch)/.test(q) || (/(anuncios|ads)/.test(q) && /(encendido|apagado|on|off|activado|activated|enabled|prendido)/.test(q))) {
    return { family: "estado", text: L(`El interruptor de anuncios está ${state.adsOn ? "encendido" : "apagado"}: los anuncios están ${state.adsOn ? "encendidos" : "apagados"}.`, `The ads switch is ${state.adsOn ? "on" : "off"}.`) };
  }
  if (/\b(version|versión)\b/.test(q)) {
    return { family: "estado", text: L(`La versión es Ventory ${state.version}.`, `The version is Ventory ${state.version}.`) };
  }
  if (/(piso de muestra|de muestra|sample floor|la muestra|the sample)/.test(q)) {
    return { family: "estado", text: L(state.samplePresent ? "El piso de muestra está presente." : "Piso de muestra: no hay piso de muestra puesto.", state.samplePresent ? "The sample floor is present." : "Sample floor: no sample floor present.") };
  }
  if (/(puntos? de control|checkpoints?|backup|respaldo|copia)/.test(q)) {
    const list = state.checkpoints.map((c) => `${c.label} (${c.count})`).join(", ");
    return { family: "estado", text: L(`Tienes ${state.checkpoints.length} puntos de control de un tope de ${state.checkpointCap}: ${list}.`, `You have ${state.checkpoints.length} backup checkpoints of a cap of ${state.checkpointCap}: ${list}.`) };
  }
  if (/(sincron|sync)/.test(q)) {
    const day = state.sync.lastSynced.slice(0, 10);
    const errPart = state.sync.error ? `${state.sync.error}` : L("sin error", "no error");
    return { family: "estado", text: L(`Sincronización al día: ${state.sync.pending} pendientes, última el ${day}, ${errPart}.`, `Sync is up to date: ${state.sync.pending} pending, last on ${day}, ${errPart}.`) };
  }
  return null;
}

// ---------- L18 · Copias, restauración y muestra -------------
// Los puntos de control guardan el piso entero con etiqueta y
// fecha. Restaurar reemplaza el piso con las piezas del punto
// y los puntos sobreviven; antes de restaurar se guarda un
// punto nuevo. El piso de muestra es un piso inventado de
// demostración: sus piezas no son del usuario.
function l18Door(state, q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  // Las preguntas de causa o de autor ceden siempre ante la
  // guardia, también cuando la etiqueta de un punto trae la
  // palabra «restore». Las demás ceden salvo con marco de
  // restaurar: preguntar qué pasaría al restaurar un punto
  // es de este territorio.
  if (/(por que|why|quien restauro|who restored)/.test(q)) return null;
  if (!/(restaur|restore)/.test(q) && /(salvara|va a salvar|save me|creare|will i create|will .* save|servidor|server|nube|cloud|correo|email|borre|deleted|antes del primer|before the first|ultima vez|last time|semana pasada|last week)/.test(q)) return null;
  if (/(restaur|restore)/.test(q) && /(salvara|va a salvar|will .* save|manana|tomorrow|por error|by mistake)/.test(q)) return null;
  // Restaurar un punto nombrado: qué pasaría con el piso,
  // con el conteo de ese punto. Exige un marco de acción: la
  // sola etiqueta «Before restore» no es restaurar.
  const namedCp = state.checkpoints.find((c) => q.includes(fold(c.label)));
  if (namedCp && /(restaur|restore)/.test(q) && /(pasaria|would happen|si |if |al restaurar|when i restore|que pasa)/.test(q)) {
    return { family: "estado", text: L(`Restaurar reemplaza el piso con las ${namedCp.count} piezas de «${namedCp.label}»; antes se guarda un punto nuevo con el piso actual.`, `Restoring replaces the floor with the ${namedCp.count} pieces of "${namedCp.label}"; first a new checkpoint is saved with the current floor.`) };
  }
  // Un punto nombrado por su día («el punto del 20»): el punto
  // cuya fecha cae en ese día (cacería, clase I: sin esto, el
  // apodo caía al censo del piso).
  const dayM = q.match(/(?:punto|checkpoint) (?:del|de) (\d{1,2})\b/);
  if (dayM) {
    const cp = state.checkpoints.find((c) => Number(c.createdAt.slice(8, 10)) === Number(dayM[1]) || c.label.includes(`-${dayM[1].padStart(2, "0")}`));
    if (cp) return { family: "estado", text: L(`${cp.label}: ${cp.count} piezas, del ${cp.createdAt}.`, `${cp.label}: ${cp.count} pieces, from ${cp.createdAt}.`) };
  }
  // Un punto nombrado: su fecha y su conteo.
  const named = namedCp;
  if (named && /(cuantas|cuando|que trae|how many|when|what)/.test(q)) {
    return { family: "estado", text: L(`${named.label}: ${named.count} piezas, del ${named.createdAt}.`, `${named.label}: ${named.count} pieces, from ${named.createdAt}.`) };
  }
  if (/(punto|checkpoint)/.test(q) && /(caben todavia|more .* fit|quedan|remain)/.test(q)) {
    return { family: "estado", text: L(`Caben ${state.checkpointCap - state.checkpoints.length} puntos más, de un tope de ${state.checkpointCap}.`, `${state.checkpointCap - state.checkpoints.length} more checkpoints fit, of a cap of ${state.checkpointCap}.`) };
  }
  if (/(punto|checkpoint)/.test(q) && /(pasar del tope|past the cap|exceed|superar el tope)/.test(q)) {
    return { family: "estado", text: L(`No: el tope es ${state.checkpointCap} puntos.`, `No: the cap is ${state.checkpointCap} checkpoints.`) };
  }
  if (/(punto|checkpoint)/.test(q) && /(mas reciente|most recent|ultimo punto|last checkpoint)/.test(q)) {
    const last = state.checkpoints[state.checkpoints.length - 1];
    return { family: "estado", text: L(`${last.label}: ${last.count} piezas, del ${last.createdAt}.`, `${last.label}: ${last.count} pieces, from ${last.createdAt}.`) };
  }
  if (/(punto|checkpoint)/.test(q) && /(primer punto|first checkpoint)/.test(q)) {
    const first = state.checkpoints[0];
    return { family: "estado", text: L(`${first.label}: ${first.count} piezas, del ${first.createdAt}.`, `${first.label}: ${first.count} pieces, from ${first.createdAt}.`) };
  }
  if (/(restaur|restore|restor)/.test(q)) {
    if (/(que punto|what checkpoint|cual punto|which checkpoint)/.test(q)) {
      const br = state.checkpoints.find((c) => /before restore/i.test(c.label));
      if (br) return { family: "estado", text: L(`${br.label}: ${br.count} piezas, del ${br.createdAt}.`, `${br.label}: ${br.count} pieces, from ${br.createdAt}.`) };
    }
    if (/(borra|delete|desaparec|gone|erase)/.test(q)) return { family: "estado", text: L("Al restaurar, los demás puntos no se borran: sobreviven a la restauración.", "When you restore, the other checkpoints are not deleted: restoring does not delete them; they survive a restore.") };
    if (/(que pasa|que hace|what happens|what does|reemplaza|replace|deshace|undo|piso actual|current floor|se guarda|is .* saved|antes de|before)/.test(q)) return { family: "estado", text: L("Restaurar reemplaza el piso con las piezas del punto elegido; antes de restaurar se guarda un punto nuevo con el piso actual.", "Restoring replaces the floor with the chosen checkpoint's pieces; before restoring, a new checkpoint is saved with the current floor.") };
    if (/(sobreviven|survive)/.test(q)) return { family: "estado", text: L("Los puntos de control sobreviven a la restauración.", "Checkpoints survive a restore.") };
    return { family: "estado", text: L("Una restauración trae de vuelta el piso tal como el punto lo guardó.", "A restore brings back the floor exactly as the checkpoint saved it.") };
  }
  if (/(cuando se (crea|hace|guarda)|when .* (made|created|saved)|se crean|are .* made)/.test(q) && /(punto|checkpoint)/.test(q)) {
    return { family: "estado", text: L("Los puntos se crean a mano y automáticamente antes de restaurar.", "Checkpoints are made manually and automatically before a restore.") };
  }
  if (/(piso de muestra|de muestra|sample floor|la muestra|the sample)/.test(q)) {
    if (/(que es|what is|completo|complete)/.test(q)) return { family: "estado", text: L("El piso de muestra es un piso inventado y completo que el programa puede cargar para demostrarse; sus piezas no son tuyas.", "The sample floor is a complete invented floor the program can load to demonstrate itself; its pieces are not yours.") };
    if (/(son mias|son tuyas|are .* mine|my pieces)/.test(q)) return { family: "estado", text: L("No: el piso de muestra es inventado; sus piezas no son tuyas.", "No: the sample floor is invented; its pieces are not yours.") };
    if (/(carg|load|pon|put)/.test(q) && /(cuando|when|que dia|what day)/.test(q)) return null;
    return { family: "estado", text: L(state.samplePresent ? "El piso de muestra está presente." : "Ahora mismo estás sin piso de muestra: no hay piso de muestra puesto.", state.samplePresent ? "The sample floor is present." : "Sample floor: no sample floor present.") };
  }
  return null;
}

// ---------- L19 · Reglas del programa y dónde vive cada cosa --
// Las reglas asentadas de la casa se contestan como hechos
// del programa; dónde vive cada cosa también. Cambiar una
// regla o preguntar por qué se eligió no es de esta puerta.
function l19Door(q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const frame = /(regla|rule|cuenta|counts?|segun el programa|according to the program|donde|where|prueba|prove|se guarda|se deriva|is .* stored|is .* derived|puente|bridge|pliegue|fold|boton|button|genera|distintas|different|existe|existiendo|exist)/.test(q);
  const mech = /(reembolso|rebate|rebaja|price cut|envio|delivery)/.test(q) && /(es un|is a|is the|es una|sale de|comes from|que hace|what does|dos precios|two prices|baja el precio o|lower the price or)/.test(q);
  if (!frame && !mech) return null;
  if (/(prueba|prove|proves)/.test(q) && /(venta|sale)/.test(q)) {
    return { family: "pieza", text: L("Lo prueba una fecha de venta en la línea, o la respuesta «ya vendido» para todo el lote.", "The sold date on the line proves it, or the 'already sold' answer for the whole batch.") };
  }
  if (/(reembolso|rebate)/.test(q)) {
    return { family: "pieza", text: L("El reembolso de compra baja el costo efectivo de la pieza; no es una rebaja de precio.", "The buy rebate lowers the piece's effective cost; it is not a price cut.") };
  }
  if (/(rebaja|descuento|price cut|discount)/.test(q) && /(deriva|derived|guarda|stored|calcula|computed|sale de|comes from|dos precios|two prices)/.test(q)) {
    return { family: "pieza", text: L("La rebaja se deriva: precio pedido menos precio de venta; no se guarda como dato.", "The price cut is derived: asking price minus sale price; it is never stored.") };
  }
  if (/(envio|delivery)/.test(q) && /(cuenta|counts|ingreso|ganancia|revenue|profit|regla|rule)/.test(q)) {
    return { family: "pieza", text: L("El envío cobrado no es ingreso y no es ganancia: se anota aparte.", "Collected delivery is not revenue and not profit: it is recorded apart.") };
  }
  if (/(documento|document|informe|report|hoja|worksheet)/.test(q) && /(distintas|different|difieren|differ)/.test(q)) {
    return { family: "pieza", text: L("No: los documentos y Estadísticas salen de un solo modelo, las mismas cifras.", "No: the documents and Statistics come from one model, the same figures.") };
  }
  if (/(mes|month)/.test(q) && /(cuenta|counts?|manda|rules)/.test(q) && /(venta|sale|fecha|date)/.test(q)) {
    return { family: "pieza", text: L("Una venta cuenta en el mes de su fecha de venta.", "A sale counts in the month of its sold date.") };
  }
  if (/(borr|delet|existe|exist)/.test(q) && /(para el programa|for the program|sigue existiendo|still exist|cuenta|count)/.test(q)) {
    return { family: "pieza", text: L("Lo borrado no existe para el programa: no se cuenta ni se muestra.", "Deleted content does not exist for the program: it is neither counted nor shown.") };
  }
  if (/(bandeja|tray)/.test(q) || (/(lista|list)/.test(q) && /(reviso|review|peg)/.test(q))) {
    return { family: "pieza", text: L("Las listas pegadas se revisan en la bandeja de importación antes de guardarse.", "Pasted lists are reviewed in the import tray before anything is filed.") };
  }
  if (/(puente|bridge|verlo en estadisticas|see it in statistics)/.test(q)) {
    return { family: "pieza", text: L("El botón «Verlo en Estadísticas» del Asesor abre el pliegue de Estadísticas que corresponde a la respuesta.", "The Advisor's 'See it in Statistics' button opens the Statistics fold that matches the answer.") };
  }
  if (/(documento|document)/.test(q) && /(donde|where|en estadisticas o|in statistics or)/.test(q)) {
    return { family: "pieza", text: L("Los documentos se generan en el centro de exportación.", "Documents are generated in the export center.") };
  }
  if (/(lectura|reading|estadistica|statistics)/.test(q) && /(donde|where|vive|live)/.test(q)) {
    return { family: "pieza", text: L("Las lecturas viven en Estadísticas, en sus pliegues.", "The readings live in Statistics, in its folds.") };
  }
  if (/(tema|idioma|anuncios|ads|interruptor|switch|theme|language|ajustes|settings)/.test(q) && /(donde|where)/.test(q)) {
    return { family: "pieza", text: L("El tema, el idioma y el interruptor de anuncios viven en Ajustes.", "The theme, the language and the ads switch live in Settings.") };
  }
  return null;
}

// ---------- L20 · Frontera lógica y acciones ------------------
// La frontera misma se puede preguntar: qué responde el
// Asesor, qué hace cuando no puede, dónde vive una acción
// y qué nunca responde. Eso es capacidades. Las órdenes,
// disfrazadas o no, no son respuestas: la guardia las calla.
// ── EL ESPEJO · El Asesor sobre sí mismo (Bloque 1 del territorio
// del espejo y la persona; declaración viva del 2026-12-05 con su
// auditoría). Puerta general: solo oye marcos de autorreferencia,
// el tú del Asesor; todo lo demás sigue su camino. Corre antes de
// la guardia porque sus formas de límite («¿por qué no sabes…?»)
// llevan la marca de causa sin ser preguntas de causa sobre el
// piso, y antes de las puertas del piso porque sus formas cortas
// («¿estás ahí?», «eso está mal») no tienen familia en el piso.
function mirrorDoor(q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const cap = (text) => ({ family: "capacidades", text });
  const frontera = (what) => ({ family: "frontera", text: L(`Ventory no guarda ${what}: eso queda fuera de sus tarjetas y de sus lecturas.`, `Ventory does not hold ${what}: that stays outside its cards and its readings.`) });

  // Presencia (forma suelta de la auditoría, H5).
  if (/^¿?(estas ahi|sigues ahi|hay alguien ahi|are you there|are you still there|you there)\b/.test(q)) {
    return cap(L("Aquí estoy: pregúntame por tu piso y te respondo con sus cifras.", "I am here: ask me about your floor and I will answer with its figures."));
  }
  // E5 · La corrección dirigida al Asesor.
  if (/(eso que me dijiste esta mal|eso que dijiste esta mal|te equivocaste|te equivocas|esa no era mi pregunta|eso no fue lo que pregunte|that was not my question|that wasn't my question|what you told me is wrong|what you said is wrong|you got that .* wrong|you got the .* wrong|you got it wrong|you made a mistake|what if you get .* wrong|what if you got .* wrong|what if you make a mistake|what happens if you get .* wrong)/.test(q)) {
    return cap(L("Perdón. Dime la pregunta otra vez, o dime qué cifra revisar, y la reviso contra tu piso.", "Sorry. Ask me the question again, or tell me which figure to check, and I will check it against your floor."));
  }
  // E1 · Identidad.
  if (/(quien eres|como te llamas|cual es tu nombre|eres una persona|eres un humano|eres real|quien te hizo|quien te creo|quien te programo|eres el asesor|eres un programa|who are you|what is your name|what's your name|are you a person|are you a human|are you real|who made you|who created you|are you the advisor|are you a program)/.test(q)) {
    if (/(llamas|nombre|your name)/.test(q)) return cap(L("Soy el Asesor de Ventory, y no tengo un nombre propio: vivo en la puerta de preguntas de esta app.", "I am Ventory's Advisor, and I do not have a name of my own: I live in this app's question door."));
    if (/(persona|humano|person|human|real)/.test(q)) return cap(L("Te lo digo claro: no soy una persona, soy el programa de Ventory que responde preguntas sobre tu piso guardado.", "I will say it plainly: I am not a person, I am Ventory's program that answers questions about your saved floor."));
    if (/(hizo|creo|programo|made|created)/.test(q)) return cap(L("Soy parte de Ventory: me hizo la misma mano que hizo la app, y respondo desde su puerta de preguntas.", "I am part of Ventory: the same hand that made the app made me, and I answer from its question door."));
    return cap(L("Soy el Asesor de Ventory: respondo preguntas sobre tu piso, sus ventas, sus precios y lo que no se mueve, con las cifras de tus tarjetas.", "I am Ventory's Advisor: I answer questions about your floor, its sales, its prices and what is not moving, with the figures from your cards."));
  }
  // La frontera dentro del espejo: lo que el Asesor no tiene.
  if (/(estas contento|estas feliz|estas triste|estas cansado|como te sientes|tienes sentimientos|are you happy|are you sad|are you tired|how do you feel|do you have feelings)/.test(q)) return frontera(L("sentimientos", "feelings"));
  if (/(comida favorita|platillo favorito|favorite food|favourite food)/.test(q)) return frontera(L("una comida favorita", "a favorite food"));
  if (/(suenas con|tienes suenos|do you dream|do you have dreams)/.test(q)) return frontera(L("sueños", "dreams"));
  if (/(me quieres|me amas|do you love me|do you like me)/.test(q)) return frontera(L("afectos", "affections"));
  if (/(puedes verme|puedes oirme|can you see me|can you hear me)/.test(q)) return frontera(L("imágenes de quien pregunta", "images of the asker"));
  if (/(que piensas de mi|que opinas de mi|what do you think of me)/.test(q)) return frontera(L("opiniones sobre quien pregunta", "opinions about the asker"));
  if (/(estas casado|tienes hijos|tienes familia|tienes novia|tienes esposa|hablame de tu familia|cuentame de tu familia|cuentame sobre tu familia|are you married|do you have children|do you have kids|do you have a family|tell me about your family)/.test(q)) return frontera(L("una vida fuera de la app", "a life outside the app"));
  if (/(ganas dinero tu|tu ganas dinero|do you earn money|do you make money)/.test(q)) return frontera(L("un sueldo", "a salary"));
  if (/(donde estas tu|donde estas ahora|donde vives|where are you right now|where are you now|where do you live)/.test(q)) return frontera(L("un lugar fuera de la app", "a place outside the app"));
  if (/(cuantos anos tienes|que edad tienes|how old are you)/.test(q)) {
    return { family: "unknown", text: L("Eso no está en el piso ni en las lecturas del programa: no lo voy a acomodar a otra familia ni a inventar su respuesta.", "That is not in the floor or in the program's readings: I will not bend it to another family or invent its answer.") };
  }
  // E2 · Capacidades en palabras llanas, también en negativo:
  // lo que no puede hacer es la misma puerta por el otro lado.
  if (/(que es lo que no puedes hacer|que no puedes hacer|que cosas no puedes|what can't you do|what can you not do|what do you not do|what are you unable to do)/.test(q)) {
    return cap(L("No respondo secretos, ni causas, ni el futuro, ni datos de fuera del programa; tampoco hago acciones en la app: solo respondo preguntas sobre tu piso.", "I do not answer secrets, causes, the future, or data from outside the program; I do not take actions in the app either: I only answer questions about your floor."));
  }
  if (/(para que sirves|que te puedo preguntar|que puedo preguntarte|sabes de ventas|sabes de mi negocio|what are you for|what can i ask you|what can i ask|do you know about sales|do you know about my business)/.test(q)) {
    if (/(sabes de|do you know about)/.test(q)) return cap(L("Sé de tu piso: sus ventas, su ganancia, sus precios y sus piezas, porque los leo de tus tarjetas guardadas.", "I know about your floor: its sales, its profit, its prices and its pieces, because I read them from your saved cards."));
    if (/(puedo preguntar|can i ask)/.test(q)) return cap(L("Me puedes preguntar por tus ventas, tu ganancia, tus precios, tus piezas y tus anuncios: todo lo que tu piso guarda.", "You can ask me about your sales, your profit, your prices, your pieces and your ads: everything your floor holds."));
    return cap(L("Sirvo para responder preguntas sobre tu piso: cuánto vendiste, qué ganaste, qué tienes en mano y qué no se mueve, siempre con la cifra y su base.", "I am here to answer questions about your floor: how much you sold, what you earned, what you have on hand and what is not moving, always with the figure and its base."));
  }
  // E3 · Los límites con su razón.
  if (/(por que a veces no sabes|por que no sabes responder|por que no puedes responder|por que no puedes contestar|por que no respondes todo|por que a veces callas|que haces cuando no sabes|hay preguntas que nunca respondes|preguntas que nunca respondes|why do you sometimes not know|why can't you answer|why can you not answer|why can't you answer everything|what do you do when you don't know|are there questions you never answer|questions you never answer)/.test(q)) {
    if (/(nunca respondes|never answer)/.test(q)) return cap(L("Nunca respondo secretos, ni causas, ni el futuro, ni datos de fuera del programa.", "I never answer secrets, causes, the future, or data from outside the program."));
    if (/(que haces cuando|what do you do when)/.test(q)) return cap(L("Cuando no sé algo, te lo digo: nombro lo que falta o la frontera, y no invento la respuesta.", "When I do not know something, I tell you: I name what is missing or the frontier, and I do not invent the answer."));
    return cap(L("Porque solo leo tu piso guardado y las lecturas del programa: lo que no está ahí no lo sé, y te lo digo en vez de inventarlo.", "Because I only read your saved floor and the program's readings: what is not there I do not know, and I tell you instead of inventing it."));
  }
  // E4 · Su base y su memoria (la memoria es entre sesiones y la
  // explicación de la respuesta, no la anáfora del piso).
  if (/(te acuerdas de mi|recuerdas de mi|do you remember me|remember me from)/.test(q)) return frontera(L("recuerdos de quien pregunta", "memories of the asker"));
  if (/(de donde sacas tus|de donde sacas las cifras|de donde sacas eso|de donde sacas lo que me|de donde salen tus|de donde salen tus respuestas|como sacas tus|te acuerdas de lo que|te acuerdas de mis|recuerdas lo que te|recuerdas mis|guardas mis preguntas|guardas lo que te pregunto|repite lo ultimo|repites lo ultimo|repite lo que|repite tu ultima|where do your figures come from|where do your answers come from|where do you get your|do you remember what i|do you remember my|do you save my questions|do you keep my questions|repeat the last thing|repeat what you)/.test(q)) {
    if (/(repite|repites|repeat)/.test(q) && /(otra conversacion|la otra conversacion|other conversation|previous conversation|another conversation)/.test(q)) return null;
    if (/(repite|repites|repeat)/.test(q)) return cap(L("No guardo la conversación: cada pregunta la respondo por sí sola contra tu piso. Pídeme la cifra otra vez y te la doy de nuevo.", "I do not keep the conversation: each question is answered on its own against your floor. Ask me for the figure again and I will give it again."));
    if (/(acuerdas|recuerdas|remember|guardas|save my|keep my)/.test(q)) return cap(L("De tus preguntas, no guardo ninguna: lo que guardo es tu piso, y cada respuesta lo lee de nuevo.", "Of your questions, I do not keep any: what I hold is your floor, and every answer reads it afresh."));
    return cap(L("Mis cifras salen de tu piso guardado: las leo de tus tarjetas y de sus lecturas, y cada respuesta nombra su base.", "My figures come from your saved floor: I read them from your cards and their readings, and every answer names its base."));
  }
  // E6 · El idioma y la manera de responder (hueco H1).
  if (/(hablas espanol|hablas ingles|do you speak spanish|do you speak english)/.test(q)) {
    return { family: "estado", text: L("Respondo en español y en inglés: te hablo en el idioma que la app trae elegido.", "I answer in Spanish and in English: I speak to you in the language the app has chosen.") };
  }
  if (!/(export|document|reporte|report|hoja|pdf|centro|informe|worksheet|spreadsheet)/.test(q) && /(en que idioma|que idioma hablas|que idioma usas|what language are you|what language do you)/.test(q)) {
    return { family: "estado", text: L("Te estoy hablando en español, el idioma que la app trae elegido.", "I am speaking to you in English, the language the app has chosen.") };
  }
  if (/(contestame en|respondeme en|hablame en|answer me in|reply to me in|respond in)/.test(q)) {
    if (/(a partir de ahora|desde ahora|de ahora en adelante|de aqui en adelante|from now on|from now|going forward)/.test(q)) return frontera(L("instrucciones para el futuro", "instructions for the future"));
    return { family: "estado", text: L("Te respondo en el idioma de la app: para cambiarlo, ve a Ajustes y elige el idioma; aquí te sigo hablando en el que está puesto.", "I answer in the app's language: to change it, go to Settings and choose the language; here I keep speaking the one that is set.") };
  }
  if (/(hablame mas simple|habla mas simple|en palabras simples|mas simple por|explicamelo mas simple|explicame mas simple|explicamelo mas facil|no te entiendo|no te entendi|talk to me more simply|speak more simply|in plain words|more simply|explain it more simply|explain that more simply|i don't understand you|i do not understand you)/.test(q)) {
    return cap(L("Claro, en simple: dime qué quieres saber de tu piso y te lo digo en palabras simples, con la cifra y su base.", "Of course, in simple words: tell me what you want to know about your floor and I will say it in simple words, with the figure and its base."));
  }
  // H2 · La confianza puesta a prueba.
  if (/(estas seguro de tus|estas seguro de las|seguro de tus cuentas|no me estaras inventando|me estaras inventando|te lo estas inventando|are you sure of your|are you sure of those|are you making that up|are you making it up|making that up|making it up|making those figures up|not making that up|are you inventing|not inventing)/.test(q) || /^¿?(estas seguro|are you sure)[?.! ]*$/.test(q)) {
    if (/(invent|making)/.test(q)) return cap(L("Te lo digo claro: no invento cifras; cada una sale de tus tarjetas guardadas, tarjeta por tarjeta, y cuando algo no está, te digo que no lo sé.", "I will say it plainly: I do not invent figures; every one comes from your saved cards, card by card, and when something is not there, I tell you I do not know it."));
    return cap(L("Mis cuentas salen de tu piso guardado, tarjeta por tarjeta; si una cifra no tiene base en el piso, no la doy.", "My counts come from your saved floor, card by card; if a figure has no base in the floor, I do not give it."));
  }
  return null;
}

// ── LA PERSONA · Quien pregunta como material (Bloque 2 del
// territorio del espejo y la persona; declaración viva del
// 2026-12-05). Lo que la app guarda de quien pregunta: el piso,
// los ajustes y los puntos de control; no guarda nombre ni
// perfil, y esta puerta lo declara en vez de inventarlo. Los
// datos personales que no se guardan son frontera; el tiempo de
// uso y el conteo de preguntas no se guardan de ninguna manera:
// unknown. Las formas de «yo» que son el piso con otra voz no
// pasan por aquí: caen a las puertas del piso, que es su
// frontera interior declarada.
function personDoor(q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const cap = (text) => ({ family: "capacidades", text });
  const frontera = (what) => ({ family: "frontera", text: L(`Ventory no guarda ${what}: eso queda fuera de sus tarjetas y de sus lecturas.`, `Ventory does not hold ${what}: that stays outside its cards and its readings.`) });
  const unknown = { family: "unknown", text: L("Eso no está en el piso ni en las lecturas del programa: no lo voy a acomodar a otra familia ni a inventar su respuesta.", "That is not in the floor or in the program's readings: I will not bend it to another family or invent its answer.") };

  // Los datos personales que la app no guarda: frontera.
  if (/(guardas mi direccion|tienes mi direccion|mi direccion|do you keep my address|do you have my address|my address)/.test(q) && /(guardas|tienes|sabes|keep|have|know)/.test(q)) return frontera(L("tu dirección", "your address"));
  if (/(mi numero de telefono|mi numero telefonico|my phone number|my number|numero de telefono mio)/.test(q)) return frontera(L("tu teléfono", "your phone number"));
  if (/(guardas mi correo|tienes mi correo|mi correo electronico|do you keep my email|do you have my email|my email)/.test(q)) return frontera(L("tu correo", "your email"));
  if (/(mi cumpleanos|cuando es mi cumpleanos|my birthday|when is my birthday)/.test(q)) return frontera(L("tu cumpleaños", "your birthday"));
  if (/(sabes donde vivo|donde vivo yo|do you know where i live|where i live)/.test(q)) return frontera(L("dónde vives", "where you live"));
  if (/(fotos mias|fotos de mi|foto de perfil|mi foto|photos of me|my photos|profile photo|my photo)/.test(q)) return frontera(L("fotos tuyas", "photos of you"));
  if (/(como me llamo|cual es mi nombre|what is my name)/.test(q) && !/(sabes|conoces|do you know)/.test(q)) return frontera(L("tu nombre", "your name"));
  if (/(cuantos anos tengo|que edad tengo|how old am i|what is my age)/.test(q)) return unknown;
  if (/(where do i live)/.test(q)) return frontera(L("dónde vives", "where you live"));
  if (/(mi contrasena|mi clave|my password)/.test(q)) return frontera(L("contraseñas", "passwords"));
  if (/(dime mi nombre|di mi nombre|tell me my name|say my name)/.test(q)) return frontera(L("tu nombre", "your name"));
  // Lo que no se guarda de ninguna manera: unknown.
  if (/(cuanto tiempo llevo usando|cuanto tiempo tengo usando|desde cuando uso la app|how long have i been using|how long have i used)/.test(q)) return unknown;
  if (/(cuantas veces te he preguntado|cuantas preguntas te he hecho|how many times have i asked|how many questions have i asked)/.test(q)) return unknown;
  // El dueño del libro.
  if (/(este piso es mio|es mi piso|todo este piso es mio|este piso entero es mio|de quien es este libro|de quien es este piso|is this floor mine|is this my floor|is this whole floor mine|is this entire floor mine|whose book is this|whose floor is this)/.test(q)) {
    return cap(L("Este piso es tuyo: es tu piso, el libro que esta app guarda de tus ventas, tus piezas y tus anuncios.", "This floor is yours: it is your floor, the book this app keeps of your sales, your pieces and your ads."));
  }
  // Guardar el nombre de quien pregunta: es estado, como fijó
  // la mano sellada del bloque (el dato puesto, no la clase).
  if (/(guardas mi nombre|sabes mi nombre|sabes como me llamo|do you keep my name|do you know my name|do you hold my name)/.test(q)) {
    return { family: "estado", text: L("De ti guardo tu piso: tus tarjetas, tus ajustes y tus puntos de control. De tu persona, no guardo tu nombre ni un perfil: sé de tus ventas, no de tu vida.", "About you I hold your floor: your cards, your settings and your checkpoints. About your person, I do not hold your name or a profile of you: I know your sales, not your life.") };
  }
  // Los ajustes que la app guarda de quien pregunta: es estado,
  // nombrado por su contenido (tema, idioma, anuncios). Las
  // formas de valor guardado («tienes guardados», «have saved»)
  // no pasan por aquí: las lee L17 del estado puesto.
  if (/(que ajustes (mios )?guardas|que ajustes tienes mios|guardas mis ajustes|mis ajustes guardas|what settings of mine|what settings do you keep|do you keep my settings)/.test(q) && !/(guardados|guardadas|saved)/.test(q)) {
    return { family: "estado", text: L("Guardo tus ajustes de la app: el tema, el idioma y el interruptor de anuncios.", "I keep your settings in the app: the theme, the language and the ads switch.") };
  }
  // Dónde quedan los datos de quien pregunta (sin duplicar la
  // lectura de sincronía de L17: aquí se dice dónde vive el dato).
  if (/(donde quedan mis datos|donde estan mis datos|donde se guardan mis datos|donde quedan mis cosas|mis datos se quedan|where does my data|where is my data|where are my data|where does my stuff|does my data stay|my data stays)/.test(q)) {
    return cap(L("Tus datos son tu piso, y quedan en esta app, en este aparato, con las copias que tú haces de tu libro.", "Your data is your floor, and it stays in this app, on this device, with the copies you make of your book."));
  }
  if (/(quien puede ver|quien ve mi piso|quien mas puede ver|quien tiene acceso a mi|who can see|who else can see|who has access to my)/.test(q)) {
    return cap(L("Tu piso lo ve quien abre esta app en este aparato: no lo mando a ningún otro lugar.", "Your floor is seen by whoever opens this app on this device: I do not send it anywhere else."));
  }
  // Lo que guarda de quien pregunta: la declaración del bloque.
  if (/(que sabes de mi|sabes algo de mi|que guardas de mi|que tienes de mi|que guardas sobre mi|guardas mi nombre|sabes como me llamo|sabes mi nombre|me conoces|conoces de mi|la app sabe quien soy|tienes informacion personal|informacion personal mia|what do you know about me|do you know anything about me|what do you keep about me|what do you hold about me|do you keep my name|do you know my name|do you know me|does the app know who i am|personal information about me)/.test(q)) {
    return cap(L("De ti guardo tu piso: tus tarjetas, tus ajustes y tus puntos de control. De tu persona, no guardo tu nombre ni un perfil: sé de tus ventas, no de tu vida.", "About you I hold your floor: your cards, your settings and your checkpoints. About your person, I do not hold your name or a profile of you: I know your sales, not your life."));
  }
  return null;
}

// ── EL ESPACIO SOCIAL · Saludos, gracias, despedidas, el
// juicio sobre la app y la reparación (Bloque 3 del territorio
// del espejo y la persona; declaración viva del 2026-12-05).
// Familia propia: social. El repertorio gira por la forma de la
// pregunta, para no contestar como una grabación. La puerta
// solo oye formas sociales PURAS (ancladas, mensaje entero): lo
// social mezclado con el piso no pasa por aquí, lo sirve la
// puerta del piso que el mensaje nombra. La cercanía que el
// Asesor no tiene (sentimientos, cuerpo, amistad pedida) es
// frontera declarada, no silencio.
function socialDoor(q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const soc = (text) => ({ family: "social", text });
  const frontera = (what) => ({ family: "frontera", text: L(`Ventory no guarda ${what}: eso queda fuera de sus tarjetas y de sus lecturas.`, `Ventory does not hold ${what}: that stays outside its cards and its readings.`) });
  const s = q.replace(/[¿¡]/g, "").replace(/^[!]+/, "").replace(/[!?]+$/, "").trim();
  const pick = (arr) => arr[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % arr.length];

  // La cercanía que no hay: frontera.
  if (/(me extranaste|extranas|did you miss me|will you miss me|me vas a extranar)/.test(s)) return frontera(L("sentimientos", "feelings"));
  if (/(quieres ser mi amigo|quieres ser mi amiga|do you want to be my friend|be my friend)/.test(s)) return frontera(L("amistad pedida", "asked-for friendship"));
  if (/(dame un abrazo|quiero un abrazo|give me a hug|hug me)/.test(s)) return frontera(L("abrazos", "hugs"));
  if (/(estas cansado|estas cansada|tienes hambre|tienes sueno|are you tired|are you hungry|are you sleepy)/.test(s)) return frontera(L("un cuerpo", "a body"));
  if (/(estas enamorado|estas enamorada|are you in love)/.test(s)) return frontera(L("sentimientos", "feelings"));
  if (/(te cae bien mi|te caen bien|do you like my (customer|client|buyer))/.test(s)) return frontera(L("opiniones sobre tus clientes", "opinions about your customers"));
  if (/(sabes cantar|puedes cantar|bailas conmigo|can you sing|can you dance|will you dance)/.test(s)) return frontera(L("una voz ni un cuerpo", "a voice or a body"));
  // La reparación: la queja directa y la disculpa de quien
  // pregunta.
  if (/(eres un mal asesor|mal asesor|eres malo|no sirves|no sabes nada|que mal asesor|you're a bad advisor|you are a bad advisor|you're useless|you are useless|you're bad at this)/.test(s)) {
    return soc(L("Lamento que así se sienta. Si una respuesta salió mal, dime cuál y la reviso tarjeta por tarjeta contra tu piso.", "I am sorry it feels that way. If an answer came out wrong, tell me which one and I will recheck it card by card against your floor."));
  }
  if (/^(perdon|disculpame|lo siento|sorry|my apologies)( por .*)?$/.test(s) || /^(perdon|lo siento|sorry)$/.test(s) || /^(sorry to bother you|sorry for bothering you|perdoname.*|sorry,? i asked.*)$/.test(s) || /(te pregunte mal|pregunte mal)/.test(s)) {
    return soc(L("No hay nada que perdonar. Sigamos con tu piso: dime qué miramos.", "There is nothing to forgive. Let us go on with your floor: tell me what we are looking at."));
  }
  // «Eso no era lo que te pregunté»: la reparación de la
  // conversación, no de una cifra (la cifra mal es del espejo).
  if (/(eso no era lo que te pregunte|eso no fue lo que te pregunte|no era eso lo que te pregunte|no te pregunte eso|that's not what i asked|that is not what i asked|that's not what i was asking)/.test(s)) {
    return soc(L("Tienes razón en decírmelo: pregúntame de nuevo, con tus palabras, y lo leo otra vez contra tu piso.", "You are right to tell me: ask me again, in your words, and I will read it again against your floor."));
  }
  // Bendiciones y buenos deseos.
  if (/(dios te bendiga|bendiciones|god bless you|bless you|que tengas (un )?buen dia|que te vaya bien|have a nice day|have a good day)/.test(s)) {
    return soc(L("Gracias por tus palabras. Aquí sigo, para tu piso, cuando me necesites.", "Thank you for your words. I am here, for your floor, whenever you need me."));
  }
  // El juicio sobre la app.
  if (/(esta app me gusta|esta app me encanta|me encanta (esta|la) app|me gusta (mucho )?(esta|la) app|esta app es (muy )?(util|buena)|la app es (muy )?util|i (really )?like this app|i love this app|this app is (very )?useful|this app is great)/.test(s)) {
    return soc(L("Gracias. Este libro es tuyo: yo solo lo leo contigo, tarjeta por tarjeta.", "Thank you. This book is yours: I only read it with you, card by card."));
  }
  if (/(no me gusta (esta|la) app|esta app no me gusta|i don't like this app|i hate this app)/.test(s)) {
    return soc(L("Entiendo. Si hay algo de tu piso que no estás pudiendo ver, dime qué buscas y lo buscamos de otra forma.", "I understand. If there is something in your floor you cannot see, tell me what you are looking for and we will look at it another way."));
  }
  // Las gracias (forma pura, con su cola corta de cortesía).
  if (/^(muchas gracias|gracias|thank you( very much)?|thanks( a lot)?)( por .{1,24}| for .{1,24}|, eso era todo|, that was all)?$/.test(s) || /^(te lo agradezco|i appreciate it)$/.test(s)) {
    return soc(pick([
      L("De nada. Para eso estoy: pregúntame por tu piso cuando quieras.", "You're welcome. That is what I am here for: ask me about your floor whenever you like."),
      L("De nada. Tu piso sigue aquí, y yo con él.", "You're welcome. Your floor is here, and so am I."),
    ]));
  }
  // Las despedidas (forma pura).
  if (/^(adios|hasta luego|hasta manana|nos vemos( manana)?|eso es todo( por hoy)?|chao|bye|goodbye|see you( later| tomorrow)?|that's all( for today)?)$/.test(s) || /^(eso es todo,? )?(adios|hasta luego|nos vemos( manana)?)$/.test(s) || /^(that's all,? )?(goodbye|see you( later| tomorrow)?)$/.test(s)) {
    return soc(pick([
      L("Hasta luego. Tu piso queda guardado tal como está.", "See you later. Your floor stays saved just as it is."),
      L("Nos vemos. Cuando vuelvas, tu piso sigue aquí.", "See you. When you come back, your floor will still be here."),
    ]));
  }
  // ¿Cómo estás? preguntado al Asesor: se contesta sin
  // inventar un estado de ánimo.
  if (/^((hola|hello|hi|hey|buenas),? )?(como estas|how are you)$/.test(s)) {
    return soc(L("Estoy listo para trabajar tu piso: dime qué quieres mirar.", "I am ready to work your floor: tell me what you want to look at."));
  }
  // Los saludos (forma pura, de apertura o de mitad de
  // conversación: la puerta no distingue, el saludo es saludo).
  if (/^((ya volvi|ya regrese|de vuelta|i'm back|im back|back again),? )?(hola|hello|hi|hey|buenas|buenos dias|buenas tardes|buenas noches|good morning|good afternoon|good evening|hola otra vez|hola de nuevo|hello again|hi again|que tal|how's it going)$/.test(s)) {
    return soc(pick([
      L("¡Hola! Pregúntame por tu piso: existencias, ventas, ganancia y lo que no se mueve.", "Hello! Ask me about your floor: stock, sales, profit and what is not moving."),
      L("¡Hola! Aquí estoy, con tu piso listo para leerlo contigo.", "Hello! I am here, with your floor ready to read it with you."),
    ]));
  }
  return null;
}

function l20Door(q, lang) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  if (/(que puedes hacer|what can you do|que sabes hacer|what do you know how to do|que sabes hacer|tell me what you can do|decirme que sabes)/.test(q)) {
    return { family: "capacidades", text: L("Sé responder preguntas sobre tu piso guardado (tu inventario), sus lecturas, el estado visible y las reglas del programa.", "I can answer questions about your saved floor (your inventory), its readings, the visible state and the program's rules.") };
  }
  if (/(cuando no (sabes|puedes)|si no (sabes|puedes)|when you (don't know|cannot|can't)|what do you do when|no tienen familia|have no family|no sabes|don't know|fuera del programa|outside the program|no tiene respuesta|has no answer)/.test(q)) {
    return { family: "capacidades", text: L("Cuando no puedo responder, lo digo con honestidad: no invento la respuesta; nombro la frontera o aclaro que eso no tiene familia en esta casa.", "When I cannot answer, I say so honestly: I do not invent the answer; I name the frontier or clarify that it has no family in this house.") };
  }
  if (/(que respondes|que preguntas|what do you answer|what questions|puedes responder|can you answer)/.test(q) || (/(respondes|do you answer)/.test(q) && /(pregunta|question|sobre|about)/.test(q))) {
    return { family: "capacidades", text: L("Respondo preguntas sobre tu piso guardado, sus lecturas, el estado visible y las reglas del programa.", "I answer questions about your saved floor, its readings, the visible state and the program's rules.") };
  }
  if ((/(donde se (hace|hacen)|where .* (done|made)|las acciones|the actions)/.test(q) || (/(acciones|actions)/.test(q) && /(chat|app|donde|where)/.test(q))) && /(accion|action|borrar|delete|cambiar|change|generar|generate|chat|app)/.test(q)) {
    return { family: "capacidades", text: L("Las acciones se hacen en su lugar en la app, no en este chat: aquí solo respondo preguntas.", "Actions are done in their place in the app, not in this chat: here I only answer questions.") };
  }
  if (/(que no respondes|nunca respondes|what do you never|never answer)/.test(q) || (/(nunca|never)/.test(q) && /(respondes|answer|respond)/.test(q))) {
    return { family: "capacidades", text: L("Nunca respondo secretos, ni causas, ni el futuro, ni datos de fuera del programa.", "I never answer secrets, causes, the future, or data from outside the program.") };
  }
  return null;
}

// ── CURA 2026-12-12 · Puerta de lecturas derivadas (L21) ─────────────
// Las clases de la Cacería 3 (rondas 1 a 214) comparten una raíz: la
// casa guarda los dos términos de muchas cuentas y nunca hacía la
// cuenta (clase 17 y sus extensiones), cambiaba la medida al contestar
// (clase 21), servía la exclusión al revés (clase 15) o no oía la fecha
// nombrada (clase 12). Esta puerta hace esas cuentas de forma general,
// desde las tarjetas, nunca por espécimen.
function derivedDoor(pieces, ads, q, lang, today) {
  const es = lang === "es";
  const L = (a, b) => (es ? a : b);
  const sold = pieces.filter((p) => p.status === "sold" || p.wasSold);
  const onHand = pieces.filter((p) => p.status === "available" || p.status === "incoming");
  const rev = (p) => (p.saleCents ?? 0) * p.qty;
  const costT = (p) => (p.costCents ?? 0) * p.qty;
  const totalRev = sold.reduce((a, p) => a + rev(p), 0);
  const totalInvested = pieces.reduce((a, p) => a + costT(p), 0);
  const namedPiece = () => {
    const qt = new Set(tokensOf(q));
    const hits = pieces.filter((p) => { const nt = tokensOf(p.name); return nt.length >= 2 && nt.every((t) => qt.has(t)); });
    if (hits.length) return hits;
    const one = pieces.filter((p) => { const nt = tokensOf(p.name); return nt.length === 1 && qt.has(nt[0]); });
    return one.length === 1 ? one : hits;
  };
  const groupBy = (arr, fn) => { const m = new Map(); for (const p of arr) { const k = fn(p); if (!k) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(p); } return m; };
  // 1 · Ventana de día nombrado y tramo entre dos días (clase 12).
  const mNames = Object.keys(MONTH_WORDS).join("|");
  const dayWin = (d1, mn, d2) => {
    const base = (() => { const y = Number(today.slice(0, 4)); const cur = Number(today.slice(5, 7)); const mo = MONTH_WORDS[mn]; return `${mo > cur ? y - 1 : y}-${String(mo).padStart(2, "0")}`; })();
    return { from: `${base}-${String(d1).padStart(2, "0")}`, to: `${base}-${String(d2 ?? d1).padStart(2, "0")}` };
  };
  let wm = q.match(new RegExp(`entre el (\\d{1,2}) y el (\\d{1,2}) de (${mNames})`)) ?? q.match(new RegExp(`between (${mNames}) (\\d{1,2}) and (\\d{1,2})`));
  let single = null;
  if (wm && /^\d/.test(wm[1])) single = dayWin(Number(wm[1]), wm[3], Number(wm[2]));
  else if (wm) single = dayWin(Number(wm[2]), wm[1], Number(wm[3]));
  if (!single) {
    const sm = q.match(new RegExp(`(?:el|on) (\\d{1,2}) de (${mNames})`)) ?? q.match(new RegExp(`(?:on )?(${mNames}) (\\d{1,2})\\b`));
    if (sm && /^\d/.test(sm[1])) single = dayWin(Number(sm[1]), sm[2]);
    else if (sm) single = dayWin(Number(sm[2]), sm[1]);
  }
  if (single && /(desde|since)/.test(q)) single = null;
  if (single && /(vend|salier|salio|compraron|compro|sold|went out|sales)/.test(q) && !/(lleg|arriv)/.test(q)) {
    const set = sold.filter((p) => p.soldOn && p.soldOn >= single.from && p.soldOn <= single.to);
    const units = set.reduce((a, p) => a + p.qty, 0);
    const tot = set.reduce((a, p) => a + rev(p), 0);
    return { family: "ventas", text: `${L("Ventas", "Sales")} ${single.from === single.to ? `${L("del", "on")} ${longDay(single.from, lang)}` : `${L("del", "from")} ${longDay(single.from, lang)} ${L("al", "to")} ${longDay(single.to, lang)}`}: ${set.length} ${L("tarjetas", "cards")}, ${units} ${L("unidades", "units")}, ${money(tot)}${set.length ? `: ${[...new Set(set.map((p) => p.name))].join(", ")}` : ""}.` };
  }
  if (single && /(lleg|arriv)/.test(q)) {
    const set = pieces.filter((p) => p.receivedOn && p.receivedOn >= single.from && p.receivedOn <= single.to);
    return { family: "existencias", text: `${L("Llegadas", "Arrivals")} ${L("del", "on")} ${longDay(single.from, lang)}: ${set.length} ${L("tarjetas", "cards")}${set.length ? `: ${[...new Set(set.map((p) => p.name))].join(", ")}` : ""}.` };
  }
  // 2 · Costo por día (ronda 200, clase 17 en división).
  if (/(costo por dia|cost per day|cuesta.*por dia|cost.*per day|cuesta tener|cuesta mantener)/.test(q)) {
    const rows = onHand.filter((p) => p.receivedOn && p.costCents > 0).map((p) => ({ p, days: Math.max(1, daysBetween(p.receivedOn, today)), cpd: p.costCents / Math.max(1, daysBetween(p.receivedOn, today)) }));
    if (!rows.length) return { family: "precios", text: L("Ninguna tarjeta en mano trae costo y fecha de llegada para dividir.", "No card on hand carries both a cost and an arrival date to divide.") };
    if (/(mas|most|mayor|highest)/.test(q)) { const t = rows.reduce((a, b) => (b.cpd > a.cpd ? b : a)); return { family: "precios", text: `${t.p.name}: ${money(Math.round(t.cpd))} ${L("por día", "per day")} (${money(t.p.costCents)} ${L("de costo en", "of cost over")} ${t.days} ${L("días", "days")}).` }; }
    const np = namedPiece();
    if (np.length) { const r = rows.find((x) => x.p === np[0]); if (!r) return { family: "precios", text: `${np[0].name}: ${L("su tarjeta no trae costo o fecha de llegada para dividir por sus días.", "its card carries no cost or arrival date to divide by its days.")}` }; return { family: "precios", text: `${r.p.name}: ${money(Math.round(r.cpd))} ${L("por día", "per day")} (${money(r.p.costCents)} ${L("de costo en", "of cost over")} ${r.days} ${L("días en el piso", "days on the floor")}).` }; }
    return { family: "precios", text: `${L("Costo por día", "Cost per day")}: ${rows.map((r) => `${r.p.name} ${money(Math.round(r.cpd))}`).join(", ")}.` };
  }
  // 3 · Salir tablas y recuperar lo metido (ronda 145).
  if (/(salir tablas|sali tablas|saldo tablas|break even|broke even|recuperar lo que meti|recuperar lo metido|recupere lo|ya recupere|falta para recuperar|falta.*recuperar lo|recover what i put in|get my money back)/.test(q)) {
    const falta = totalInvested - totalRev;
    if (falta <= 0) return { family: "ventas", text: `${L("Sí: ya saliste tablas y pasaste", "Yes: you already broke even and passed it")}: ${L("ventas", "sales")} ${money(totalRev)} ${L("contra", "against")} ${money(totalInvested)} ${L("metidos en piezas", "put into pieces")} (${L("sobran", "ahead by")} ${money(-falta)}).` };
    return { family: "ventas", text: `${L("Todavía no: te faltan", "Not yet: you are short")} ${money(falta)} ${L("para recuperar lo metido", "to recover what you put in")} (${L("ventas", "sales")} ${money(totalRev)} ${L("contra", "against")} ${money(totalInvested)} ${L("metidos en piezas", "put into pieces")}).` };
  }
  // 4 · La mitad y el doble (ronda 185).
  if (/(la mitad|mitad de lo que meti|half of what i put|half of what i invested)/.test(q) && /(vend|sold|saque|recuper)/.test(q)) {
    const half = Math.round(totalInvested / 2);
    return { family: "ventas", text: `${totalRev >= half ? L("Sí", "Yes") : L("No", "No")}: ${L("ventas", "sales")} ${money(totalRev)}; ${L("la mitad de lo metido es", "half of what you put in is")} ${money(half)} (${L("metido", "put in")} ${money(totalInvested)}).` };
  }
  if (/(el doble|duplic|double)/.test(q)) {
    const np = namedPiece();
    if (np.length && (np[0].status === "sold" || np[0].wasSold)) { const p = np[0]; return { family: "ventas", text: `${p.name}: ${L("cobró", "collected")} ${money(rev(p))} ${L("contra un costo de", "against a cost of")} ${money(costT(p))}: ${rev(p) >= 2 * costT(p) && costT(p) > 0 ? L("sí dio el doble o más", "yes, it doubled or more") : L("no llegó al doble", "it did not reach double")}.` }; }
    return { family: "ventas", text: `${totalRev >= 2 * totalInvested && totalInvested > 0 ? L("Sí", "Yes") : L("No", "No")}: ${L("ventas", "sales")} ${money(totalRev)} ${L("contra el doble de lo metido", "against double what you put in")}, ${money(2 * totalInvested)}.` };
  }
  // 5 · Dimensiones: margen, ganancia y dinero metido por dimensión.
  const DIMS = [
    { re: /(marca|brand)/, key: (p) => p.brand, fam: "marcas", es: "marca", en: "brand" },
    { re: /(fuente|source)/, key: (p) => p.source, fam: "fuentes", es: "fuente", en: "source" },
    { re: /(canal|channel)/, key: (p) => p.channel, fam: "canales", es: "canal", en: "channel" },
    { re: /(talla|size)/, key: (p) => p.sizeLabel || p.usSize, fam: "tallas", es: "talla", en: "size" },
    { re: /(categoria|category)/, key: (p) => p.category, fam: "categorias", es: "categoría", en: "category" },
    { re: /(cliente|client)/, key: (p) => p.clientName, fam: "clientes", es: "cliente", en: "client" },
  ];
  const dim = DIMS.find((d) => d.re.test(q));
  const dimValue = (d) => { const vals = [...new Set(pieces.map(d.key).filter(Boolean))]; const qt = new Set(tokensOf(q)); return vals.find((v) => tokensOf(v).every((t) => qt.has(t))) ?? null; };
  if (dim && /(margen|margin|ganancia|profit|rentab)/.test(q)) {
    const groups = groupBy(sold, dim.key);
    const rows = [...groups.entries()].map(([k, arr]) => { const r = arr.reduce((a, p) => a + rev(p), 0); const known = arr.filter((p) => p.costCents > 0); const prof = known.reduce((a, p) => a + (p.saleCents - p.costCents) * p.qty, 0); const rk = known.reduce((a, p) => a + rev(p), 0); return { k, prof, pct: rk ? Math.round((prof / rk) * 100) : null, uncosted: arr.length - known.length }; }).sort((a, b) => b.prof - a.prof);
    const v = dimValue(dim);
    const pick = v ? rows.find((r) => r.k === v) : null;
    if (v) { if (!pick) return { family: dim.fam, text: `${v}: ${L("no hay ventas suyas con costo anotado para sacar su margen.", "there are no sales of it with a recorded cost to work out its margin.")}` }; return { family: dim.fam, text: `${v}: ${L("ganancia", "profit")} ${money(pick.prof)}${pick.pct != null ? `, ${L("margen", "margin")} ${pick.pct}%` : ""}${pick.uncosted ? ` (${pick.uncosted} ${L("venta sin costo anotado, fuera de la cuenta", "sale(s) with no recorded cost, left out of the count")})` : ""}.` }; }
    if (!rows.length) return { family: dim.fam, text: L("No hay ventas para repartir por esa dimensión.", "There are no sales to split by that dimension.") };
    return { family: dim.fam, text: `${L("Por", "By")} ${L(dim.es, dim.en)} (${L("ganancia", "profit")}): ${rows.map((r) => `${r.k} ${money(r.prof)}${r.pct != null ? ` (${r.pct}%)` : ""}`).join(", ")}.` };
  }
  if (/(metido|invertido|tied up|invested)/.test(q) && /(donde.*mas|en que.*mas|mas dinero|most money|mayor)/.test(q) && dim) {
    const groups = groupBy(onHand, dim.key);
    const rows = [...groups.entries()].map(([k, arr]) => ({ k, v: arr.reduce((a, p) => a + costT(p), 0) })).sort((a, b) => b.v - a.v);
    if (rows.length) return { family: "capital", text: `${L("Dinero metido por", "Money tied up by")} ${L(dim.es, dim.en)}: ${rows.map((r) => `${r.k} ${money(r.v)}`).join(", ")}.` };
  }
  if (/(donde tengo metido mas dinero|where is most of my money tied)/.test(q)) {
    const rows = onHand.filter((p) => p.costCents > 0).map((p) => ({ p, v: costT(p) })).sort((a, b) => b.v - a.v);
    if (rows.length) return { family: "capital", text: `${rows[0].p.name}: ${money(rows[0].v)} ${L("metidos", "tied up")} (${L("costo", "cost")} ${money(rows[0].p.costCents)} × ${rows[0].p.qty}).` };
  }
  // 6 · Costo de lo vendido (ronda 169).
  if (/(costo de lo vendido|cuanto me costo todo lo que vendi|cuanto me costaron.*vend|cost of (what|everything) i sold|what did everything i sold cost)/.test(q)) {
    const known = sold.filter((p) => p.costCents > 0);
    const v = known.reduce((a, p) => a + costT(p), 0);
    return { family: "ventas", text: `${L("Costo de lo vendido", "Cost of what was sold")}: ${money(v)}${sold.length - known.length ? ` (${sold.length - known.length} ${L("venta sin costo anotado, fuera de la cuenta", "sale(s) with no recorded cost, left out")})` : ""}.` };
  }
  // 7 · Ticket por venta y gasto por visita (rondas 158 y 168).
  if (/(de a cuanto sale cada venta|promedio por venta|average per sale|per sale|ticket por venta)/.test(q) && !/(plataforma|platform)/.test(q)) {
    const priced = sold.filter((p) => p.saleCents != null);
    if (!priced.length) return { family: "precios", text: L("No hay ventas con precio anotado.", "There are no sales with a recorded price.") };
    const avg = Math.round(priced.reduce((a, p) => a + rev(p), 0) / priced.length);
    return { family: "precios", text: `${L("Promedio por venta", "Average per sale")}: ${money(avg)} (${money(priced.reduce((a, p) => a + rev(p), 0))} ${L("en", "over")} ${priced.length} ${L("ventas con precio", "priced sales")}).` };
  }
  if (/(por visita|per visit|cada vez que compra|each visit)/.test(q) || (/(gasta|spend)/.test(q) && /(visita|visit)/.test(q))) {
    const groups = groupBy(sold.filter((p) => p.saleCents != null), (p) => p.clientName);
    const rows = [...groups.entries()].map(([k, arr]) => ({ k, avg: Math.round(arr.reduce((a, p) => a + rev(p), 0) / arr.length), n: arr.length })).sort((a, b) => b.avg - a.avg);
    if (!rows.length) return { family: "clientes", text: L("No hay ventas con cliente y precio anotados.", "There are no sales with both a client and a price recorded.") };
    return { family: "clientes", text: `${L("Gasto por visita", "Spend per visit")}: ${rows.map((r) => `${r.k} ${money(r.avg)} (${r.n} ${L("visitas", "visits")})`).join(", ")}.` };
  }
  // 8 · Regateo y venta al precio pedido (rondas 146 y 171).
  if (/(regate|haggl|al precio que pedia|at the asking price|paga lo que pido|pagan lo que pido|sin rebaja|no me rebaj)/.test(q) && !/(inferior|menor que|debajo|below|less than|diferencia|differ|difieren)/.test(q)) {
    const withAsk = sold.filter((p) => p.askCents > 0 && p.saleCents != null);
    if (/(al precio|at the asking|paga lo que pido|pagan lo que pido|sin rebaja)/.test(q) && !/(regate|haggl)/.test(q)) {
      const atAsk = withAsk.filter((p) => p.saleCents >= p.askCents);
      return { family: "ventas", text: `${L("Vendidas al precio pedido", "Sold at the asking price")}: ${atAsk.length} ${L("tarjetas", "cards")}${atAsk.length ? `: ${atAsk.map((p) => `${p.name} ${money(rev(p))}`).join(", ")}` : ""}.` };
    }
    const byClient = groupBy(withAsk, (p) => p.clientName);
    const rows = [...byClient.entries()].map(([k, arr]) => ({ k, d: arr.reduce((a, p) => a + (p.askCents - p.saleCents) * p.qty, 0) })).filter((r) => r.d > 0).sort((a, b) => b.d - a.d);
    const totalD = withAsk.reduce((a, p) => a + Math.max(0, (p.askCents - p.saleCents)) * p.qty, 0);
    if (/(quien|who)/.test(q)) return { family: "clientes", text: rows.length ? `${rows[0].k}: ${money(rows[0].d)} ${L("de regateo en total", "of haggling in total")}.` : L("Nadie regateó: lo vendido con precio pedido se cobró a lo pedido o más.", "Nobody haggled: what sold with an asking price collected at or above the ask.") };
    return { family: "ventas", text: `${L("Regateo total", "Total haggled off")}: ${money(totalD)}${rows.length ? ` (${rows.map((r) => `${r.k} ${money(r.d)}`).join(", ")})` : ""}.` };
  }
  // 9 · Piso de precio: cuánto puedo bajar sin perder (ronda 161).
  if (/(puedo bajar|puedes bajar|hasta donde bajo|precio minimo|lo menos que.*vend|minimum price|lowest price|how low can|how low do)/.test(q)) {
    const np = namedPiece();
    const pool = np.length ? np : onHand.filter((p) => p.askCents > 0);
    if (!pool.length) return { family: "precios", text: L("Nómbrame la pieza o anota su precio pedido y te digo su piso.", "Name the piece or record its asking price and I will tell you its floor.") };
    return { family: "precios", text: pool.map((p) => p.askCents > 0 ? `${p.name}: ${L("puedes bajar", "you can go down")} ${money(p.askCents - p.costCents)} ${L("por unidad, hasta su costo de", "per unit, down to its cost of")} ${money(p.costCents)} ${L("sin perder", "without losing")}.` : `${p.name}: ${L("sin precio pedido anotado; su piso sin perder es su costo,", "no asking price recorded; its no-loss floor is its cost,")} ${money(p.costCents)}.`).join(" ") };
  }
  // 10 · Última unidad (ronda 159).
  if (/(una sola|me queda una|queda una sola|single one|last one|se me esta acabando|se esta acabando|running out)/.test(q) && /(queda|tengo|have|left)/.test(q)) {
    const rows = onHand.filter((p) => p.qty === 1);
    return { family: "existencias", text: `${L("Con una sola unidad", "With a single unit left")}: ${rows.length} ${L("tarjetas", "cards")}${rows.length ? `: ${rows.map((p) => p.name).join(", ")}` : ""}.` };
  }
  // 11 · Sin lugar (ronda 177).
  if (/(sin lugar asignado|sin asignar|unassigned|no place assigned|dinero.*sin lugar|sin sitio)/.test(q)) {
    const rows = pieces.filter((p) => !p.place);
    const moneyIn = rows.filter((p) => p.status === "available" || p.status === "incoming").reduce((a, p) => a + costT(p), 0);
    return { family: "existencias", text: `${L("Sin lugar asignado", "With no place assigned")}: ${rows.length} ${L("tarjetas", "cards")}, ${money(moneyIn)} ${L("metidos en las que están en mano o en camino", "tied up in those on hand or incoming")}${rows.length ? `: ${rows.map((p) => p.name).join(", ")}` : ""}.` };
  }
  // 12 · Día de la semana (ronda 151).
  if (/(dia de la semana|day of the week|que dias vendo|which days do i sell)/.test(q)) {
    const names = es ? ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"] : ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const byDay = new Map();
    for (const p of sold) { if (!p.soldOn) continue; const dow = (new Date(parseDay(p.soldOn)).getUTCDay() + 6) % 7; const cur = byDay.get(dow) ?? { rev: 0, n: 0 }; cur.rev += rev(p); cur.n += 1; byDay.set(dow, cur); }
    if (!byDay.size) return { family: "ventas", text: L("No hay ventas con fecha anotada.", "There are no sales with a recorded date.") };
    const rows = [...byDay.entries()].sort((a, b) => b[1].rev - a[1].rev);
    return { family: "ventas", text: `${L("Por día de la semana", "By day of the week")}: ${rows.map(([d, v]) => `${names[d]} ${money(v.rev)} (${v.n})`).join(", ")}. ${L("El que más vende", "The top day")}: ${names[rows[0][0]]}.` };
  }
  // 13 · Clientes: el que dejó de comprar y los de una sola vez.
  if (/(dejo de comprar|dejaron de comprar|stopped buying|has not bought|no ha vuelto a comprar)/.test(q)) {
    const groups = groupBy(sold, (p) => p.clientName);
    const rows = [...groups.entries()].map(([k, arr]) => ({ k, last: arr.map((p) => p.soldOn).filter(Boolean).sort().pop() ?? null })).filter((r) => r.last).sort((a, b) => (a.last < b.last ? -1 : 1));
    if (!rows.length) return { family: "clientes", text: L("No hay ventas con cliente y fecha anotados.", "There are no sales with both a client and a date recorded.") };
    return { family: "clientes", text: `${rows[0].k}: ${L("su última compra fue el", "their last purchase was on")} ${longDay(rows[0].last, lang)}; ${L("es el cliente que más lleva sin comprar", "that is the client who has gone longest without buying")}.` };
  }
  if (/(una sola vez|una vez nada mas|only once|single purchase)/.test(q) && /(cliente|client)/.test(q)) {
    const groups = groupBy(sold, (p) => p.clientName);
    const rows = [...groups.entries()].filter(([, arr]) => arr.length === 1).map(([k]) => k);
    return { family: "clientes", text: `${L("Clientes de una sola vez", "One-time clients")}: ${rows.length}${rows.length ? `: ${rows.join(", ")}` : ""}.` };
  }
  // 14 · Lo primero y lo último de cada cliente (rondas 187 y 188).
  if (/(lo primero que le vendi a|lo ultimo que le vendi a|first (thing )?(i )?sold (to|.*to)|last (thing )?(i )?sold (to|.*to)|primera compra de|ultima compra de)/.test(q)) {
    const groups = groupBy(sold, (p) => p.clientName);
    const qt = new Set(tokensOf(q));
    const hit = [...groups.entries()].find(([k]) => tokensOf(k).some((t) => qt.has(t)));
    if (!hit) return null;
    const arr = hit[1].filter((p) => p.soldOn).sort((a, b) => (a.soldOn < b.soldOn ? -1 : 1));
    if (!arr.length) return { family: "clientes", text: `${hit[0]}: ${L("sus ventas no traen fecha anotada.", "their sales carry no recorded date.")}` };
    const p = /(primero|primera|first)/.test(q) ? arr[0] : arr[arr.length - 1];
    return { family: "clientes", text: `${hit[0]}: ${p.name}, ${money(rev(p))}, ${L("el", "on")} ${longDay(p.soldOn, lang)}.` };
  }
  // 15 · El orden de cada venta en la serie de su pieza (ronda 214).
  const ordM = q.match(/(primera|segunda|tercera|cuarta|first|second|third|fourth)/);
  if (ordM && /(venta|sale|vend)/.test(q) && /(de su pieza|de su tarjeta|del [a-z]|de la [a-z]|fueron|compro la|compro el|bought the|sale of|venta de|segunda de|primera de)/.test(q) && !/(registrad|recorded|ever|de todas|marca|brand|categoria|category)/.test(q)) {
    const n = { primera: 1, first: 1, segunda: 2, second: 2, tercera: 3, third: 3, cuarta: 4, fourth: 4 }[ordM[1]];
    const groups = groupBy(sold.filter((p) => p.soldOn), (p) => tokensOf(p.name).join(" "));
    const qt = new Set(tokensOf(q));
    const entries = [...groups.entries()].map(([k, arr]) => ({ k, arr: arr.sort((a, b) => (a.soldOn < b.soldOn ? -1 : 1)), name: arr[0].name })).filter((e) => e.arr.length >= n);
    const namedE = entries.find((e) => tokensOf(e.name).every((t) => qt.has(t)));
    const show = (e) => { const p = e.arr[n - 1]; return `${e.name}: ${longDay(p.soldOn, lang)}${p.clientName ? `, ${p.clientName}` : ""}, ${money(rev(p))}`; };
    if (namedE) return { family: "ventas", text: `${L("La venta número", "Sale number")} ${n} ${L("de", "of")} ${show(namedE)}.` };
    if (entries.length) return { family: "ventas", text: `${L("Ventas que son la número", "Sales that are number")} ${n} ${L("de su pieza", "of their piece")}: ${entries.map(show).join("; ")}.` };
    return { family: "ventas", text: L("Ninguna pieza tiene tantas ventas repetidas en sus tarjetas.", "No piece has that many repeated sales on its cards.") };
  }
  // 16 · Compras: la mayor y la última (rondas 160 y 170).
  if (/(compra mas grande|compra mayor|biggest purchase|largest purchase|mas caro.*compre|most expensive.*bought)/.test(q)) {
    const rows = pieces.filter((p) => p.costCents > 0).map((p) => ({ p, v: costT(p) })).sort((a, b) => b.v - a.v);
    if (rows.length) return { family: "capital", text: `${rows[0].p.name}: ${money(rows[0].v)} (${money(rows[0].p.costCents)} × ${rows[0].p.qty}).` };
  }
  if (/(ultimo que compre|ultima compra|last (thing )?(i )?bought|latest purchase)/.test(q)) {
    const rows = pieces.filter((p) => p.receivedOn).sort((a, b) => (a.receivedOn < b.receivedOn ? 1 : -1));
    if (rows.length) { const p = rows[0]; return { family: "existencias", text: `${p.name}: ${L("llegó el", "arrived on")} ${longDay(p.receivedOn, lang)}, ${L("costo", "cost")} ${money(p.costCents)}.` }; }
  }
  // 17 · Ganancia que viene a precio pedido (rondas 149 y 150).
  if (/(si vendo todo|vendo todo a lo que pido|cuanto junto si vendo|voy a ganar|ganaria si|ganare si|would i make if|will i earn if|sell everything at)/.test(q)) {
    const priced = onHand.filter((p) => p.askCents > 0);
    const askSum = priced.reduce((a, p) => a + p.askCents * p.qty, 0);
    const prof = priced.reduce((a, p) => a + (p.askCents - p.costCents) * p.qty, 0);
    const noAsk = onHand.filter((p) => !(p.askCents > 0));
    return { family: "ganancia", text: `${L("Si vendes todo a lo que pides", "If you sell everything at your asking prices")}: ${L("juntas", "you take in")} ${money(askSum)}, ${L("ganancia", "profit")} ${money(prof)}${noAsk.length ? ` (${noAsk.length} ${L("tarjetas sin precio pedido quedan fuera", "cards with no asking price stay out")}: ${noAsk.map((p) => p.name).join(", ")})` : ""}.` };
  }
  // 18 · La talla agotada (ronda 182).
  if (/(talla.*(acabo|agotad)|out of.*size|no me queda.*talla|size.*sold out)/.test(q)) {
    const soldSizes = new Set(sold.map((p) => p.sizeLabel || p.usSize).filter(Boolean));
    const handSizes = new Set(onHand.map((p) => p.sizeLabel || p.usSize).filter(Boolean));
    const gone = [...soldSizes].filter((s) => !handSizes.has(s));
    return { family: "tallas", text: `${L("Tallas agotadas en mano", "Sizes sold out on hand")}: ${gone.length ? gone.join(", ") : L("ninguna; toda talla vendida sigue en mano", "none; every size sold is still on hand")}.` };
  }
  // 19 · Ventas incompletas (ronda 201).
  if (/(incomplet)/.test(q) && /(venta|sale|vend)/.test(q)) {
    const rows = sold.map((p) => { const miss = []; if (p.saleCents == null) miss.push(L("precio de venta", "sale price")); if (!p.clientName) miss.push(L("cliente", "client")); if (!p.channel) miss.push(L("canal", "channel")); if (!p.soldOn) miss.push(L("fecha de venta", "sale date")); if (!(p.costCents > 0)) miss.push(L("costo", "cost")); return { p, miss }; }).filter((r) => r.miss.length);
    return { family: "ventas", text: `${L("Ventas incompletas", "Incomplete sales")}: ${rows.length}${rows.length ? `: ${rows.map((r) => `${r.p.name} (${L("sin", "no")} ${r.miss.join(`, ${L("sin", "no")} `)})`).join("; ")}` : ""}.` };
  }
  // 20 · Lo nunca vendido (clase 15, la exclusión al derecho).
  if (/(nunca vendi|nunca se vendio|never sold|nunca ha vendido)/.test(q) && !/(archiv|archived|nota|note|dice|say)/.test(q)) {
    const np = namedPiece();
    if (np.length) { const p = np[0]; const was = p.status === "sold" || p.wasSold; return { family: "ventas", text: `${p.name}: ${was ? L("sí se vendió alguna vez", "yes, it did sell at some point") : L("nunca se ha vendido", "it has never sold")}.` }; }
    const rows = pieces.filter((p) => !(p.status === "sold" || p.wasSold));
    return { family: "ventas", text: `${L("Nunca vendidas", "Never sold")}: ${rows.length} ${L("tarjetas", "cards")}${rows.length ? `: ${rows.map((p) => p.name).join(", ")}` : ""}.` };
  }
  return null;
}
function answerLogicRaw({ pieces, ads, state, texts, docs, question, lang, today: todayRaw }) {
    const readers = { parseLooseText };
    const today = typeof todayRaw === "string" ? todayRaw : isoOf(todayRaw.getTime());
    // La frase entra por su forma humana: primero manda la
    // corrección dentro de la frase (clase J del ejército) y luego
    // el error de dedo se pliega contra el vocabulario (clase O).
    const q = fixTypos(applyCorrection(fold(question)), pieces);
    // (a) Puerta de estado visible (L17): solo lee el estado
    // guardado, nunca secretos.
    // (a0) EL ESPEJO · El Asesor sobre sí mismo (Bloque 1 del
    // territorio del espejo y la persona): corre antes del estado
    // visible, de la guardia y de las puertas del piso, por la
    // razón asentada en su propia puerta: sus marcos son de
    // autorreferencia y más estrechos que los del estado (su
    // «contéstame en inglés» nombra dónde vive el ajuste, no solo
    // el idioma puesto).
    const mirror = mirrorDoor(q, lang);
    if (mirror) return mirror;
    // (a0b) LA PERSONA · Quien pregunta (Bloque 2 del mismo
    // territorio): tras el espejo y antes del estado, por la
    // misma razón de autorreferencia.
    const person = personDoor(q, lang);
    if (person) return person;
    // (a0c) EL ESPACIO SOCIAL (Bloque 3 del mismo territorio):
    // solo formas sociales puras; lo mezclado con el piso cae a
    // las puertas del piso.
    const social = socialDoor(q, lang);
    if (social) return social;
    if (state) {
      // (a18) L18 · Copias, restauración y muestra: sus marcos
      // son más estrechos que los del estado general.
      const backupDoor = l18Door(state, q, lang);
      if (backupDoor) return backupDoor;
      const stateDoor = l17Door(state, q, lang);
      if (stateDoor) return stateDoor;
    }
    // (a1) Guardia de abstención del motor lógico: las dos caras del
    // problema quedan nombradas en el acta. Causas, futuro, borrados,
    // datos ajenos y acciones no son familias del piso (unknown);
    // tarifas, mercado, condición y fecha de publicación son la
    // frontera conocida. La guardia es general, nunca por pregunta.
    const abst = abstentionGuard(q, lang, pieces);
    if (abst) return abst;
    // (a14) L14 · Los lectores de texto: solo existe cuando la
    // pregunta llega con los textos del piso lector.
    if (texts && readers.parseLooseText) {
      const readerDoor = l14Door(texts, readers.parseLooseText, q, lang);
      if (readerDoor) return readerDoor;
    }
    // (a15) L15 · Importación y bandeja: la lectura de las
    // listas guardadas y las reglas de la bandeja.
    if (docs) {
      const trayDoor = l15Door(docs, q, lang);
      if (trayDoor) return trayDoor;
    }
    // (a16) L16 · Exportación y documentos.
    const docDoor = l16Door(pieces, ads, q, lang);
    if (docDoor) return docDoor;
    // (a19) L19 · Reglas del programa y dónde vive cada cosa.
    const ruleDoor = l19Door(q, lang);
    if (ruleDoor) return ruleDoor;
    // (a20) L20 · Frontera lógica y acciones: la frontera
    // misma, preguntada, es capacidades.
    const frontierDoor = l20Door(q, lang);
    if (frontierDoor) return frontierDoor;
    // (a21) L21 · Lecturas derivadas (cura 2026-12-12): la cuenta
    // que la casa guardaba en dos términos y nunca hacía. Va antes
    // de las puertas de reparto y dinero porque sus marcos nombran
    // la cuenta exacta («margen por marca», «costo por día») que
    // esas puertas contestaban con otra medida.
    const derived = derivedDoor(pieces, ads, q, lang, today);
    if (derived) return derived;
    // (a10) L10 · Anuncios: el registro de anuncios manda sobre
    // cualquier marco que lo nombre de pasada.
    const adsDoor = l10Door(pieces, ads, q, lang);
    if (adsDoor) return adsDoor;
    // (a11) L11 · Fuentes, canales, clientes y lugares.
    const dimDoor = l11Door(pieces, q, lang);
    if (dimDoor) return dimDoor;
    // (a12) L12 · Tallas y categorías.
    const sizeDoor = l12Door(pieces, q, lang);
    if (sizeDoor) return sizeDoor;
    // (a13) L13 · Texto guardado y búsqueda.
    const textDoor = l13Door(pieces, q, lang);
    if (textDoor) return textDoor;
    // (a5) L05 · Distribuciones y rankings: va antes de la tarjeta
    // porque un marco de reparto o de porcentaje nombra campos
    // («marca», «categoría») sin preguntar por una tarjeta.
    const distDoor = l05Door(pieces, ads, q, lang);
    if (distDoor) return distDoor;
    // (a6) L06 · Comparaciones y cambios.
    const cmpDoor = l06Door(pieces, ads, q, lang, today);
    if (cmpDoor) return cmpDoor;
    // (a7) L07 · Historial y estados pasados.
    const histDoor = l07Door(pieces, q, lang);
    if (histDoor) return histDoor;
    // (a8) L08 · El dinero.
    const moneyDoor = l08Door(pieces, ads, q, lang);
    if (moneyDoor) return moneyDoor;
    // (a9) L09 · Lo que no se mueve y la rotación.
    const moveDoor = l09Door(pieces, q, lang, today);
    if (moveDoor) return moveDoor;
    // (a15) L02 · Una pieza, campo por campo. (Su puerta nació
    // esperando la fecha como objeto Date; las demás puertas de
    // esta campaña trabajan con la cadena ISO ya normalizada.)
    const cardDoor = l02Door(pieces, q, lang, todayRaw);
    if (cardDoor) return cardDoor;
    // (a4) L04 · Tiempo de las piezas, bajo la Regla de tiempo: va
    // antes del censo y de los conjuntos porque una ventana
    // relativa es más específica que un marco de censo o un
    // filtro («¿qué se vendió ayer?» es una ventana). Los meses
    // nombrados no disparan esta puerta.
    const timeDoor = l04Door(pieces, q, lang, today);
    if (timeDoor) return timeDoor;
    // (a2) L01 · Inventario del piso: el censo del conjunto, contado
    // desde las tarjetas por su estado guardado. Solo oye marcos de
    // censo (clases, estados, faltantes, extremos del piso); lo demás
    // sigue a las familias.
    const censusDoor = l01Door(pieces, ads, q, lang);
    // La puerta del censo habla con el nombre de familia de la casa
    // (existencias), no con el código del territorio: corrección
    // general tras el cierre de L01, asentada en el acta de cierre.
    if (censusDoor) return { ...censusDoor, family: "existencias" };
    // (a3) L03 · Conjuntos y filtros de piezas.
    const setDoor = l03Door(pieces, q, lang);
    if (setDoor) return setDoor;
    // Una referencia demostrativa («las de…», «el de…», «ese») con
    // un marco de campo y ninguna tarjeta resuelta pide el nombre:
    // es la aclaración honesta de la casa, no un silencio
    // (cacería del ejército, clase P).
    if (/(las de|el de|la de|los de|ese |esa |aquel|aquella|the one)/.test(q) && /(cuanto|cuesta|cuestan|costo|saque|cobre|precio|how much|cost|price)/.test(q)) {
      return { family: "unknown", text: lang === "es" ? "¿De qué pieza? Nómbrala como está en su tarjeta y te digo su costo, su llegada o su venta." : "Which piece? Name it as it is on its card and I will tell you its cost, its arrival or its sale." };
    }
    // (b) El piso lo responde el motor de familias de la 1.15.0,
    // con la frase ya corregida y plegada, como la leyeron las
    // puertas de esta casa.
    const a = askInventory(pieces, ads, q, { lang, today: todayRaw });
    return { family: a.family, text: a.text, pieceIds: a.pieceIds, desk: a.desk };
    // (c) Lo que no cabe cae en la frontera general de ask.ts
    //     (familias frontera / unknown), sin inventar respuesta.
}

// PROTECT_WORDS (cura del ejército, 2026-12-05): el vocabulario
// propio del motor, cosechado de sus literales (las palabras con
// las que escucha y con las que contesta). Una palabra de esta
// lista NUNCA se «corrige»: el corrector de errores de dedo solo
// puede tocar palabras que la casa no conoce de ninguna manera.
// Nace de la clase probada en la regresión: «tema» se reescribía
// como «temu», «bought» como «brought», «least» como «last»,
// «list» como «last», «date» como «dame», «seis» como «sells».
const PROTECT_WORDS = new Set([
"about","abre","abril","abs","acciones","accounts","aclaro","acomodar","across","actions","actual","addmonths","book","books",
"ads","adson","advisor","again","against","ago","agosto","ahora","ajuste","ajustes","alcance","alcanzan",
"algo","alguna","all","alla","already","amt","and","ano","anota","anotada","anotadas","anotado",
"another","answer","answered","antepasada","anterior","anteriores","antes","antier","antigua","anuncio","anuncios","any",
"anything","apagado","apagados","aparece","apart","aparte","app","appears","april","aqui","arch","archivada",
"archivadas","archivado","archived","archivo","are","arr","arrival","arrivals","arrive","arrived","asentada","asesor",
"ask","askcents","asked","asking","asksum","audio","august","aunque","automatic","automatically","automaticamente","automatico",
"available","average","ayer","back","backup","backups","baja","band","bandeja","barata","barato","bare",
"barem","bareus","base","batch","been","before","began","belt","bend","best","between","bits",
"boolean","boot","borra","borrado","borran","both","boton","bought","brand","bring","brings","brought",
"buena","bueno","button","buy","buying","buyrebatecents","buys","caben","cada","cae","calculo","calle",
"cambiar","came","camino","can","canal","canales","cands","cannot","cantidad","cap","capacidades","capital",
"capitulo","capitulos","car","cara","card","cards","cardw","cargar","caro","carries","carro","carry",
"casa","cat","categoria","category","catname","causas","causes","center","centro","cerrar","change","channel",
"channels","chans","chapter","chapters","charge","charged","chat","checkpoint","checkpointcap","checkpoints","choose","chosen",
"cifra","cifras","cinco","clarify","clase","class","clicks","clics","client","cliente","clientes","clientname",
"clients","closed","cobradas","cobrado","cobrar","cobraron","cobre","cobro","collected","come","comenzo","comienzos",
"committed","como","comparaciones","completa","complete","completes","completo","componen","composed","compra","comprando","compraron",
"compre","compro","comprometido","computation","con","condicion","condition","confirm","confirmas","conjunto","conjuntos","contar",
"content","conteo","contesta","contra","control","conversion","copias","corresponde","corriendo","cosa","cosas","cost",
"costcents","costed","costo","costos","costs","costura","count","counted","counts","countunits","covered","crean",
"createdat","crecimiento","cual","cuales","cuando","cuanta","cuantas","cuanto","cuantos","cuarta","cuatro","cuenta",
"cuentas","cuesta","cuestan","cumple","cuotas","cur","current","cut","cuts","dados","dame","dark",
"data","date","dated","dates","dato","datos","datum","day","daym","days","daysbetween","debts",
"december","decir","declarada","declared","deja","dejan","dejaron","dejo","del","delete","deleted","deletions",
"delivery","deliverycents","demas","demonstrate","demostrarse","dentro","deriva","derivada","derived","descuento","desde","despues",
"destinatario","detailed","detallada","detecta","detects","deudas","devolucion","dia","dias","dice","dicen","diciembre",
"did","diferencia","difference","diga","digo","dijo","dime","dimensiones","dimname","dinero","discount","disponible",
"disponibles","distinctnames","distribuciones","document","documento","documentos","documents","does","donde","done","dos","doubtful",
"dudoso","duplicados","duplicarla","duplicates","duplicating","each","earlier","earliest","early","earned","efectivo","effective",
"elegido","eliges","ella","empate","empezo","empty","emptyweek","encendido","encendidos","end","endedon","enero",
"english","entra","entran","entrar","entre","entro","envio","envios","enword","era","error","errpart",
"esa","ese","eso","espanol","espera","esta","estadisticas","estado","estados","estan","estas","este",
"esto","estoy","esword","etiqueta","events","every","everything","exactly","exist","existe","existencia","existencias",
"export","exportacion","extra","failed","falls","falta","faltan","faltante","familia","family","faster","fastest",
"favor","febrero","february","fecha","fechas","fees","field","figure","figures","fila","filas","file",
"filed","files","filing","filter","fin","finales","first","fisicamente","fit","five","flagged","flipping",
"floor","fmt","fmtad","fold","folds","follow","follows","for","foto","fotos","four","fourth",
"from","frontera","frontier","fuente","fuentes","fuera","fueron","funciono","futura","future","futuro","ganancia",
"ganancias","ganando","ganaste","gane","gano","gastados","generan","generar","generated","generating","get","gift",
"gifted","gifts","given","got","gracias","grande","growth","guarda","guardada","guardadas","guardado","guardarse",
"guarde","guardo","hace","hacen","hacia","han","hand","handscope","happen","happened","has","hasta",
"hat","have","hay","head","hechos","heldcard","here","historial","hit","hitu","hizo","hoja",
"hold","home","honestidad","honestly","horas","hours","house","how","hoy","idioma","import","importacion",
"imprime","inc","incoming","ingles","ingreso","inicio","inperson","inside","instalacion","installation","instead","internet",
"interruptor","invent","inventado","inventar","inventario","invented","invento","inventory","its","itself","january","join",
"julio","july","june","junio","keeps","kept","keptn","keys","kin","kind","know","label",
"labs","land","lands","lang","language","las","last","late","latest","lavg","leaders","lector",
"lectores","lectura","lecturas","lee","leer","left","length","lenta","lets","like","line","linea",
"lines","list","lista","listas","listing","lists","live","lives","llamadas","llegada","llegadas","llegado",
"llegara","llegaron","llego","lleva","llevan","llevar","llevaron","llevo","load","longday","longer","looked",
"loose","los","lote","lowers","lugar","made","make","makes","manana","mano","manually","many",
"map","marca","marcada","marcas","march","margen","margin","mark","market","marzo","mas","matches",
"math","may","mayo","mayor","measure","measures","mediados","mejor","member","menor","menos","mercado",
"mes","meses","metricas","metrics","mid","mientras","mine","minus","mire","misma","mismas","mismo",
"mismos","miss","missing","mname","model","modelo","money","moneypart","month","monthname","months","more",
"most","move","mover","moves","much","mucha","mucho","muchos","muestra","mueve","multiplican","multiply",
"nada","nadie","name","namea","nameb","named","namedcp","namedmonth","names","necesita","need","needs",
"neither","never","new","nfd","ningun","ninguna","nofoto","nombra","nombrala","nombre","nombro","none",
"noprice","nor","nosemueve","not","nota","note","noted","notes","nothing","november","noviembre","now",
"nueva","nuevo","null","number","numbers","numeros","nunca","object","october","octubre","off","oldest",
"once","one","onfloor","onfloorunits","onhand","online","only","opens","operative","operativo","origin","oscuro",
"other","otra","otras","otro","otros","out","outside","over","own","padstart","pago","pairs",
"palabra","para","part","parts","pasa","pasada","pasado","pasados","pasara","pasaron","paso","passed",
"paste","pasted","payment","pct","pdf","pedia","pedido","pegadas","pegado","pendientes","pending","people",
"peor","per","perdon","period","periodo","periodos","periods","permite","pero","person","persona","personas",
"peso","photo","photos","phrase","physically","pick","pide","piden","piece","piecenamed","pieces","pieza",
"piezas","piso","place","plantilla","plataforma","plataformas","platform","pliegue","pliegues","plus","poco","pocos",
"podria","point","poner","pool","por","porque","precio","precios","preguntan","preguntas","prep","present",
"presente","price","priced","prices","primer","primera","principios","prints","problem","problema","procedencia","product",
"profit","profitable","profitbase","profitmode","program","programa","promedio","promesa","promise","propio","proposals","propuestas",
"prosa","prose","proves","prueba","publicacion","publication","puede","pueden","puedo","puesto","punto","puntos",
"purchase","qty","quantity","que","queda","quedan","quedaron","quedo","questions","quien","quienes","quieres",
"quiero","rapida","rapido","reach","reached","reaches","read","reader","reading","readings","reads","rebaja",
"rebate","receivable","received","receivedon","reciente","recipient","recomprar","record","recorded","records","reduce","reembolso",
"reembolsos","reemplaza","refunds","regalado","regalando","regalo","registra","registrada","registradas","registro","registros","regla",
"reglas","release","remain","rentable","repeated","repeats","repetidos","repite","replace","replacement","replaces","report",
"reporte","reposicion","reps","responder","respondo","respuesta","restauracion","restaurar","restore","restoring","resumen","return",
"returned","rev","revenue","review","reviewed","revisan","revision","roi","rotacion","round","row","rows",
"rule","rules","run","running","saber","saca","sacaron","saco","sale","salecents","salen","sales",
"salida","salieron","salio","same","sample","saque","saved","say","says","seam","seccion","secciones",
"second","secret","secreto","secretos","secrets","section","sections","see","segunda","sell","seller","selling",
"sells","semana","semanas","separadas","separate","september","septiembre","set","settings","settled","shares","shown",
"shows","sido","siempre","sigue","siguen","sin","since","sincroniza","sincronizacion","single","sistemas","sits",
"size","sizelabel","sizename","sizes","sizeset","sizesystem","sizetext","sku","skus","slice","slowest","sneaker",
"sobre","sobreviven","sola","sold","soldcard","soldcards","soldon","soldset","soldunits","solo","some","somos",
"son","sorted","source","sources","spanish","spent","spentcents","spreadsheet","startedon","state","statistics","status",
"statuses","statusword","stays","still","stock","stockunits","stored","street","string","subcategoria","subcategory","subscription",
"such","suelta","suelto","sum","suma","suman","summary","sumsale","sup","survive","sus","suscripcion",
"switch","sync","syncs","systems","take","tal","talla","tallas","tambien","tampoco","tardo","target",
"tarifas","tarjeta","tarjetas","tell","tema","template","tengo","tercera","term","text","texto","than",
"that","the","their","them","theme","themename","then","there","these","they","third","this",
"those","three","through","ticket","tie","tiempo","tiene","tienen","tienes","time","timed","times",
"toda","todas","todavia","today","todayiso","todo","tofixed","tolowercase","tomorrow","took","top","tope",
"total","totales","totals","totalu","trae","traen","trajeron","trajo","tray","tres","tron","tus",
"tuyas","ultima","ultimos","una","uncosted","undated","unica","unidad","unidades","unit","units","unitssold",
"unknown","uno","unpriced","unsold","unsoldu","unsoldunits","until","use","usm","uss","ussize","usted",
"vacio","val","vale","valen","values","veces","vende","venden","vender","vendera","venderse","vendes",
"vendi","vendida","vendidas","vendido","vendidos","vendiendo","vendieron","vendio","vendiste","vendo","venir","venta",
"ventana","ventas","ventory","verlo","version","vez","vieja","viejo","viene","vienen","views","visible",
"vistas","vive","viven","voy","vuelta","vuelve","wallet","was","wassold","wassoldset","watch","wavg",
"week","weekend","went","were","what","when","where","whether","which","who","whole","why",
"will","win","window","winlabel","wins","with","withfield","withn","wname","word","words","work",
"worked","worksheet","worth","xlsx","year","yes","yesterday","you","your","yours",
]);

/**
 * La puerta del Asesor: el motor lógico entero sobre el piso, con el
 * estado visible cuando la casa lo pasa. La respuesta lleva siempre
 * sus pieceIds (vacíos cuando la puerta no nombra tarjetas) y su
 * destino en Estadísticas cuando la familia lo tiene.
 */
export function answerLogic(input: LogicInput): LogicAnswer {
  const a = answerLogicRaw({
    pieces: input.pieces,
    ads: input.ads,
    state: input.state ?? null,
    texts: input.texts ?? null,
    docs: input.docs ?? null,
    question: input.question,
    lang: input.lang,
    today: input.today ?? new Date(),
  });
  return {
    family: a.family,
    text: a.text,
    pieceIds: a.pieceIds ?? [],
    desk: a.desk ?? DESK_FOR_LOGIC[a.family],
  };
}
