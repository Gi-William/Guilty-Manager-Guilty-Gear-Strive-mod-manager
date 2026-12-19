<p align="center"><img src="assets/logo.png" alt="Guilty Manager" width="420"></p>

# Guilty Manager

Gestor de mods **no oficial** para **Guilty Gear -Strive-** (Windows). Explora y descarga mods de [GameBanana](https://gamebanana.com), guárdalos en una biblioteca, define su prioridad de carga y cambia de conjunto de mods con perfiles.

> **Sin relación** con Arc System Works, GameBanana ni Valve. Los mods pertenecen a sus autores. Úsalos bajo tu propia responsabilidad.

## Funciones

- **Explorar GameBanana:** buscar, ordenar y filtrar por personaje, tipo y contenido para adultos; ocultar los mods que ya tienes.
- **Cola de descargas** con reintentos automáticos y revisión de actualizaciones.
- **Biblioteca:** activar o desactivar mods, arrastrar tarjetas para cambiar la prioridad (el #1 gana en un conflicto) y ver qué mods modifican los mismos archivos (lee el contenido de cada `.pak`).
- **Importar** tus propios `.zip`, `.rar`, `.7z` o `.pak`.
- **Archivo `.sig` faltante, arreglado solo:** muchos mods traen solo el `.pak`, pero el juego necesita un `.sig` con el mismo nombre. Guilty Manager lo crea copiando el `.sig` del propio juego.
- **Perfiles:** crear, duplicar, renombrar, ponerles color, y exportarlos/importarlos como JSON.
- **Jugar** con o sin mods desde Steam. «Jugar sin mods» desactiva primero todos los mods. También detecta si el juego está abierto y puede cerrarlo.
- Tres diseños de ventana. La interfaz está en **español**.

## Instalación

1. Descarga el `.zip` desde donde lo conseguiste y extráelo en cualquier carpeta.
2. Abre `Guilty Manager.exe`. No hay que instalar nada.
3. La primera vez intenta encontrar el juego a través de Steam. Si no lo logra, indica la carpeta del juego en **Ajustes**.

Los mods se activan copiándolos a `RED\Content\Paks\~mods`, dentro de la carpeta del juego, como `NNN_nombre_P.pak` / `.sig`. El juego debe estar cerrado para activar, desactivar u ordenar mods.

## Tus datos y privacidad

- La biblioteca, los perfiles y los ajustes se guardan en `%APPDATA%\Guilty Manager`. Para borrar todo, desactiva tus mods y elimina esa carpeta.
- El programa solo se conecta a `gamebanana.com`. No tiene telemetría, cuentas ni publicidad. Se identifica con el user agent `GuiltyManager/<versión>`.
- No aloja ni redistribuye mods: se descargan desde GameBanana. Apoya a sus autores en sus páginas de GameBanana.

## Juego online

Los mods son cambios locales en tu juego. Pueden dar problemas online o en ranked. Ante la duda, usa **Jugar sin mods**.

## Créditos

- Idea y dirección: **Gi-William** — https://github.com/Gi-William
- Código escrito con ayuda de **Claude** (Anthropic).
- Los mods y su arte pertenecen a sus autores en GameBanana.
- Software y fuentes de terceros: ver `THIRD-PARTY-NOTICES.txt`.

## Ejecutar / compilar desde el código

Requisitos: [Node.js](https://nodejs.org) y Windows (el programa usa herramientas de Windows para encontrar Steam y detectar el juego abierto).

```bash
npm install
npm start
```

La versión para Windows es Electron 33.2.1 para Windows (x64) con esta carpeta dentro de `resources/app` (incluyendo `node_modules` con las dos dependencias de ejecución).

## Licencia

MIT — ver `LICENSE`.
