# FaunaScan — Identificador de Animales (Teachable Machine)

Página web 100% estática en HTML, CSS y JavaScript que identifica **5 especies** (`Perro`, `Gato`, `León`, `Cocodrilo` y `Elefante`) directamente en el navegador usando **Teachable Machine** (`@teachablemachine/image` + TensorFlow.js).

## Estructura del proyecto

- `index.html` — Página principal.
- `styles.css` — Estilos visuales.
- `app.js` — Carga el modelo de Teachable Machine y ejecuta las predicciones en vivo.
- `tm-my-image-model/` — Modelo exportado (`model.json`, `metadata.json`, `weights.bin`).
- `pruebas/` — Imágenes de prueba para subir o arrastrar al visor.

## Cómo abrirlo en Visual Studio Code

1. Abre esta carpeta en **Visual Studio Code**.
2. Usa la extensión **Live Server** (clic derecho en `index.html` → **Open with Live Server**), o ejecuta en la terminal:
   ```powershell
   python -m http.server 5000
   ```
3. Abre **http://127.0.0.1:5000** en tu navegador.

## Cómo subirlo gratis a internet (para abrirlo desde cualquier PC o celular)

Como no requiere servidor Python, puedes subir directamente la carpeta completa del proyecto a **Netlify Drop** (`https://app.netlify.com/drop`) o **GitHub Pages** y compartir el enlace HTTPS generado.
