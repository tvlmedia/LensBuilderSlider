# Lens Builder Slider

Open `index.html` in a browser. No installation or server is required. Changes are saved automatically in local browser storage and restored when you reload the same page in the same browser profile.

The diagram shows a meridional cross-section with two ray bundles from infinity. Use the sliders or enter values directly to edit the lens radii, thicknesses, diameters, and air gaps. A positive radius has its center of curvature toward the sensor. Enter 0 for a flat surface. Curved surfaces support signed radii down to 1 mm in magnitude. Each lens starts at 24 mm in diameter. A spherical surface cannot extend farther from the axis than its radius, so if either radius limits the requested diameter, the lens card shows the effective diameter used for drawing and ray tracing. Use **Add element** to append a lens and **Remove element** on its card to delete it. Keep at least one lens element in the design. Set **Air gap** to 0 mm to let neighboring surfaces meet, provided their profiles do not overlap. The cards follow the optical order from left to right. Use the arrow buttons to reorder the lens and iris cards.

Move the **Iris** card with its arrow buttons to place it before, between, or after the lenses. Between lenses, set **Air gap to iris** on the preceding lens and **Air gap to next element** on the Iris card. Both distances are measured along the optical axis from the adjacent lens vertices. When the iris follows the last lens, use **Air gap to iris** on that lens card to set the clearance from the rearmost point of the glass to the iris plane. If there is insufficient clearance for the iris, increase the air gap.

Sensor distance is measured from the vertex of the final lens surface. Use **Set to focus** to move the sensor to the crossing of the two inner on-axis rays. The sensor height determines the length of the sensor line in the cross-section.

Choose each element's glass from the **Glass** menu. The SCHOTT presets use refractive indices at 587.6 nm from the original Lens Builder catalog. The raytrace uses that single wavelength. Both elements start with generic glass at an index of 1.52.

The T-stop estimate uses the paraxial entrance pupil and 90% light transmission. Numeric fields accept both a decimal point and a decimal comma.

Use **Copy JSON** to copy the current design in Lens Builder’s sequential surface format. The export includes the object, lens surfaces, iris, and image plane. If clipboard access is unavailable, the JSON opens for manual copying.

Use **Export Zemax** to download a sequential `.zmx` file for the original Lens Builder, or **Copy Zemax** to paste the same text into its Zemax import dialog. It includes the current stop, image distance, and on-axis and off-axis fields at 587.6 nm. Generic glass is represented as an approximate model glass at n = 1.52. The image surface carries the sensor semi-height. Select the corresponding rectangular sensor preset in the receiving app.

Use **Paste JSON** or **Paste Zemax** to replace the current design with a sequential spherical prescription. Slider uses the smaller clear aperture when the two faces of an element have different apertures. Glasses outside the built-in catalog require explicit refractive index and Abbe values. For ZMX files without a matching sensor preset, choose the sensor manually.

**Auto-edge to rays** sets each hit element’s diameter from the largest ray height on either face, plus 0.5 mm radial clearance, rounded to the nearest 0.5 mm of diameter. The button first widens any interfering air gaps, then traces the on-axis and off-axis bundles for the fit. It checks clearance once more after fitting the diameters. Diameter remains editable. The effective diameter is capped to maintain at least 1 mm edge thickness. Lens-to-lens and lens-to-iris collisions are reported in the diagram.

Each lens has a straight rim at its effective semi-diameter. The rim joins the front and rear faces. Rays that hit the rim or miss the clear aperture are vignetted individually.

Zemax export writes the effective clear semi-diameters as explicit circular apertures (`CLAP`) and sets the system aperture to Slider’s calculated entrance-pupil diameter (`ENPD`). This keeps importers that calculate automatic semi-diameters from replacing the lens apertures.
