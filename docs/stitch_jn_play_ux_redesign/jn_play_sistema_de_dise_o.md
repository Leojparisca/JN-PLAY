---
name: "JN PLAY — Sistema de Diseño"
description: "Minimalismo suizo contemporáneo y espacio de trabajo musical de alta precisión para equipos de alabanza."
---

## Overview

JN PLAY es un espacio de trabajo musical diseñado para músicos reales en preparación, ensayo y servicio en vivo. La experiencia combina **Minimalismo Suizo Contemporáneo**, **Diseño Editorial** y la precisión funcional de herramientas musicales profesionales.

El sistema prioriza la calma visual, la jerarquía tipográfica nítida y el diseño orientado a tareas. Evita el ruido de tableros SaaS genéricos: no usa tarjetas para todo, prescinde de gradientes decorativos, sombras pesadas o desenfoques de vidrio, y reserva el color exclusivamente para la acción principal, la selección activa y los estados críticos.

## Colors

La identidad de JN PLAY parte de cuatro colores de marca invariables: negro profundo (`#050505`), blanco puro (`#FFFFFF`), azul institucional (`#004DA8`) para acciones principales y selección, y rojo (`#AA0E1B`) reservado estrictamente para acciones destructivas y estados críticos. Alrededor de ellos se construye una escala tonal neutra calibrada para lectura prolongada tanto en modo claro (uso diario y planificación) como en modo oscuro (Modo Escenario y uso en tarima).

- **Brand tokens:** `near-black`, `pure-white`, `jn-blue`, `jn-red` permanecen exactos en cualquier modo.
- **Superficies claras (predeterminado):** Fondo blanco puro (`#FFFFFF`) con contenedores sutiles (`#F7F8FA`, `#F0F0F6`) y divisores limpios (`#E2E2E7`).
- **Superficies oscuras (Modo Escenario):** Neutro profundo (`#0D0E12`) con contenedores elevados (`#1A1C20`) para evitar el halado de texto blanco sobre negro absoluto, manteniendo `near-black` (`#050505`) para acentos de marca y barras de control.

```yaml
colors:
  near-black: "#050505"
  pure-white: "#FFFFFF"
  jn-blue: "#004DA8"
  jn-red: "#AA0E1B"
  success: "#136F3A"
  on-success: "#FFFFFF"
  success-container: "#E6F4EC"
  on-success-container: "#0B3D20"
  warning: "#9A5B00"
  on-warning: "#FFFFFF"
  warning-container: "#FEF3DC"
  on-warning-container: "#4D2C00"
  light:
    primary: "#004DA8"
    on-primary: "#FFFFFF"
    primary-container: "#EDF0FF"
    on-primary-container: "#002E6A"
    secondary: "#36466A"
    on-secondary: "#FFFFFF"
    secondary-container: "#F0F0F6"
    on-secondary-container: "#1E3052"
    error: "#AA0E1B"
    on-error: "#FFFFFF"
    error-container: "#FFEDEB"
    on-error-container: "#68000A"
    surface: "#FFFFFF"
    surface-container-low: "#F7F8FA"
    surface-container: "#F0F0F6"
    surface-container-high: "#E2E2E7"
    on-surface: "#050505"
    on-surface-variant: "#45474B"
    outline: "#76777C"
    outline-variant: "#E2E2E7"
  dark:
    primary: "#81AAFF"
    on-primary: "#001A42"
    primary-container: "#002E6A"
    on-primary-container: "#D8E2FF"
    secondary: "#9AABD4"
    on-secondary: "#061B3C"
    secondary-container: "#1E3052"
    on-secondary-container: "#D8E2FF"
    error: "#FF8981"
    on-error: "#410004"
    error-container: "#68000A"
    on-error-container: "#FFDAD7"
    surface: "#0D0E12"
    surface-container-low: "#15171C"
    surface-container: "#1A1C20"
    surface-container-high: "#2E3035"
    on-surface: "#FFFFFF"
    on-surface-variant: "#C6C6CB"
    outline: "#8F9096"
    outline-variant: "#2E3035"
```

## Typography

La jerarquía tipográfica combina **Red Hat Text** para encabezados geométricos limpios, **Instrument Sans** para lectura funcional de interfaz y letras de canciones, y **Red Hat Mono** para valores musicales tabulares (BPM, tonalidad, compás, duración y cifrado).

- Se evita el uso excesivo de mayúsculas sostenidas en etiquetas y metadatos diminutos.
- Las letras en Modo Escenario utilizan tamaños amplios y alto interlineado para lectura a distancia en tarima.
- Todos los valores numéricos y musicales usan `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "Red Hat Text"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 42px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Red Hat Text"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Red Hat Text"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 30px
    letterSpacing: -0.3px
  headline-md:
    fontFamily: "Red Hat Text"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.2px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  label-md:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  mono-lg:
    fontFamily: "Red Hat Mono"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  mono-md:
    fontFamily: "Red Hat Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  stage-lyric:
    fontFamily: "Instrument Sans"
    fontSize: 24px
    fontWeight: 500
    lineHeight: 36px
    letterSpacing: -0.2px
  stage-chord:
    fontFamily: "Red Hat Mono"
    fontSize: 16px
    fontWeight: 700
    lineHeight: 20px
    letterSpacing: 0px
```

## Layout & Spacing

El sistema es **mobile-first** (390px) con adaptación fluida a **escritorio** (1280px). En móvil se emplea un flujo de columna única con barra de navegación inferior fija de 5 destinos (`Inicio`, `Canciones`, `Setlists`, `Agenda`, `Equipo`) y hojas inferiores contextuales (`bottom sheets`). En escritorio se despliega una barra lateral compacta izquierda (240px) conservando exactamente la misma arquitectura y terminología.

Se sigue una escala estricta de 4px/8px para ritmo vertical y alineación precisa en listas y filas.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  3xl: 48px
  page-x: 20px
  section-y: 28px
```

## Elevation & Depth

La jerarquía se comunica mediante **espacio en blanco, divisores finos (`outline-variant`) y capas tonales planas**, evitando sombras paralelas pesadas o efectos de vidrio (`backdrop-blur`).

- Las listas de canciones, setlists y miembros usan filas limpias separadas por divisores horizontales de 1px, no tarjetas individuales encerradas.
- Las tarjetas selectivas se reservan únicamente para el punto focal principal (por ejemplo, el próximo servicio en Inicio) y usan borde de 1px con fondo `surface-container-low`.
- Los paneles contextuales y `bottom sheets` usan un borde superior nítido y un velo de fondo sólido semitransparente sin desenfoque.

## Shapes

Geometría sobria y funcional: esquinas ligeramente suavizadas que transmiten precisión técnica sin dureza ni exceso de redondez.

```yaml
rounded:
  none: 0px
  sm: 6px
  DEFAULT: 8px
  md: 10px
  lg: 14px
  xl: 20px
  full: 9999px
```

## Motion & Micro-interaction

Las transiciones son inmediatas, silenciosas y funcionales. El feedback táctil responde en 100ms; los paneles contextuales y hojas inferiores entran con desaceleración suave en 220ms. No existen animaciones decorativas ni bucles continuos.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  sheet-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  sheet-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

Toda la interfaz se escribe en **español latinoamericano natural, claro y directo**, sin anglicismos innecesarios ni jerga técnica de base de datos.

- **Tono:** Calmado, cercano y preciso. Ejemplo: *"Próximo servicio"*, *"Tu participación: Teclado"*, *"Todo listo para el domingo"*.
- **Mayúsculas:** Tipo oración (*Sentence case*) en títulos, botones, pestañas y etiquetas.
- **Acciones:** Verbos claros que describen el resultado (*"Abrir Modo Escenario"*, *"Publicar versión oficial"*, *"Invitar integrante"*).
- **Permisos:** Nunca mostrar botones deshabilitados ni controles administrativos a integrantes ordinarios; ocultar lo que no corresponde a su rol para mantener la calma visual.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **List** → `@components/list.html` — `list-single`, `list-two-line`, `list-leading-icon`, `list-trailing-action`, `list-interactive`, `list-interactive-2`
- **Searchbar** → `@components/searchbar.html` — `searchbar-standard`, `searchbar-with-suggestions`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`

## Do's and Don'ts

- **Hacer:** Usar listas limpias con divisores finos para canciones, setlists, agenda y equipo.
- **Hacer:** Mantener una acción dominante clara por pantalla y navegación inferior visible en móvil.
- **No hacer:** Usar tarjetas redondeadas para cada fila, gradientes morados o decorativos, `backdrop-blur`, sombras grandes, gráficos estadísticos innecesarios ni exceso de insignias de estado.
