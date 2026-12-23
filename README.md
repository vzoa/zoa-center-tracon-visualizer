# ZOA Center and Tracon Airspace Visualizer

A web-based visualization tool for Oakland Center (ZOA) and TRACON airspace, built with SolidJS, Mapbox GL, and TailwindCSS.

## Overview

This application provides an interactive visualization of the Oakland Center (ZOA) and TRACON airspace, allowing users to explore and understand the airspace structure.

This application combines the Oakland Center (ZOA) and TRACON airspace visualizers into a single application. Base repositories:

- [ZOA Visualizer](https://github.com/vzoa/ZoaVisualizer)
- [ZOA NCT Visualizer](https://github.com/vzoa/NctVisualizer)

## Features

- Interactive map visualization using Mapbox GL
- Airspace sector display with customizable colors
- Configuration switching for different flow states (SFOW/SFOE, airport configs)
- Shareable URLs - copy a link that restores your current sector and configuration state
- Embeddable maps - a link that shows only a labelled Low, High or TRACON map, for use on a website
- Persistent state saved to browser localStorage
- SolidJS-powered interface with TailwindCSS styling

## Installation

```bash
pnpm install
```

## Usage

### Development

Start the development server:

```bash
pnpm run dev
# or
pnpm start
```

This will launch the application in development mode.

### Building for Production

```bash
pnpm run build
```

This creates a production-ready build in the `dist` directory.

### Previewing the Production Build

```bash
pnpm run serve
```

## Embedding a map

1. Set up the map: check sectors, combine them, and pick the map style, base maps and north reference.
2. Select **Low** or **High** (Center tab) or **Altitudes** (TRACON tab) at the bottom of the sidebar.
3. Click **Embed** in the top bar to copy the link, and use it in an iframe:

```html
<iframe src="https://<visualizer host>/?embed=high&amp;s=..." width="800" height="500" style="border: 0"></iframe>
```

The link shows only that map, without menus or buttons, zoomed to fit its sectors. It doesn't read or change the visitor's own saved settings. To turn an existing share link into an embed link, add `&embed=low`, `&embed=high` or `&embed=tracon`; it then uses the default map style and base maps.

## Technologies

- [SolidJS](https://solidjs.com) - UI framework
- [Vite](https://vitejs.dev) - Build tool
- [Mapbox GL](https://docs.mapbox.com/mapbox-gl-js/api/) - Map visualization
- [TailwindCSS](https://tailwindcss.com) - Styling

## License

MIT

## Authors

- Ken Greim
- Philippe Dellaert
