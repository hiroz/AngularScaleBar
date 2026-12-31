# AngularScaleBar

**[Download the latest release](https://github.com/hiroz/AngularScaleBar/releases/latest)** · [日本語](README.ja.md) · [MIT license](LICENSE)

**AngularScaleBar** is a free PixInsight script (PJSR) that shows scale and orientation in your astrophotos, even after cropping. Draw a bar or circle to show angular size and add optional arrows for celestial north (N) and east (E).

Start with a plate-solved image. The script calculates the scale and compass directions at their respective positions. By default, it draws on a new image and leaves the original untouched.

![Comet C/2026 A2 with north and east arrows at the bottom left and a 10′ scale bar at the bottom right](images/sample.jpg)

*Comet C/2026 A2, 39.1′ × 27.4′ field of view. The bar at lower right spans 10 arcminutes. The stars appear as trails because the frames were aligned on the comet.*

## Installation

Requires **PixInsight 1.9.4 or later** (V8 runtime). Tested on 1.9.6.

1. Open the [latest release](https://github.com/hiroz/AngularScaleBar/releases/latest). Under **Assets**, download the ZIP whose name starts with `AngularScaleBar-v` (for example, `AngularScaleBar-v1.1.0.zip`).
2. Extract it to a folder you want to keep. In PixInsight, open **Script → Feature Scripts… → Add**.
3. Select the folder containing `AngularScaleBar.js` and click **Done**. The script is now available under **Script → Render → AngularScaleBar**.

**Updating?** Replace `AngularScaleBar.js` in the registered folder with the file from the new ZIP.

<details>
<summary>Run once without adding a menu entry</summary>

In the Process Console, run this command using the path to the extracted script.

```
run -x=auto "/path/to/AngularScaleBar/AngularScaleBar.js"
```

</details>

## Usage

1. Open your image. If it has no astrometric solution, run **Script → Astrometry → ImageSolver** first.
2. Run **Script → Render → AngularScaleBar**. Check the target image, pixel scale and field of view at the top of the dialog.
3. To match the comet example, choose **Length → 10′**, **Style → Bar** and **Scale position → Bottom right**.
4. Set **Compass (N/E) → Bottom left** to add the arrows. The compass is off by default.
5. Leave **Create a new image** checked and click **OK**. The new image keeps the original's astrometric solution and FITS keywords.

![AngularScaleBar dialog in PixInsight with a 10′ bar at bottom right and the compass at bottom left](images/dialog.png)

For a circle, choose **Style → Circle (diameter)**. The selected length is the diameter. The Process Console reports the length in pixels and the output image ID (normally `<original ID>_scale`). For a bar, it also reports the angular separation measured between the endpoints.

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

The pixel length shown in the dialog is an estimate at the center of the image. AngularScaleBar uses the image's astrometric solution at the chosen position, including any spline distortion correction, to draw the final scale.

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
