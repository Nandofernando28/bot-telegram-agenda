# Avisos de terceros

El código propio de este proyecto tiene licencia MIT (ver [LICENSE](LICENSE)). Esa licencia **no** cubre el componente siguiente, que conserva la suya.

## lamejs 1.2.1

- **Qué es:** un codificador de MP3 en JavaScript, basado en LAME. El bot lo usa para convertir a MP3 la voz de Gemini.
- **Dónde está:** `apps-script/Lame.gs` y su copia `instalar/Lame.gs`.
- **Licencia:** GNU Lesser General Public License, versión 3 (LGPL-3.0).
- **Cambios:** ninguno en la biblioteca. El contenido es el archivo `lame.min.js` publicado en npm; solo se agregó una línea de comentario al inicio con el origen y la licencia.
- **Código fuente:** <https://github.com/zhuker/lamejs> y <https://www.npmjs.com/package/lamejs/v/1.2.1>
- **Texto de la licencia:** [licencias/lgpl-3.0.txt](licencias/lgpl-3.0.txt), que complementa a la [licencias/gpl-3.0.txt](licencias/gpl-3.0.txt).

La biblioteca está en un archivo separado, así que puedes reemplazar `Lame.gs` por otra versión compatible de lamejs sin tocar el resto del bot.
