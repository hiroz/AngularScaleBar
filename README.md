# AngularScaleBar

English | [日本語](README.ja.md)

![Comet C/2026 A2 with north and east arrows at the bottom left and a 10′ scale bar at the bottom right](images/sample.jpg)

*Comet C/2026 A2 with the N/E compass and a 10′ scale bar. The stars appear as trails because the frames were aligned on the comet.*

A PixInsight script (PJSR) that draws an angular scale, such as 1°, on plate-solved astrophotos. The scale can be a bar or a circle. You can also add arrows pointing to celestial north (N) and east (E).

The length is measured on the sky using the image's astrometric solution (from ImageSolver, for example), not calculated from an average pixel scale. The scale is therefore correct at the position where it is drawn, including with solutions that contain distortion correction (splines).

## Requirements

- PixInsight 1.9.4 or later (V8 runtime). Tested on 1.9.6.
- The target image must have an astrometric solution. Plate-solve it first, for example with ImageSolver.

## Installation

1. Put this repository in any folder.
2. In PixInsight, open **Script > Feature Scripts…**.
3. Click **Add**, select the folder that contains `AngularScaleBar.js`, and click **Done**.
4. The script appears as **Script > Render > AngularScaleBar**.

To run it without adding it to the menu, enter this in the Process Console:

```
run -x=auto "/path/to/AngularScaleBar/AngularScaleBar.js"
```

## Usage

1. Open a plate-solved image.
2. Run **Script > Render > AngularScaleBar**. The active image is selected as the target.
3. The top of the dialog shows the image scale (″/px), the field of view, and the selected length in pixels.
4. Set the scale length and position. To add direction arrows, choose a position under **Placement → Compass (N/E)**.
5. Click **OK**.

By default, the original image is not changed. The script draws the scale on a new image named `<original ID>_scale`, which keeps the astrometric solution and FITS keywords of the original.

The length used, in pixels, and the angle measured back on the sky are written to the Process Console.

## Options

| Option | Description | Default |
| --- | --- | --- |
| Length | Length of the scale: 10°, 5°, 2°, 1°, 30′, 20′, 15′, 10′, 5′, 2′ or 1′ | 1° |
| Style | `Bar` (a horizontal bar) or `Circle (diameter)` (a circle whose diameter is the selected angle) | Bar |
| Use a shorter length if it does not fit | If the selected length does not fit in the image, use the longest one that does, up to 40% of the image width for a bar or 40% of the shorter side for a circle | On |
| Show label | Show the scale label, such as "1°". The N and E labels stay visible when the compass is on | On |
| Scale position | Bottom left, bottom center, bottom right, top left, top center or top right | Bottom left |
| Compass (N/E) | Off or any of the six positions, independent of the scale | Off |
| Margin | Distance from the image edges, as a percentage of the shorter side (0–20%) | 3% |
| Color | Color of the lines and text | White |
| Outline | Outline for visibility: black around light colors, white around dark colors | On |
| Line width (px) | Line thickness. `Auto` uses the shorter side ÷ 400 (at least 2 px) | Auto |
| Font size (px) | Text size. `Auto` uses the shorter side ÷ 28 (at least 14 px) | Auto |
| Create a new image | Draw on a new image. When off, the script draws directly on the original (this can be undone) | On |
| Apply the screen stretch (STF) to the new image | Apply the current STF permanently to the pixels of the new image | Off |

PixInsight saves these settings and restores them the next time you run the script.

## Compass

![Compass pointing north toward the upper right and east toward the upper left, next to a 10′ scale bar](images/compass.png)

The arrows show celestial north (increasing declination) and east (increasing right ascension). The script calculates each direction separately at the point where the arrows meet, so the compass follows the local orientation even in rotated or mirrored images. The arrow lengths have no angular meaning.

The compass uses the same color, outline, line width and font size as the scale. If the two would overlap, the compass moves toward the inside of the image. The scale stays in place.

## Linear images and STF

When you draw on a linear image, the new image inherits the original's STF. It looks the same on screen, but its pixels are still linear.

To export the result as a JPEG or similar for sharing, turn on **Apply the screen stretch (STF) to the new image**. The pixels of the new image will then match what you see on screen. You do not need this option for an image that is already stretched.

## How the length is determined

- **Bar**: The script converts the two ends of a horizontal line at the chosen position to celestial coordinates and calculates their angular separation with the haversine formula. It then finds the length that gives the selected angle by bisection.
- **Circle**: The script calculates 180 points at the same angular distance from the center (a small circle on the sky), converts them back to image coordinates, and draws them as a polygon.
- Away from the image center, the same 1° can span slightly more pixels because of the projection. This is correct.

## Notes

- Drawing directly on a grayscale image (with **Create a new image** off) converts it to RGB so that colored lines can be drawn.
- If even 1′ does not fit in a very narrow field, the script also tries shorter lengths from 30″ down to 1″.

## Changelog

- 1.1.0 — Added an optional N/E compass with independent placement.
- 1.0.0 — Initial release

## License

[MIT License](LICENSE)
