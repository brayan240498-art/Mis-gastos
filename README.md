# Mis Gastos

PWA para controlar mis gastos personales mensuales desde el iPhone. Funciona sin internet, guarda todo en el propio teléfono (IndexedDB) y no tiene servidor ni login.

- HTML, CSS y JavaScript sin framework ni paso de build.
- Chart.js 4.5.1 desde jsDelivr. El service worker lo guarda en caché para que funcione offline.
- Moneda COP con formato `$1.250.000`.

## Archivos

| Archivo | Qué hace |
|---|---|
| `index.html` | Estructura, meta tags de Apple, pestañas y hojas |
| `styles.css` | Estilo iOS, modo oscuro automático, safe-area |
| `app.js` | Lógica: lista, filtros, formulario, meses, dashboard, respaldo |
| `db.js` | Envoltorio de IndexedDB (stores `gastos`, `meses`, `categorias`) |
| `charts.js` | Dona por categoría y barras de 6 meses |
| `util.js` | Formato de pesos, fechas, utilidades |
| `sw.js` | Service worker (caché offline) |
| `manifest.webmanifest` | Nombre, íconos y modo standalone |
| `icons/` | Íconos de 180, 192 y 512 px |

## Correrla en local

Hace falta un servidor HTTP, porque los módulos y el service worker no funcionan abriendo el archivo con doble clic.

```bash
cd mis-gastos
python3 -m http.server 8080
# o bien: npx serve .
```

Luego abre <http://localhost:8080>. `localhost` cuenta como contexto seguro, así que el service worker funciona sin HTTPS.

Para verla como en el iPhone, usa las herramientas de desarrollo del navegador en modo dispositivo (390×844).

> Mientras desarrollas, el service worker sirve los archivos desde la caché. Si no ves un cambio, recarga con las DevTools abiertas y "Disable cache" activado, o en *Application → Service workers* marca "Update on reload".

## Publicar cambios

La app está en GitHub Pages. Cada `git push` a `main` la vuelve a publicar en uno o dos minutos.

1. Haz tus cambios y pruébalos en local.
2. **Sube la versión en `sw.js`**, por ejemplo `const VERSION = 'v1.0.1';`. Sin este paso el iPhone seguiría usando los archivos viejos de la caché. Si quieres, sube también `VERSION` en `app.js`, que es la que aparece en Ajustes.
3. Si agregas un archivo nuevo, añádelo a la lista `ARCHIVOS` de `sw.js`.
4. Publica:
   ```bash
   git add -A
   git commit -m "Describe el cambio"
   git push
   ```
5. En el iPhone, abre la app, ciérrala por completo y vuelve a abrirla. La primera vez descarga la versión nueva y se recarga sola.

## Respaldo (muy importante)

Los datos solo viven en el iPhone. Si borras la app de la pantalla de inicio o los datos de Safari, se pierden. Haz respaldos con frecuencia, por ejemplo al cerrar cada mes.

**Exportar:** ⚙️ Ajustes → **Exportar respaldo (JSON)** → en la hoja de compartir elige **Guardar en Archivos** → *iCloud Drive* (puedes crear una carpeta "Mis Gastos"). El archivo se llama `mis-gastos-respaldo-AAAA-MM-DD.json`.

**Importar:** ⚙️ Ajustes → **Importar respaldo…** → elige el archivo en Archivos. Antes de reemplazar algo, la app te muestra cuántos gastos, meses y categorías trae el respaldo y te pide confirmación. **Importar sobrescribe todos los datos actuales.**

El respaldo es un JSON legible con esta forma:

```json
{
  "app": "mis-gastos",
  "version": 1,
  "exportado": "2026-12-12T15:00:00.000Z",
  "categorias": [{ "id": "vivienda", "nombre": "Vivienda", "color": "#5856D6", "orden": 0 }],
  "meses": [{ "id": "2026-12", "ingreso1": 2600000, "ingreso2": 2600000, "ingreso": 5200000 }],
  "gastos": [{
    "id": "…", "nombre": "Arriendo", "monto": 1500000, "categoria": "vivienda",
    "fechaVencimiento": "2026-12-05", "tipo": "fijo", "pagado": true,
    "fechaPago": "2026-12-04", "mes": "2026-12"
  }]
}
```

## Cómo se usa

- **Agregar:** botón azul **+**.
- **Editar:** toca la fila.
- **Eliminar:** desliza a la izquierda y toca *Eliminar*. Si deslizas hasta el final, se elimina directamente, también con confirmación.
- **Pagado:** toca el círculo. Se guarda la fecha de pago, la fila se atenúa y pasa al final.
- **Colores:** rojo significa vencido sin pagar, amarillo que vence en 3 días o menos y verde que está pagado.
- **Quincenas:** el ingreso se anota por separado para la 1ª quincena (días 1–15) y la 2ª (16–fin de mes). Cada gasto cuenta en la quincena de su fecha de vencimiento. En la pestaña Gastos y en el Dashboard ves el ingreso, los gastos y el saldo de cada quincena, y puedes filtrar la lista por quincena.
- **Meses:** cambias de mes con las flechas. Si tocas el nombre del mes, vuelves al actual.
- **Iniciar nuevo mes:** copia como pendientes los gastos **fijos** del mes anterior. No duplica los que ya existan. Si el mes nuevo no tiene ingreso, también copia el del mes anterior.
- **Dashboard:** si tocas una categoría en la dona o en la leyenda, la lista de gastos se filtra por esa categoría.
- **Categorías:** se editan en ⚙️ Ajustes (nombre y color). Si eliminas una categoría, sus gastos pasan a "Otros".
- **Datos de ejemplo:** la primera vez la app trae 8 gastos de ejemplo. Los quitas con "Borrar datos de ejemplo", que está en el aviso amarillo o en Ajustes. Los gastos que hayas editado se conservan.

## Notas técnicas

- Los montos se guardan como enteros en pesos. Al escribir, el campo se formatea solo (`1250000` → `$1.250.000`).
- Las fechas son locales en formato `AAAA-MM-DD`, y los meses en formato `AAAA-MM`.
- La barra de estado usa `apple-mobile-web-app-status-bar-style = default`, así que iOS la pinta según el tema. Si prefieres que la app se dibuje detrás de la barra de estado, cámbialo a `black-translucent`. El diseño ya respeta `safe-area-inset-top`.
