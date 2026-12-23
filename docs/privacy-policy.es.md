# Política de privacidad de Dressing Room

[English](privacy-policy.md)

Última actualización: 14 de diciembre de 2026

Dressing Room es una app de clóset digital: fotografías tu ropa y la app te sugiere outfits,
califica los outfits que armas y lleva la cuenta de lo que usas. Esta página explica qué datos
recoge la app, dónde se guardan, quién los procesa y cómo puedes exportarlos o eliminarlos. Las
preguntas van a [hello.aabv21@gmail.com](mailto:hello.aabv21@gmail.com).

## Qué datos recoge la app

- **Tu cuenta.** Tu correo electrónico y una contraseña, que Supabase Auth guarda solo como hash.
  Si entras con Apple o con Google, la app recibe el token de identidad que ese servicio emite para
  ti (con tu correo, o la dirección privada de reenvío de Apple si elegiste ocultarlo). Con Iniciar
  sesión con Apple, el servidor guarda además un token de actualización, que se usa solo para
  revocar el acceso de la app cuando eliminas tu cuenta. En Android, Iniciar sesión con Apple abre la
  página de Apple en una pestaña del navegador: inicias sesión ahí, con Apple, y la app nunca ve tu
  contraseña de Apple. En lugar de un token de identidad, la app recibe entonces por un momento los
  tokens de acceso y de actualización de Apple, que guarda en su sesión hasta que esta se renueva, y
  envía el token de actualización al servidor, que lo guarda como se indica arriba.
- **Tu perfil.** El tipo de ropa que usas (femenina, masculina o de todo un poco) y, solo si los
  indicas: tu tipo de cuerpo, tu estatura, tus medidas de pecho, cintura y cadera, tus tallas de ropa
  y de calzado, tu rango de edad, los estilos y ocasiones que te gustan, tu ciudad, tu idioma y la
  temporada de tu paleta de colores (más abajo). Tu peso nunca se pide.
- **Tu ciudad.** Puedes escribirla, o dejar que la app lea tu ubicación una vez para encontrarla. La
  app pide acceso a la ubicación solo mientras la usas, y guarda el nombre de la ciudad y sus
  coordenadas redondeadas a dos decimales (alrededor de 1 km), nunca tu posición exacta. El propio
  sistema de tu teléfono convierte la ubicación en el nombre de la ciudad.
- **Tu zona horaria.** El nombre de la zona que tiene tu teléfono, como "America/Bogota", que se actualiza
  cuando cambia. La app la usa solo para saber qué día es para ti cuando lavas una prenda, y así llevar bien
  la cuenta de la lavandería en cualquier país. No sale de tu ubicación ni se envía a los servicios de IA.
- **Fotos de tu ropa.** Antes de que una foto salga de tu teléfono, la app le quita el fondo en el
  propio dispositivo (cuando el teléfono lo permite) y la reduce a un máximo de 784 píxeles, más una
  miniatura de 256 píxeles. Solo se suben esas dos versiones. La app no guarda nada en tu galería ni
  lee de ella más que las fotos que eliges.
- **Fotos de outfits en tu diario.** Solo si agregas una a la entrada de un día, con la cámara o desde
  tu galería: una foto tuya con ese outfit, reducida en tu teléfono a un máximo de 1280 píxeles, más una
  miniatura de 256 píxeles. Se guarda como las fotos de tus prendas, en la misma área privada que solo
  tu cuenta puede abrir, y se borra cuando la quitas, cuando borras esa entrada o junto con tu cuenta.
  Nunca se envía a los servicios de IA.
- **Fotos de "¿Lo compro?".** Una foto o captura de una prenda que piensas comprar se prepara igual
  en tu teléfono y se envía a Anthropic para analizarla; luego se compara con tu clóset. Ni la app
  ni su servidor guardan la foto ni la respuesta, salvo que la guardes en tu lista de deseos o toques
  "Agregar a mi clóset", que sube la foto como la de cualquier prenda; Anthropic trata la foto según sus
  propias reglas de conservación (ver "Cuánto tiempo se guardan").
- **"Varias de una sola foto".** Una foto en el espejo o de un look puede mostrarte a ti además de tu
  ropa. Una copia de máximo 1024 píxeles se envía a Anthropic para encontrar las prendas y no se guarda,
  ni en la app ni en su servidor: las copias que hace el teléfono mientras trabajas se borran al terminar;
  solo se guardan las prendas que conservas, cada una recortada de la foto y guardada como cualquier foto
  de prenda. Anthropic trata la foto según sus propias reglas de
  conservación (ver "Cuánto tiempo se guardan").
- **Tu paleta de colores, solo si respondes su cuestionario.** Cinco preguntas sobre tus colores dan una de
  12 paletas de temporada, como "otoño cálido". Solo esa temporada se guarda, en tu perfil; tus respuestas
  no. Si empiezas con una selfie, la foto se toma con la cámara frontal, se lee en tu teléfono para sugerir
  respuestas que luego revisas, y se borra apenas se lee (si la app se cierra antes, la próxima vez que la
  abras con tu sesión iniciada): nunca sale de tu teléfono, ni la app ni su servidor
  la guardan, y no se envía a ningún servicio. Cuando tienes una temporada, se envía a Anthropic como texto
  (en inglés, como "warm autumn, which favors warm, muted, earthy colors") con tus mensajes a tu estilista,
  con las solicitudes de "Para ti" y cuando funciona la calificación de respaldo. Puedes borrarla en Perfil →
  Paleta de colores.
- **Tu lista de deseos, solo lo que guardas.** De cada prenda revisada que guardas: su foto (sin fondo,
  como la de una prenda), los atributos que reconoció la revisión, su resultado (el veredicto, cuáles de tus
  prendas se parecen, cuántos outfits nuevos abre y cuándo se revisó) y, solo si los escribes, su precio, su
  marca y una nota. "Revisar de nuevo" compara esos atributos con tu clóset en el propio servidor de la app;
  nada se envía a los servicios de IA. Una prenda de la lista y su foto se borran cuando la quitas, o cuando
  tocas "La compré", que la convierte en una prenda de tu clóset.
- **Anuncios de reventa.** Cuando tocas "Escribir el anuncio" en "Véndela", la categoría, los colores, el
  estampado, el material, el corte, las temporadas y la formalidad de la prenda, y el idioma de la app, se
  envían a Anthropic para escribir un título y dos frases. No se envían su foto, marca, talla, notas ni
  precio. Ni la app ni su servidor guardan el anuncio; Anthropic trata lo que recibe según sus propias reglas de
  conservación (ver "Cuánto tiempo se guardan"). Tú decides qué compartes y dónde lo publicas.
- **Enlaces de tiendas y lo que compartes con la app.** Cuando agregas una prenda desde el enlace
  de una tienda (pegado, o compartido a la app desde otra app en Android), el servidor de la app
  abre esa página y la foto del producto para leer su nombre, foto, precio, marca y color. No se
  guardan ni la página ni el enlace, y en ese paso nada de ella se envía a los servicios de IA.
  Luego la foto se prepara y se guarda como la de cualquier prenda, y el precio, la moneda, la marca
  y el nombre (en las notas de la prenda) quedan completados para que los cambies. La tienda ve una
  solicitud del servidor de la app, que se identifica como Dressing Room, nunca de tu teléfono, sin
  cookies ni datos de tu cuenta. Lo que compartes con la app desde otra app (un enlace o una imagen)
  solo se usa para empezar a agregar esa prenda, y nada se agrega hasta que tocas "Agregar al
  clóset": primero ves la imagen compartida, y luego se trata como una foto que eliges.
- **Mensajes de "Pregúntale a tu estilista".** Lo que escribes o dictas en el chat, y las
  respuestas, se envían a Anthropic para responderte, junto con un resumen de tu clóset (la
  categoría, los colores, la formalidad, las temporadas, las veces que usaste cada prenda y su
  estado, más tu tipo de ropa, los estilos que te gustan y la temporada de tu paleta de colores; sin
  fotos, medidas ni otros datos de tu perfil) y, cuando sirve para responder, el clima de hoy donde estás (temperatura, condición,
  temporada), nunca tu ciudad ni tu ubicación. La app guarda la conversación solo mientras la pantalla está abierta, y ni la app ni su
  servidor guardan los mensajes ni el resumen; Anthropic los trata según sus propias reglas de
  conservación (ver "Cuánto tiempo se guardan").
- **Tu clóset.** Los atributos de cada prenda (categoría, colores, estampado, material, formalidad,
  temporadas, abrigo, corte, ocasiones), su estado (disponible, en la lavandería, en préstamo,
  donada o vendida) y cuándo la donaste o vendiste, cuántas veces la usas, si la sacaste de las sugerencias y, solo si los escribes, cuánto
  pagaste por ella y en qué moneda (para mostrar su costo por uso), su marca, su talla y tus propias
  notas (se usan solo en la app, para mostrarlas y buscarlas; nunca se envían a los servicios de IA).
- **Lo que usas.** Los outfits que guardas o registras como usados, con el día, la ocasión y el
  puntaje, y el nombre que le das a un outfit guardado (solo se usa en la app; nunca se envía a los
  servicios de IA).
- **Tus planes y viajes.** El outfit que planeaste para un día, hasta catorce días antes (sus
  prendas y la ocasión); un plan se borra solo 30 días después de su día. También los viajes que guardas desde "Armar la maleta": la ciudad de destino, las
  fechas, la ocasión y los outfits y la lista para empacar que se mostraron. Un viaje que no
  guardas no se almacena.
- **Lo que no quieres que te sugiera.** Las combinaciones de outfit que marcaste con "No es para
  mí", para no sugerirlas de nuevo.
- **Tus retos, solo si empiezas uno.** Cada reto que eliges en Estadísticas: su tipo (como "usa prendas que no te pones
  hace 3 meses"), tu meta, sus días de inicio y fin, y cuándo lo pausaste, lo cumpliste o lo terminaste. Tu avance no se
  guarda: la app lo calcula en tu teléfono con los outfits que registraste y tu clóset. Nada de un reto se envía a los
  servicios de IA, y la app no manda recordatorios sobre él.
- **Encuestas que compartes por enlace, solo si creas una.** "¿Cuál me pongo?" en Guardados convierte de 2 a 4
  de tus outfits guardados en una encuesta: la pregunta que elegiste de una lista fija, cuánto tiempo queda
  abierta (3 días como máximo) y cada outfit como una imagen hecha con las fotos de sus prendas tal como las
  guardaste (de 600 píxeles como máximo): sin fondo, o con el fondo que conservó una foto, que puede mostrarte (una
  prenda que agregaste con "Varias de una sola foto" conserva su fondo, salvo que hayas activado "Quitar el
  fondo"); nunca una selfie ni una foto del diario. Ves cada tarjeta antes de compartir la encuesta. El servidor guarda la encuesta, las
  imágenes, cuándo la cerraste antes de tiempo y la cantidad de votos de cada outfit. El código secreto del
  enlace se guarda en tu teléfono, y en el servidor solo de una forma que no permite reconstruir el enlace (un
  hash), así que el enlace solo se puede volver a compartir desde el teléfono que creó la encuesta.
  **Cualquier persona que tenga el enlace**, los amigos a quienes se lo envías y cualquiera a quien ellos se lo
  reenvíen, puede abrir la página de la encuesta en un navegador mientras está abierta y ver la pregunta y las
  imágenes de los outfits; los votos solo los ve quien ya votó, y cuando la encuesta termina, solo quienes
  votaron siguen viendo el resultado. La página pide a los buscadores que no la incluyan. Nada de una encuesta
  se envía a los servicios de IA.
- **Tu hogar, solo si creas uno o te unes a uno.** Perfil → Hogar permite que las personas que viven juntas
  compartan ropa. El servidor guarda el nombre del hogar, el nombre de cada integrante tal como lo escribió para el
  hogar (nunca tu correo), quién es la persona titular, cuándo se unió cada integrante y, de cada invitación, solo
  una forma de su código que no permite reconstruirlo (un hash), cuándo vence y si ya se usó; también cuenta tus
  intentos de unirte durante una hora, para evitar que alguien adivine códigos. **Las demás personas de tu hogar
  ven** ese nombre, los nombres de los integrantes y cada prenda que decidas compartir: sus fotos y todos sus datos,
  incluidos tus notas y el precio, y quién la tiene cuando está prestada. No pueden cambiar ni eliminar tus prendas.
  Las prendas que no compartes, tus outfits, tu diario, tus planes, viajes, lista de deseos, retos, encuestas, avisos
  y sugerencias de IA siguen siendo solo tuyos, y una prenda que tomas prestada nunca se usa en tus sugerencias.
  Cuando tomas prestada una prenda, su dueño y el hogar ven que la tienes. Nada del hogar se envía a los servicios de
  IA. Las fotos de la prenda de otra persona del hogar llegan a la app como enlaces que funcionan 10 minutos. **Si
  sales del hogar, o la persona titular te quita,** las demás personas dejan de ver tus prendas compartidas, y tú
  las suyas: la app deja de mostrarlas en el momento, y un enlace de foto ya abierto funciona hasta 10 minutos más.
  Tus prendas compartidas vuelven a ser privadas, así que unirte después a otro hogar no comparte nada hasta que lo
  vuelvas a elegir. Las prendas que tenías prestadas, y las tuyas que les prestaste, vuelven a quedar disponibles, y
  tus invitaciones dejan de funcionar; cuando la persona titular quita a alguien, también dejan de funcionar todas
  las invitaciones sin usar del hogar. Si sale la persona titular, pasa a serlo quien se unió primero; cuando sale
  la última persona, el hogar se elimina.
- **Votos en una encuesta.** Quienes votan no necesitan una cuenta ni dan su nombre. La página de la encuesta
  guarda en el navegador de cada persona un código aleatorio para esa encuesta, para que cada navegador vote
  una sola vez. Para evitar que una misma red vote una y otra vez, el servidor de la app convierte la red de
  quien vota (su dirección IP, o el bloque de direcciones que la rodea) en códigos que no permiten recuperar la
  dirección (hashes con dos claves aleatorias: una que se crea cada día y otra que se crea para cada encuesta)
  y guarda esos códigos con el voto y la opción elegida; la dirección IP nunca se guarda. La clave de cada día
  se borra al día siguiente, y la de una encuesta cuando esta termina (en la siguiente limpieza diaria), después
  de lo cual ningún código guardado con esa clave puede vincularse con una dirección. Quien creó la encuesta
  solo ve los conteos, nunca quién votó.
- **Tu voz, solo cuando tocas un micrófono.** Dictar una ciudad, la ocasión de Hoy o un mensaje a tu estilista usa el
  micrófono solo durante esa sesión (tocas para empezar y vuelves a tocar o haces una pausa para
  terminar); la app nunca graba ni guarda el audio. El reconocedor de voz de tu propio teléfono lo
  convierte en texto: en un iPhone que lo permite, todo dentro del teléfono; si no, el de Apple
  (iPhone) o el servicio de voz del teléfono, normalmente el de Google (Android), puede recibir el
  audio para transcribirlo, con sus propias condiciones de privacidad. A la app solo llegan las
  palabras resultantes, y usa una ciudad, una ocasión o un mensaje dictados igual que si los
  escribieras o tocaras. Una respuesta de tu estilista que pides escuchar la leen las voces de tu
  propio teléfono.
- **Tu calendario, solo si lo activas.** Con Perfil → "Usar mi calendario" activado, la app lee en tu
  teléfono los eventos de hoy de los calendarios de tu teléfono para completar la ocasión de Hoy (por
  ejemplo, "oficina" para una reunión entre semana). Solo mira el título, la hora y si se canceló cada evento,
  y solo se usa la ocasión que resulta, igual que una ocasión que tocas: va con tus sugerencias de outfits, una
  calificación y los outfits que registras. Los títulos y horas de tus eventos y los nombres de tus
  calendarios nunca salen de tu teléfono, y la app no los guarda, no los registra ni los pone en los
  reportes de errores. La app pide acceso al calendario solo cuando activas el interruptor, y en Android
  solo pide leerlo, nunca cambiarlo. Una ocasión que elijas tú siempre gana ese día; desactivar el
  interruptor, o el acceso al calendario en la configuración de tu teléfono, lo detiene.
- **Conteos de uso.** Cuántas solicitudes de IA, enlaces de tiendas y encuestas de cada tipo usaste cada día, para aplicar los
  límites diarios, y los resultados de solicitudes recientes, para que repetir una no cueste nada.
- **Avisos de la app, solo si los activas.** En Perfil → "Avisos de la app", "Prendas listas para
  revisar" y "Resumen semanal" están desactivados hasta que actives uno. Entonces la app guarda el
  token de notificaciones push de tu teléfono (la dirección a la que los servicios push entregan),
  qué avisos elegiste, el tipo de teléfono (iPhone o Android), cuándo te avisó por última vez que había
  prendas listas, y una huella de un código aleatorio que la app crea en tu teléfono, para que solo tu
  teléfono pueda registrar o quitar su token. El token se guarda solo para enviarte los avisos que
  activaste. Si otra cuenta ya tiene el token de tu teléfono (por ejemplo, después de restaurar los
  datos de la app), la app comprueba que tu teléfono lo recibe con un código de un solo uso enviado
  como notificación silenciosa; para esa comprobación el servidor guarda el token, el id de tu cuenta
  y huellas del código hasta por una hora.

- **Reportes de errores.** Cuando la app tiene un error, envía un reporte al propio proyecto de
  Supabase de la app, y a ningún servicio de reportes de errores: el mensaje del error y en qué parte
  del código de la app ocurrió (un registro de llamadas), la pantalla en que estabas, la versión y la
  actualización de la app, el tipo de teléfono y su versión del sistema, la hora y el id de tu cuenta
  si tienes la sesión iniciada. El mensaje del error puede citar algo que escribiste, y la dirección
  de la pantalla puede llevar el id de una prenda. Antes de que un reporte salga de tu teléfono, la
  app quita las direcciones de correo y las credenciales que reconoce en direcciones web, encabezados
  de inicio de sesión y campos JSON (contraseñas, tokens y claves). Un reporte que no
  se puede enviar en el momento (sin conexión, o porque la app se cerró) espera en tu teléfono, los
  10 más recientes como máximo, y se envía la próxima vez que abres la app, solo si sigue iniciada la
  misma cuenta. El servidor también cuenta, por hora, los reportes que sus límites rechazaron, sin
  ningún otro detalle.

La app no tiene publicidad, ni analítica, ni rastreo, y tus datos nunca se venden.

## Dónde se guardan

Todo lo anterior se guarda en un proyecto de [Supabase](https://supabase.com): la base de datos, el
servicio de inicio de sesión y un espacio privado para las fotos. Supabase también envía a tu correo
la confirmación de registro y los códigos para restablecer la contraseña, a través del servicio de
correo configurado para el proyecto. Cada fila y cada foto pertenecen a tu cuenta, y las reglas de
seguridad de la base de datos solo permiten que tu cuenta, con tu sesión iniciada, las lea o las
cambie, con una excepción que tú eliges: una prenda que compartes con tu hogar, que sus integrantes pueden ver
(con sus fotos) pero no cambiar. La app se comunica con Supabase por conexiones cifradas y no guarda ninguna otra clave.

Tu teléfono guarda además una copia de tu clóset, los outfits que registraste, las sugerencias de outfit del día, tus outfits
guardados, tus outfits planeados, las prendas que marcaste como empacadas en cada viaje, las
combinaciones que marcaste con "No es para mí", tus últimas ideas de "Para ti", tu reto actual y
fotos en caché, para que la app funcione sin conexión. También guarda los enlaces de las encuestas que
creaste en él, para que puedas volver a compartirlos. Una foto que espera para
subirse se guarda en la carpeta propia de la app hasta que se sube. Si activas el recordatorio
diario, su hora se queda en tu teléfono y el propio teléfono programa la notificación (un día que
planeaste, nombra las prendas planeadas): nada de eso
llega a un servidor ni a un servicio de notificaciones push. Si activas "Usar mi calendario", esa
elección también se queda en tu teléfono, y tus eventos se leen ahí cada vez, sin copiarse nunca a la
app. En Android, si agregas el widget de Dressing Room a tu pantalla de inicio, muestra tu outfit del día con
sus fotos, donde cualquiera que vea tu teléfono puede verlas; las fotos que muestra son copias en la carpeta
propia de la app, y cerrar sesión o eliminar tu cuenta borra el widget y esas copias. Los reportes de errores
que aún no se enviaron también esperan en tu teléfono. Quien vota en una
encuesta guarda el código aleatorio de esa encuesta en su propio navegador, hasta que borra los datos
del sitio. "Escuchar" lee el texto de la
pantalla con las voces de texto a voz de tu propio teléfono.

## Quién los procesa

| Proveedor | Qué recibe | Para qué |
|---|---|---|
| Supabase | Todo lo anterior | Alojamiento: la base de datos, el inicio de sesión, el almacenamiento de fotos y las funciones del servidor que llaman a los servicios de abajo |
| Anthropic (Claude) | Por cada prenda nueva, su foto preparada (sin fondo y de 784 píxeles como máximo) y el tipo de ropa que elegiste. Cuando el servicio de calificación no está disponible, el mismo resumen anónimo que recibe TypeSafe, más la temporada de tu paleta de colores como texto si tienes una. Para "Para ti", solo descripciones genéricas de las prendas sugeridas, con cuántas de tus prendas y outfits combina cada una, el idioma de la app (inglés o español) en que escribir las frases y la temporada de tu paleta de colores como texto si tienes una, sin nada más sobre ti. Para "¿Lo compro?", la foto que tomas o eliges (preparada igual) y tu tipo de ropa; la app y su servidor los guardan solo si guardas la prenda, y Anthropic trata la foto según sus propias reglas de conservación. Para "Varias de una sola foto", una copia de la foto (máximo 1024 píxeles), que puede mostrarte; la app y su servidor no la guardan, solo las prendas que conservas de ella, y Anthropic la trata según sus propias reglas de conservación. Para un anuncio de reventa, la categoría, los colores, el estampado, el material, el corte, las temporadas y la formalidad de la prenda y el idioma de la app, nunca su foto, marca, talla, notas ni precio. Para "Pregúntale a tu estilista", tus mensajes del chat, el idioma en que usas la app, el resumen de tu clóset descrito arriba (con la temporada de tu paleta de colores, si tienes una) y, cuando sirve, el clima de hoy donde estás (temperatura, condición, temporada); ni la app ni su servidor los guardan, y Anthropic los trata según sus propias reglas de conservación. | Reconocer los atributos de cada prenda; una calificación de respaldo; las frases cortas de las tarjetas de "Para ti"; reconocer una prenda que piensas comprar; encontrar las prendas de una foto; escribir un anuncio de reventa; responder el chat con tu estilista |
| TypeSafe (Jev) | Solo un resumen anónimo: tu tipo de ropa, tipo de cuerpo, un rango de estatura (baja, media o alta), rango de edad y estilos; la ocasión, el clima y la temporada; y la categoría, los colores, el estampado, la formalidad y el corte de cada prenda. Nunca una foto, una medida exacta, una talla, tu nombre ni tu correo. | Calificar outfits y ordenar sugerencias |
| Open-Meteo | Las coordenadas de tu ciudad, o el nombre de la ciudad cuando no las hay; para "Armar la maleta", el nombre de la ciudad de destino y el idioma de la app, y luego las coordenadas de ese lugar | El clima del día; el pronóstico diario de un viaje |
| Apple | Tu identidad de Iniciar sesión con Apple y, cuando eliminas tu cuenta, una solicitud para revocar el acceso de la app | El inicio de sesión, y cortar ese vínculo cuando te vas |
| Google | Tu identidad de Iniciar sesión con Google | El inicio de sesión |
| Brevo | Tu correo electrónico y el código de confirmación o para restablecer la contraseña | Enviar los correos de tu cuenta |
| Cloudflare (Turnstile) | Solo mientras la verificación de inicio de sesión esté activa, cuando creas una cuenta, inicias sesión con tu contraseña, pides un nuevo código de registro o pides un código para restablecerla: tu dirección IP y señales del navegador integrado del teléfono (características del navegador y del dispositivo, y cómo se usa la página de la verificación) y, desde el servicio de inicio de sesión, la respuesta de un solo uso de la verificación con tu dirección IP. Nunca tu correo, tu contraseña ni nada de tu clóset. Iniciar sesión con Apple o Google, o mantener la sesión abierta, nunca muestra la verificación. Solo si el dueño de la app activa también la verificación de los votos de las encuestas, cuando alguien vota en una encuesta: el mismo tipo de señales del navegador de quien vota y, desde el servidor de la app, la respuesta de un solo uso de la verificación. Nunca un nombre, la encuesta ni el voto | Distinguir a las personas de los registros y votos automáticos |
| GitHub (Pages) | Solo mientras la verificación de inicio de sesión esté activa: la solicitud de la página de la verificación, con tu dirección IP, como en cualquier sitio web. Para una encuesta, la solicitud de la página de la encuesta de cualquier persona que abre su enlace, con su dirección IP; el código secreto del enlace va en la parte de la dirección que un navegador nunca envía | Alojar la página de la verificación y la de las encuestas |
| Expo (actualizaciones de la app) | Cuando la app busca una actualización de sí misma: el tipo de teléfono (iPhone o Android), la versión y el canal de actualizaciones de la compilación de la app, qué actualizaciones tiene y cuáles fallaron, un id de instalación aleatorio que la biblioteca de actualizaciones crea en tu teléfono y, después de un cierre inesperado mientras la app abría, la primera parte del mensaje de ese error. Nada de tu cuenta, tu clóset ni tu perfil | Llevar correcciones a la app sin instalarla de nuevo |
| Expo (notificaciones push) | Solo si activas un aviso: el token push de tu teléfono y el texto de cada aviso ("3 prendas listas para revisar", o el conteo semanal de outfits registrados y prendas que esperan a que las uses), que Expo entrega al servicio push de Apple o de Google para mostrarlo en tu teléfono | Entregar los avisos que activaste |

Los reportes de errores van solo a Supabase, con todo lo demás de arriba; ningún servicio de
reportes de errores ni de analítica los recibe, salvo el mensaje de un cierre inesperado mientras la
app abría, que la biblioteca de actualizaciones envía a Expo como se describe arriba.

Los servicios de IA reciben estas solicitudes desde el servidor de la app, nunca directamente desde
tu teléfono, y el servidor nunca les envía tus fotos salvo para el reconocimiento de prendas y la
revisión de "¿Lo compro?" descritos arriba. Cuando agregas una prenda desde el enlace de una
tienda, el servidor de la app pide esa página y su foto al sitio web de la tienda, sin enviar nada
sobre ti; a su sitio se aplica la política de privacidad de la tienda. Cuando tocas "Buscar en tiendas" en una idea de "Para ti" y eliges una tienda (Falabella, Mercado
Libre, Google Shopping o Google, según tu país), tu navegador abre la búsqueda de esa tienda con
palabras genéricas como "blazer camel mujer"; a esa búsqueda se aplica la política de privacidad de
la tienda. Cuando eliges un sitio de reventa en "Véndela" (GoTrendier, Mercado Libre o Vinted, según tu país), tu
navegador abre la página de ese sitio sin nada sobre ti ni sobre la prenda; allí se aplica su propia política de
privacidad.

## Cuánto tiempo se guardan

Tus datos se guardan hasta que los eliminas o eliminas tu cuenta, salvo los planes, que se borran
30 días después de su día, tu lugar en un hogar (hasta que sales, te quitan o eliminas tu cuenta; un hogar se borra
con su última persona, y sus invitaciones cuando se usan, vencen o se reemplazan; tus intentos de unirte, después de
una hora), las encuestas (cada una dura como máximo 3 días; unos 7 días después de que
termina, una limpieza diaria borra sus votos, sus imágenes y la encuesta misma; la clave de cada día para
los códigos de quienes votan se borra al día siguiente, y la de cada encuesta cuando esta termina), los reportes de errores y los conteos por hora de reportes rechazados, que
se borran solos después de 30 días (y un reporte se borra junto con tu cuenta), y el token push de tu
teléfono, que se borra cuando desactivas ambos
avisos, cuando cierras sesión en ese teléfono, cuando Apple o Google informan que el teléfono ya no lo
acepta, o junto con tu cuenta. Puedes eliminar cualquier prenda
(sus fotos también se borran), cualquier uso registrado (con su foto del outfit), outfit guardado, plan, viaje guardado, prenda de tu lista de deseos (con su foto) o encuesta (con sus imágenes y votos; también puedes cerrar una antes de tiempo) cuando quieras,
volver a incluir una prenda en las sugerencias desde su detalle y restaurar todas las combinaciones
ocultas desde Perfil. El dueño de la app guarda
cada noche una copia de seguridad de la base de datos y las fotos en su propia computadora, solo para
recuperación, y conserva las 14 más recientes; los datos que eliminas desaparecen de las copias de
seguridad después de las 14 copias nocturnas siguientes (unas dos semanas cuando se hacen todas las
noches).

Cada proveedor de arriba aplica sus propias reglas de conservación a lo que recibe de la app.

## Tus opciones: exportar y eliminar

- **Exportar.** Perfil → Privacidad → "Exportar mis datos" te da un archivo ZIP con tu perfil (incluidas tu zona
  horaria, tus medidas y la temporada de tu paleta de colores), tus prendas (con los precios, marcas, tallas y notas que hayas escrito), tus outfits, tus usos,
  tus outfits planeados, tus viajes guardados, tu lista de deseos, tus retos, tus encuestas (la pregunta, las fechas y los
  votos de cada una, sin su enlace ni sus imágenes), las combinaciones que marcaste con "No es para mí", tus
  preferencias de avisos (sin el token push) y el id de tu hogar (no sus integrantes, sus nombres, sus prendas ni quién tiene una prenda que prestaste), más las fotos de tus prendas, outfits y lista de deseos como archivos de
  imagen. El teléfono arma el archivo y lo pasa al menú de compartir; la app guarda solo el más reciente, en su caché, y
  lo borra con tu cuenta. Si una foto no se puede descargar, recibes solo los datos, con enlaces a tus fotos que funcionan
  durante una hora. Guarda el archivo en un lugar privado. Los reportes de errores no van en el archivo: se guardan solo
  para corregir errores y se borran a los 30 días, aunque un mensaje puede citar algo que escribiste y la dirección de la
  pantalla puede llevar el id de una prenda; para pedir los tuyos, escribe a la dirección de abajo.
- **Importar.** Perfil → Privacidad → "Importar un clóset" agrega a la cuenta con la que iniciaste sesión las prendas,
  outfits, usos, planes, viajes guardados, lista de deseos, combinaciones y fotos de un archivo así, como filas nuevas
  tuyas, cada prenda privada. Tu perfil, tus preferencias de avisos y tu hogar no cambian. El archivo se lee en tu teléfono; solo se envía lo que agrega,
  al mismo servidor que todo lo demás que guardas, y ninguna parte va a un proveedor de IA. La app borra su copia del
  archivo cuando la importación termina o falla; en un iPhone el sistema también guarda una copia temporal, que
  iOS borra por su cuenta.
- **Eliminar tu cuenta.** Perfil → Privacidad → "Eliminar cuenta", confirmado dos veces, borra tus
  fotos y las imágenes de tus encuestas, revoca Iniciar sesión con Apple si lo usaste, te saca de tu hogar
  (como al salir, arriba: tus prendas compartidas desaparecen para las demás personas, lo prestado entre tú y ellas
  vuelve a quedar disponible, y pasa a ser titular quien se unió primero, o el hogar se elimina si eras su única
  persona), y elimina tu cuenta y cada fila que le pertenece, incluidas tus encuestas y sus votos. Después la app borra su copia de tus datos en ese teléfono y cierra tu sesión.

También puedes cambiar o borrar cualquier dato de tu perfil cuando quieras en la pestaña Perfil, y
elegir no dar tu ciudad ni tus datos corporales.

## Cambios y contacto

Si esta política cambia, la nueva versión se publicará en esta página con una fecha nueva. Para
cualquier pregunta, o para pedir tus datos o su eliminación, escribe a [hello.aabv21@gmail.com](mailto:hello.aabv21@gmail.com).
