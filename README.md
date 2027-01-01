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
- Side view - a vertical slice through the checked sectors at any point and angle, or along a route
- Shareable URLs - copy a link that restores your current sector and configuration state
- Embeddable maps - a link that shows only a labelled Low, High or TRACON map, for use on a website
- Persistent state saved to browser localStorage, including airports, checked procedures, routes and fixes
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

## Side view

1. Check the sectors to show, then click **Side view** at the top right of the map.
2. Click a point on the map. The panel below the map shows the sectors along the line through that point. L and R mark the same ends on the map and in the panel.
3. Move the slice:

| Control | Effect |
|---|---|
| W / S or up / down arrow | Move the slice forward / back |
| A / D or left / right arrow | Move the point left / right along the slice |
| Q / E | Rotate left / right around the point |
| Drag in the panel | Move the point along the slice |
| Shift + drag in the panel | Rotate around the point |
| Scroll in the panel | Zoom the distance |
| Click the map, or drag the point | Move the point |
| Drag L or R on the map | Rotate around the point |
| Esc | Close the side view |

Center sectors start at the top of the TRACON airspace below them, also where the TRACON sector isn't checked.

### Along a route

1. Add a route in the **Routes** menu, then click the chart icon next to it. The side view opens at the departure airport, 30 NM wide. Only one side view is open at a time.
2. The panel shows the route at its expected altitude, with the checked sectors that it passes through. The horizontal axis is the distance from departure along the route, also around turns. The top is 1,000 ft above the highest point of the route.
3. Move along the route:

| Control | Effect |
|---|---|
| Drag the marker on the map, or click the map | Move to the closest place on the route |
| Drag in the panel | Move along the route |
| D / W or right / up arrow | Move toward the destination |
| A / S or left / down arrow | Move toward the departure |
| Scroll in the panel | Zoom the distance |
| Esc, or the chart icon | Close the side view |

When the SID or STAR has several runways, pick one at the top of the panel. An arrow marks where a published leg ends in radar vectors, and a dashed line where the way to the next fix isn't published. Each route's cruise altitude is in its details in the **Routes** menu.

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
