# Bot de Telegram que te lee la agenda cada mañana

Un bot personal que te envía una nota de voz diaria por Telegram con el clima, tus actividades de Google Calendar y tus tareas de Moodle. Funciona en Google Apps Script, así que no necesitas un servidor ni dejar la computadora encendida.

> «Buenos días Alex, se espera un día soleado, con una mínima de 22 y una máxima de 31 grados, y poca probabilidad de lluvia. Hoy, miércoles 2 de diciembre, tienes dos actividades…»

<p align="center">
  <a href="docs/audio-de-ejemplo.mp4"><img src="docs/audio.webp" width="420" alt="Chat de Telegram con las notas de voz diarias del bot"></a><br>
  <a href="docs/audio-de-ejemplo.mp4">▶ Escuchar un audio de ejemplo (28 s)</a>
</p>

**Qué hace**

- Cada día, a la hora que elijas, envía un audio con el clima y las actividades del día.
- Los lunes envía antes otro audio con el resumen de la semana.
- Lee todos tus calendarios de Google Calendar.
- Si usas Moodle, copia tus tareas a un calendario propio y te avisa el día anterior y el mismo día.
- Se configura con comandos desde Telegram. Con el [modo rápido](#modo-rápido-webhook) opcional, responde en segundos.
- Si falla la voz, te manda el mensaje como texto.

**Índice:** [Requisitos](#requisitos) · [Credenciales](#credenciales) · [Instalación](#instalación) · [Comandos](#comandos) · [Modo rápido (webhook)](#modo-rápido-webhook) · [Privacidad](#privacidad) · [Límites y costos](#límites-y-costos) · [Problemas frecuentes](#problemas-frecuentes) · [Desarrollo](#desarrollo) · [Licencias](#licencias)

## Requisitos

- Una cuenta de Google.
- Una cuenta de Telegram.
- Opcional: una clave de Gemini, para una voz natural.
- Opcional: una clave de VoiceRSS, como voz de respaldo.
- Opcional: el enlace del calendario de Moodle.

Todo funciona con planes gratuitos. Sin ninguna de las dos claves de voz, el bot envía solo texto.

## Credenciales

### Dónde ponerlas

Las credenciales se guardan en las **propiedades del script**, nunca en el código:

1. Abre tu proyecto en [script.google.com](https://script.google.com).
2. En el menú de la izquierda, entra en ⚙ **Configuración del proyecto**.
3. Baja hasta **Propiedades del script** y pulsa **Agregar propiedad de la secuencia de comandos** (o **Editar propiedades**, si ya tienes alguna).
4. Escribe el nombre exactamente como aparece en la tabla, pega el valor y guarda. No agregues comillas ni espacios.

| Propiedad | ¿Obligatoria? | Para qué sirve |
|---|---|---|
| `TELEGRAM_TOKEN` | Sí | Permite que el script use tu bot |
| `TELEGRAM_CHAT_ID` | Sí | Indica a qué chat escribir y de quién aceptar comandos |
| `GEMINI_KEY` | No, recomendada | Voz principal |
| `VOICERSS_KEY` | No, recomendada | Voz de respaldo |
| `MOODLE_ICS_URL` | No | Tareas de Moodle |
| `WEBHOOK_URL` | No | Dirección de la aplicación web, solo para el [modo rápido](#modo-rápido-webhook) |

El bot crea por su cuenta otras propiedades, como `VOZ_USO`, `WEBHOOK_SECRETO` o las que empiezan con `CFG_`. No hace falta tocarlas. Trata `WEBHOOK_SECRETO` como una contraseña.

### `TELEGRAM_TOKEN`

1. En Telegram, abre un chat con [@BotFather](https://t.me/BotFather).
2. Envía `/newbot` y elige un nombre y un usuario, que debe terminar en `bot`.
3. Copia el token que te responde. Tiene la forma `123456789:ABC…`.

Quien tenga ese token controla tu bot. Si se filtra, envía `/revoke` a @BotFather y reemplaza la propiedad por el token nuevo.

### `TELEGRAM_CHAT_ID`

Necesitas tener ya el código pegado y `TELEGRAM_TOKEN` guardado (pasos 1 a 3 de la [instalación](#instalación)).

1. Abre el chat de tu bot en Telegram, pulsa **Iniciar** y escríbele cualquier mensaje.
2. En el editor de Apps Script, elige la función `obtenerChatId` y pulsa **Ejecutar**.
3. En el registro de ejecución aparece `chat_id: 123456789 (Tu nombre)`. Copia solo el número.

Es normal que el bot no te responda todavía. Si el registro dice «No hay mensajes», escríbele otra vez al bot y vuelve a ejecutar la función.

### `GEMINI_KEY` (opcional)

1. Entra en [Google AI Studio](https://aistudio.google.com/apikey) con tu cuenta de Google.
2. Pulsa **Create API key** y elige o crea un proyecto.
3. Copia la clave. Puede tardar alrededor de un minuto en activarse.

Para no pagar nada, **no asocies una cuenta de facturación** a ese proyecto de Google Cloud. Los términos de Gemini exigen ser mayor de 18 años y estar en una región disponible. Lee también la sección [Privacidad](#privacidad): el nivel gratuito tiene condiciones que conviene conocer.

### `VOICERSS_KEY` (opcional)

1. Regístrate en [voicerss.org](https://www.voicerss.org/registration.aspx).
2. Inicia sesión y copia tu clave de API.

El plan gratuito permite 350 peticiones al día. El bot usa como máximo 40.

### `MOODLE_ICS_URL` (opcional)

1. En tu Moodle, abre el **Calendario** y pulsa **Exportar calendario**.
2. Elige qué eventos exportar (por ejemplo, todos) y el periodo. Conviene un intervalo personalizado que cubra todo el semestre, si tu Moodle lo ofrece.
3. Pulsa **Obtener URL del calendario** y copia el enlace.

Los nombres pueden variar según la versión de Moodle. Trata ese enlace como una contraseña: permite ver tu calendario sin iniciar sesión. Si el periodo que elegiste termina, genera un enlace nuevo.

## Instalación

1. **Descarga este repositorio** con **Code → Download ZIP** y descomprímelo. Solo necesitas la carpeta `instalar/`.
2. **Crea el proyecto** en [script.google.com](https://script.google.com) con **Nuevo proyecto** y copia los tres archivos:
   - Reemplaza todo el contenido de `Código.gs` por el de `instalar/Codigo.gs`.
   - Pulsa **+ → Secuencia de comandos**, llama al archivo `Lame` y pega `instalar/Lame.gs`.
   - En ⚙ **Configuración del proyecto**, activa **Mostrar el archivo de manifiesto "appsscript.json" en el editor**. Vuelve al editor y reemplaza su contenido por el de `instalar/appsscript.json`.
   - Guarda con **Ctrl+S**.
3. **Agrega las credenciales** que ya tengas, como se explica [arriba](#dónde-ponerlas). Como mínimo, `TELEGRAM_TOKEN`.
4. **Ejecuta `obtenerChatId`** y guarda el número como `TELEGRAM_CHAT_ID`. La primera vez, Google te pedirá permisos (mira la nota de abajo).
5. **Ejecuta `crearDisparador`.** Programa el audio diario, la consulta del clima y la revisión de comandos.
6. **Espera el mensaje de bienvenida** en Telegram. Después configura el bot desde el chat, por ejemplo:

   ```text
   /nombre Alex
   /ciudad Cuenca, Ecuador
   /hora 6:30
   ```

Para oír el audio sin esperar al día siguiente, envía `/hoy`.

> **«Google no verificó esta aplicación».** Es normal: la aplicación es el script que acabas de crear en tu propia cuenta, y Google no lo ha revisado. Pulsa **Configuración avanzada → Ir a (nombre del proyecto)** para continuar. El script pide acceso a Google Calendar, a conexiones externas (Telegram, voz, clima y Moodle) y a crear sus disparadores.

**Para actualizar el bot:** reemplaza el contenido de los archivos por la versión nueva, guarda y ejecuta `crearDisparador` otra vez. Tus credenciales y ajustes se conservan. Si usas el modo rápido, [publica además una versión nueva](#modo-rápido-webhook).

## Comandos

| Comando | Qué hace |
|---|---|
| `/ayuda` | Muestra la lista de comandos |
| `/estado` | Muestra la configuración, el uso de voz de hoy y los últimos envíos |
| `/nombre Alex` | Cambia cómo te saluda. Sin nombre, lo borra |
| `/hora 6:30` | Cambia la hora del audio diario. Acepta de 0:16 a 23:44 |
| `/ciudad Cuenca, Ecuador` | Cambia la ciudad del clima y la zona horaria |
| `/despedida Éxitos hoy` | Cambia el final del audio diario. Sin texto, vuelve al original |
| `/despedida_semana Buena semana` | Cambia el final del audio de los lunes. Sin texto, vuelve al original |
| `/hoy` | Envía ahora el audio de hoy |
| `/semana` | Envía ahora el resumen de la semana |

<p align="center">
  <img src="docs/ayuda.webp" width="340" alt="Respuesta del bot a /ayuda con la lista de comandos">
  <img src="docs/estado.webp" width="340" alt="Respuesta del bot a /estado con la configuración, el uso de voz y los últimos envíos">
</p>

Por defecto el bot revisa los mensajes cada minuto, así que **puede tardar uno o dos minutos en responder** (con el [modo rápido](#modo-rápido-webhook) responde en unos segundos). Google da 90 minutos diarios de ejecución a los activadores en las cuentas gratuitas: si en **Ejecuciones** ves que `revisarComandos` tarda 3 segundos o más, cambia `MINUTOS_REVISION_COMANDOS` a `5` en el código y ejecuta `crearDisparador`. Solo atiende al chat guardado en `TELEGRAM_CHAT_ID`. Los valores iniciales son Guayaquil y las 5:30.

## Modo rápido (webhook)

Opcional. En vez de revisar los mensajes cada minuto, Telegram avisa al bot en cuanto escribes y responde en unos segundos (los audios tardan un poco más). Sin activarlo, todo sigue igual.

**Qué cuesta:** tu proyecto queda con una dirección pública, protegida solo por una clave que va dentro de la propia dirección. No compartas la dirección que contiene `?k=`. Además, tras cada cambio de código hay que publicar una versión nueva de la implementación.

**Activarlo**

1. En el editor de Apps Script, pulsa **Implementar** (botón azul, arriba a la derecha) **→ Nueva implementación**.
2. Pulsa el engranaje ⚙ junto a **Seleccionar tipo** y elige **Aplicación web**.
3. En **Ejecutar como**, elige **Yo**.
4. En **Quién tiene acceso**, elige **Cualquier usuario** (no «Cualquier usuario con una cuenta de Google»).
5. Pulsa **Implementar** y copia la dirección que termina en `/exec`.
6. Guárdala en la propiedad `WEBHOOK_URL`.
7. Ejecuta `activarWebhook`. Si algo falla, el error te dice qué revisar.
8. Escribe `/estado` al bot: debe responder «Respuesta a comandos: modo rápido».

**Actualizar el código conservando la dirección:** **Implementar → Gestionar implementaciones →** lápiz (**Editar**) **→ Versión: Nueva versión → Implementar**. Después ejecuta `activarWebhook` otra vez si el bot deja de responder.

**Desactivarlo:** ejecuta `desactivarWebhook`. Vuelve la revisión cada minuto y `WEBHOOK_URL` se conserva. Mientras el modo rápido esté activo, `obtenerChatId` no funciona: desactívalo primero.

**Apagar el bot por completo:** ejecuta `desactivarWebhook` y después `eliminarDisparador`.

## Privacidad

- **Tus datos pasan por servicios externos.** El texto del audio, con los nombres de tus actividades, se envía a Telegram y al servicio de voz (Gemini o VoiceRSS). Open-Meteo recibe solo las coordenadas de la ciudad o el nombre que busques.
- **Gemini gratuito usa lo que le envías.** Según sus [términos](https://ai.google.dev/gemini-api/terms), en el nivel gratuito Google puede usar ese contenido para mejorar sus productos, y puede haber personas que lo revisen. También pide no enviar información sensible, confidencial o personal. Si eso te preocupa, no configures `GEMINI_KEY`.
- **Sin servicios de voz:** si no configuras `GEMINI_KEY` ni `VOICERSS_KEY`, recibirás texto y tu agenda solo pasará por Google y Telegram.
- **Solo se leen el título y la hora** de los eventos. La descripción, la ubicación y los invitados no se usan.
- **Nunca publiques tus credenciales** ni las envíes por Telegram. Si haces cambios y los subes a GitHub, revisa antes que no haya claves en el código.

## Límites y costos

El bot está pensado para no pasar de los planes gratuitos:

| Servicio | Límite que usa el bot |
|---|---|
| Voz de Gemini | 12 peticiones al día |
| Voz de VoiceRSS | 40 peticiones al día |
| Disparadores de Apps Script | Google permite 90 minutos al día en cuentas gratuitas; revisar los comandos cada minuto puede gastar cerca de la mitad si cada revisión tarda 2 segundos. El [modo rápido](#modo-rápido-webhook) gasta mucho menos |

- **Orden de la voz:** primero Gemini. Si falla o llega al límite, VoiceRSS. Si también falla, texto. Los contadores vuelven a cero cada día.
- **Clima:** Open-Meteo a veces rechaza peticiones porque Apps Script comparte direcciones con muchos usuarios. Por eso el bot guarda el pronóstico con anticipación y lo usa si la consulta de la mañana falla. El servicio gratuito es solo para uso no comercial.
- **Hora de envío:** Apps Script puede adelantar o retrasar el audio unos 15 minutos.

Los límites de cada servicio pueden cambiar.

## Problemas frecuentes

| Problema | Qué revisar |
|---|---|
| No llegó el audio | En Apps Script, abre **Ejecuciones** y mira el registro de `enviarAudiosDiarios`. En **Activadores** debe haber tres: `enviarAudiosDiarios`, `precargarClima` y `revisarComandos` |
| «Falta configurar la propiedad del script» | El nombre de la propiedad debe ser idéntico al de la tabla |
| El bot no responde a los comandos | Espera dos minutos. Comprueba que exista el activador `revisarComandos` y que `TELEGRAM_CHAT_ID` sea el tuyo. Si usas el modo rápido, mira «El modo rápido no responde» |
| Dice «hoy no está disponible el clima» | Falló la consulta y no había pronóstico guardado. Suele resolverse solo al día siguiente |
| La voz cambió | Gemini falló o llegó a su límite del día y se usó VoiceRSS. Míralo con `/estado` |
| Llegó texto en lugar de audio | Fallaron las dos voces o no están configuradas |
| El modo rápido no responde | Ejecuta `verWebhook` y mira el registro: muestra el último error de Telegram y si la dirección coincide con `WEBHOOK_URL`. Revisa que la implementación sea «Ejecutar como: Yo» con acceso «Cualquier usuario» y que hayas publicado una versión nueva tras cambiar el código |
| No aparecen las tareas de Moodle | Ejecuta `probarMoodle` y mira el registro. El enlace pudo vencer o cubrir otro periodo |

Para apagar el bot, ejecuta `eliminarDisparador` (si usas el modo rápido, antes `desactivarWebhook`).

## Desarrollo

Necesitas Node.js; las pruebas se ejecutaron con la versión 24. No hay dependencias que instalar.

```bash
npm test        # ejecuta las pruebas con servicios de Google simulados
npm run unir    # regenera instalar/ a partir de apps-script/
```

- `apps-script/`: código fuente, un archivo por tema.
- `instalar/`: archivos listos para pegar en Apps Script. `Codigo.gs` es generado, no lo edites a mano.
- `tests/`: pruebas.
- `docs/`: imágenes y video de este README.
- `herramientas/unir.js`: une los archivos para la instalación.

En las pruebas usa siempre datos y claves inventados.

## Licencias

El código propio tiene licencia [MIT](LICENSE). `Lame.gs` es [lamejs](https://github.com/zhuker/lamejs), con licencia LGPL-3.0; los detalles están en [AVISOS_TERCEROS.md](AVISOS_TERCEROS.md).

Datos del clima de [Open-Meteo](https://open-meteo.com/), con licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Este proyecto no está afiliado a Google, Telegram, Moodle, VoiceRSS ni Open-Meteo.
