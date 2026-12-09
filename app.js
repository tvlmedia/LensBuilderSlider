"use strict";

// SCHOTT d-line indices and Abbe numbers from the Lens Builder catalog.
const glasses = {
  "Generic glass": { nd: 1.52, vd: 1e6 },
  "N-BK7": { nd: 1.5168, vd: 64.17 },
  "N-BAK4": { nd: 1.56883, vd: 55.98 },
  "N-SK16": { nd: 1.62041, vd: 60.32 },
  "N-PK52A": { nd: 1.497, vd: 81.61 },
  "N-F2": { nd: 1.62005, vd: 36.43 },
  "N-SF5": { nd: 1.67271, vd: 32.25 },
  "N-SF6": { nd: 1.80518, vd: 25.36 },
  "N-SF10": { nd: 1.72828, vd: 28.53 },
  "N-SF11": { nd: 1.78472, vd: 25.68 },
  "N-LAK22": { nd: 1.65113, vd: 55.89 },
  "N-LASF9": { nd: 1.85025, vd: 32.17 },
};
const defaultDiameter = 24;
const minDiameter = 1;
const maxDiameter = 120;
const diameterNotes = new Map();
const transmission = 0.9;
const overlapTolerance = 1e-8;
const irisItem = { id: "iris" };
const assembly = [
  irisItem,
  { id: 1, glass: "Generic glass", front: 20, back: -20, thickness: 8, diameter: defaultDiameter },
  { id: 2, glass: "Generic glass", front: -12, back: -25, thickness: 5, diameter: defaultDiameter },
];
const airGaps = [{ width: 3 }];
let nextElementId = 3;
const formats = {
  "Full frame": [36, 24],
  "APS-C": [23.6, 15.7],
  "Micro Four Thirds": [17.3, 13],
  "Super 35": [24.9, 14],
  "ARRI Alexa Mini (S35)": [28.25, 18.17],
  "ARRI Alexa Mini LF (LF)": [36.7, 25.54],
  "Sony VENICE (FF)": [36, 24],
  "Fuji GFX (MF)": [43.8, 32.9],
  "IMAX 15/70 (70mm)": [70.41, 56.62],
  "65mm Film (5-perf)": [52.15, 23.07],
  "ARRI ALEXA 265": [54.12, 25.58],
  "Sony VENICE 65": [53.75, 35.83],
};
const settings = { aperture: 16, angle: 12, sensorDistance: 25 };
const rearIrisGap = { width: 0.1 };
const frontIrisX = -3;
const sensor = document.querySelector("#sensor");
const saveStatus = document.querySelector("#save-status");
const storageKey = "lens-builder-slider.design.v1";
const canvas = document.querySelector("#diagram");
const ctx = canvas.getContext("2d");
const focal = document.querySelector("#focal");
const tstop = document.querySelector("#tstop");
const status = document.querySelector("#status");
const controls = document.querySelector("#controls");
const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const sensorFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const mm = value => format.format(value) + " mm";
const sensorSize = (width, height) =>
  sensorFormat.format(width) + " × " + sensorFormat.format(height) + " mm";
const radius = power => power === 0 ? 0 : 1000 / power;
const maxCurvature = 1000;
const inputFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3, useGrouping: false });

for (const [name, [width, height]] of Object.entries(formats)) {
  sensor.add(new Option(name + " · " + sensorSize(width, height), name));
}

function restoreDesign() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(storageKey));
  } catch {
    return false;
  }
  if (!saved || !Array.isArray(saved.assembly) || !Array.isArray(saved.airGaps) ||
      !Object.hasOwn(formats, saved.sensor) || !saved.settings) return false;

  const lenses = saved.assembly.filter(item => item?.id !== irisItem.id);
  if (lenses.length < 1 || saved.assembly.length !== lenses.length + 1 ||
      saved.airGaps.length !== lenses.length - 1 ||
      !lenses.every(lens => Number.isSafeInteger(lens?.id) && (Object.hasOwn(glasses, lens.glass) ||
          (typeof lens.glass === "string" && lens.customGlass?.nd > 1 &&
            Number.isFinite(lens.customGlass.nd) && lens.customGlass.vd > 0 && Number.isFinite(lens.customGlass.vd))) &&
        [lens.front, lens.back, lens.thickness].every(Number.isFinite) &&
        (lens.diameter === undefined ||
          (Number.isFinite(lens.diameter) && lens.diameter >= minDiameter && lens.diameter <= maxDiameter))) ||
      !saved.airGaps.every(gap => Number.isFinite(gap?.width)) ||
      !Object.keys(settings).every(key => Number.isFinite(saved.settings[key]))) return false;

  const savedIris = saved.assembly.find(item => item.id === irisItem.id);
  if (Number.isFinite(savedIris.offset)) irisItem.offset = savedIris.offset;
  for (const lens of lenses) {
    lens.diameter ??= defaultDiameter;
    lens.thickness = Math.max(1, lens.thickness);
  }
  assembly.splice(0, assembly.length, ...saved.assembly.map(item => item.id === irisItem.id ? irisItem : item));
  airGaps.splice(0, airGaps.length, ...saved.airGaps);
  Object.assign(settings, saved.settings);
  if (Number.isFinite(saved.rearIrisGap) && saved.rearIrisGap >= 0) {
    rearIrisGap.width = saved.rearIrisGap;
  }
  nextElementId = Math.max(...lenses.map(lens => lens.id)) + 1;
  sensor.value = saved.sensor;
  return true;
}

function updateDesign() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      assembly, airGaps, settings, sensor: sensor.value, rearIrisGap: rearIrisGap.width,
    }));
    saveStatus.hidden = true;
  } catch {
    saveStatus.hidden = false;
  }
  draw();
}

const restored = restoreDesign();

function panel(name) {
  const box = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = name;
  box.append(legend);
  controls.append(box);
  return box;
}

function slider(box, state, key, name, min, max, step, unit = "mm", isRadius = false) {
  if (!isRadius) {
    min = Math.min(min, state[key]);
    max = Math.max(max, state[key]);
  }
  const row = document.createElement("div");
  row.className = "parameter";
  const label = document.createElement("label");
  const field = document.createElement("input");
  const id = box.firstElementChild.textContent + "-" + key;
  field.id = id.replaceAll(" ", "-");
  label.htmlFor = field.id;
  label.textContent = name;
  field.type = "text";
  field.inputMode = "decimal";
  field.title = isRadius ? "Radius in mm. Enter 0 for a flat surface or a signed radius of at least 1 mm in magnitude." : name + " in " + unit;
  const entry = document.createElement("div");
  entry.className = "entry";
  const units = document.createElement("span");
  units.textContent = unit;
  entry.append(field, units);

  const range = document.createElement("input");
  range.type = "range";
  Object.assign(range, { min, max, step });
  range.setAttribute("aria-label", name);
  const displayValue = () => isRadius ? radius(state[key]) : state[key];
  function sync(updateField = true) {
    if (!isRadius) {
      range.min = min = Math.min(min, state[key]);
      range.max = max = Math.max(max, state[key]);
    }
    range.value = isRadius ? max * Math.cbrt(state[key] / maxCurvature) : state[key];
    range.setAttribute("aria-valuetext", inputFormat.format(displayValue()) + " " + unit);
    if (updateField) field.value = inputFormat.format(displayValue());
  }
  sync();
  range.addEventListener("input", () => {
    const position = range.valueAsNumber;
    state[key] = isRadius ? maxCurvature * (position / max) ** 3 : position;
    sync();
    updateDesign();
  });
  field.addEventListener("input", () => {
    const raw = field.value.trim().replace(",", ".");
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw)) return;
    const value = Number(raw);
    const next = isRadius && value !== 0 ? 1000 / value : value;
    const inRange = isRadius ? Math.abs(next) <= maxCurvature : next >= min && next <= max;
    if (!Number.isFinite(next) || !inRange) return;
    state[key] = next;
    sync(false);
    updateDesign();
  });
  field.addEventListener("blur", () => sync());
  field.addEventListener("keydown", event => {
    if (event.key === "Enter") field.blur();
  });
  row.append(label, entry, range);
  box.append(row);
  return sync;
}

function renderAssembly(focusId) {
  diameterNotes.clear();
  controls.querySelectorAll(".assembly-item").forEach(box => box.remove());
  const irisIndex = assembly.indexOf(irisItem);
  const irisGap = airGaps[irisIndex - 1];
  if (irisGap && irisItem.offset === undefined) {
    const profile = surfaces();
    const irisX = irisPlane(profile, irisIndex * 2);
    if (irisX !== null) irisItem.offset = irisX - profile[irisIndex * 2 - 1].x;
  }
  const gapToIris = {
    get width() { return irisItem.offset ?? irisGap.width / 2; },
    set width(value) {
      irisGap.width = value + gapAfterIris.width;
      irisItem.offset = value;
    },
  };
  const gapAfterIris = {
    get width() {
      return irisGap ? Math.max(0, irisGap.width - gapToIris.width) : -(irisItem.offset ?? frontIrisX);
    },
    set width(value) {
      if (irisGap) {
        irisItem.offset = gapToIris.width;
        irisGap.width = irisItem.offset + value;
      } else irisItem.offset = -value;
    },
  };
  let lensIndex = 0;
  assembly.forEach((element, index) => {
    const isIris = element === irisItem;
    const name = isIris ? "Iris" : "Element " + (lensIndex + 1);
    const box = panel(name);
    box.className = "assembly-item";
    controls.insertBefore(box, rays);
    const order = document.createElement("div");
    order.className = "order";
    for (const [offset, text, direction] of [[-1, "←", "left"], [1, "→", "right"]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.setAttribute("aria-label", "Move " + name + " " + direction);
      const target = index + offset;
      button.disabled = target < 0 || target >= assembly.length;
      button.addEventListener("click", () => {
        delete irisItem.offset;
        [assembly[index], assembly[target]] = [assembly[target], assembly[index]];
        renderAssembly(element.id);
        updateDesign();
      });
      order.append(button);
      if (element.id === focusId && !button.disabled) queueMicrotask(() => button.focus());
    }
    box.append(order);

    if (isIris) {
      slider(box, settings, "aperture", "Opening diameter", 2, 24, 0.1);
      if (assembly[index + 1]) slider(box, gapAfterIris, "width", "Air gap to next element", 0, 28, 0.1);
      return;
    }

    const gapIndex = lensIndex++;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove element";
    remove.setAttribute("aria-label", "Remove " + name.toLowerCase());
    remove.disabled = airGaps.length === 0;
    remove.title = remove.disabled ? "Keep at least one lens element" : "";
    remove.addEventListener("click", () => {
      delete irisItem.offset;
      assembly.splice(index, 1);
      airGaps.splice(Math.min(gapIndex, airGaps.length - 1), 1);
      renderAssembly();
      updateDesign();
      document.querySelector("#add-element").focus();
    });
    order.append(remove);

    const glassLabel = document.createElement("label");
    glassLabel.className = "glass";
    glassLabel.textContent = "Glass";
    const glassSelect = document.createElement("select");
    for (const [glassName, { nd }] of Object.entries(glasses)) {
      glassSelect.add(new Option(glassName + " · " + nd, glassName));
    }
    const customOption = element.customGlass
      ? new Option(element.glass + " · " + element.customGlass.nd, element.glass) : null;
    if (customOption) glassSelect.add(customOption);
    glassSelect.value = element.glass;
    glassSelect.addEventListener("change", () => {
      element.glass = glassSelect.value;
      delete element.customGlass;
      customOption?.remove();
      updateDesign();
    });
    glassLabel.append(glassSelect);
    box.append(glassLabel);
    slider(box, element, "front", "Front radius", -100, 100, 0.01, "mm", true);
    slider(box, element, "back", "Rear radius", -100, 100, 0.01, "mm", true);
    slider(box, element, "thickness", "Thickness", 1, 18, 0.1);
    slider(box, element, "diameter", "Diameter", minDiameter, maxDiameter, 0.1);
    const diameterNote = document.createElement("p");
    diameterNote.className = "diameter-note";
    box.append(diameterNote);
    diameterNotes.set(element.id, diameterNote);
    const gap = airGaps[gapIndex];
    if (assembly[index + 1] === irisItem) {
      slider(box, gap ? gapToIris : rearIrisGap, "width", "Air gap to iris", 0, 28, 0.1);
    } else if (gap) {
      slider(box, gap, "width", "Air gap", 0, 28, 0.1);
    }
  });
}

document.querySelector("#add-element").addEventListener("click", () => {
  const element = { id: nextElementId++, glass: "Generic glass", front: 10, back: -10, thickness: 5, diameter: defaultDiameter };
  if (assembly.at(-1) === irisItem) delete irisItem.offset;
  assembly.push(element);
  airGaps.push({ width: 3 });
  renderAssembly(element.id);
  updateDesign();
});

const rays = panel("Ray bundles");
const syncAngle = slider(rays, settings, "angle", "Field angle", 0, 25, 1, "°");
const sensorPanel = panel("Sensor position");
const syncDistance = slider(sensorPanel, settings, "sensorDistance", "Distance from last surface", 3, 250, 0.1);
const refocus = document.createElement("button");
refocus.type = "button";
refocus.textContent = "Set to focus";
sensorPanel.append(refocus);
function focusSensor() {
  const profile = surfaces();
  const distance = centerRayFocus(profile, rayLayout(profile));
  if (distance === null) return;
  settings.sensorDistance = distance;
  syncDistance();
}
refocus.addEventListener("click", () => {
  focusSensor();
  updateDesign();
});
if (!restored) focusSensor();
renderAssembly();

function surfaces() {
  let x = 0;
  return assembly.filter(element => element !== irisItem).flatMap((element, index) => {
    const frontRadius = radius(element.front);
    const rearRadius = radius(element.back);
    const requestedHeight = element.diameter / 2;
    let height = Math.min(requestedHeight, Math.abs(frontRadius) || Infinity, Math.abs(rearRadius) || Infinity);
    let diameterLimit = height < requestedHeight ? "surface radius" : "";
    const edgeThickness = y => element.thickness + sag(rearRadius, y) - sag(frontRadius, y);
    if (edgeThickness(height) < 1) {
      // The difference between the two spherical sags is monotonic.
      let low = 0;
      let high = height;
      for (let iteration = 0; iteration < 40; iteration++) {
        const middle = (low + high) / 2;
        if (edgeThickness(middle) >= 1) low = middle;
        else high = middle;
      }
      height = low < 1e-6 ? 0 : low;
      diameterLimit = "1 mm minimum edge thickness";
    }
    const front = { x, r: frontRadius, n: (element.customGlass ?? glasses[element.glass]).nd, height, diameterLimit, elementId: element.id };
    x += element.thickness;
    const back = { x, r: rearRadius, n: 1, height, elementId: element.id };
    const rim = { from: front.x + sag(front.r, height), to: back.x + sag(back.r, height) };
    front.rim = rim;
    back.rim = rim;
    x += airGaps[index]?.width ?? 0;
    return [front, back];
  });
}

function sag(r, y) {
  return r === 0 ? 0 : y * y / (r * (1 + Math.sqrt(Math.max(0, 1 - (y / r) ** 2))));
}

function propagate(profile, height = 1, slope = 0) {
  let x = 0;
  let n = 1;
  let inputLimit = Infinity;
  for (const surface of profile) {
    height += (surface.x - x) * slope / n;
    if (surface.height !== undefined && height !== 0) inputLimit = Math.min(inputLimit, surface.height / Math.abs(height));
    if (surface.r) slope -= height * (surface.n - n) / surface.r;
    x = surface.x;
    n = surface.n;
  }
  return { height, slope, x, inputLimit };
}

function paraxial(profile) {
  const { height, slope, x } = propagate(profile);
  return { focalLength: -1 / slope, focus: x - height / slope };
}

function irisPlane(profile, stopIndex) {
  if (stopIndex === 0) return irisItem.offset ?? frontIrisX;
  const rear = profile[stopIndex - 1];
  const left = rear.x + Math.max(0, sag(rear.r, rear.height));
  if (stopIndex === profile.length) return left + rearIrisGap.width;
  const front = profile[stopIndex];
  const right = front.x + Math.min(0, sag(front.r, front.height));
  if (irisItem.offset !== undefined) {
    const x = rear.x + irisItem.offset;
    return x >= rear.x - 1e-8 && x <= front.x + 1e-8 ? x : null;
  }
  return right > left ? (left + right) / 2 : null;
}

function buildLensJson() {
  const profile = surfaces();
  const { stopIndex, irisX, end: imageX, overlaps, pupilDiameter } = rayLayout(profile);
  if (overlaps.length) throw new Error(overlaps[0]);
  if (profile.some(surface => surface.height === 0)) throw new Error("A lens has no usable diameter.");
  if (irisX === null) throw new Error("The air gap is too narrow for the iris.");
  if (irisX > imageX) throw new Error("Move the iris in front of the sensor before copying.");

  const [width, height] = formats[sensor.value];
  const lensRows = profile.map((surface, index) => {
    const isFront = index % 2 === 0;
    const element = isFront && assembly.find(item => item.id === surface.elementId);
    return {
      x: surface.x, R: surface.r, ap: surface.height,
      glass: element ? element.glass.toUpperCase() : "AIR",
      nd: element ? surface.n : null,
      vd: element ? (element.customGlass ?? glasses[element.glass]).vd : null,
      surfaceLabel: "L" + (Math.floor(index / 2) + 1) + (isFront ? " FRONT" : " REAR"),
    };
  });
  const special = (type, x, ap) => ({ type, x, R: 0, ap, glass: "AIR", nd: null, vd: null, surfaceLabel: type });
  lensRows.splice(stopIndex, 0, special("STOP", irisX, settings.aperture / 2));
  lensRows.unshift(special("OBJ", lensRows[0].x, Math.max(60, ...profile.map(surface => surface.height))));
  lensRows.push(special("IMS", imageX, height / 2));

  const notes = ["Exported from Lens Builder Slider. Dimensions are in mm."];
  if (lensRows.some(row => row.glass === "GENERIC GLASS")) {
    notes.push("Generic glass uses n = 1.52. Its high placeholder Abbe number approximates the constant index in Slider.");
  }

  return {
    name: "Lens Builder Slider design",
    notes,
    surfaces: lensRows.map(({ x, type = null, ...surface }, index) => ({
      type: type ?? String(index),
      ...surface,
      surfaceLabelAuto: true,
      t: index + 1 < lensRows.length ? lensRows[index + 1].x - x : 0,
      ap_optical: surface.ap,
      ap_mech: type === "IMS" ? surface.ap : null,
      originalGlass: surface.glass,
      stop: type === "STOP",
      vx: x,
    })),
    sensor: { name: sensor.value, width, height },
    fieldAngleDeg: settings.angle,
    entrancePupilDiameter: pupilDiameter,
    import_options: {
      use_same_ap_for_optics_and_mechanics: true,
      preserve_optical_apertures: true,
      preserve_ims_aperture: true,
    },
    focus: { mode: "manual", mechanism: "move-ims", shiftMm: 0, autoRefocusOnDistanceChange: false },
  };
}

async function copyExport(format, buildText) {
  const message = document.querySelector("#export-status");
  let text;
  try {
    text = buildText();
  } catch (error) {
    message.textContent = error.message;
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    message.textContent = format + " copied.";
  } catch {
    const dialog = document.querySelector("#copy-dialog");
    const field = dialog.querySelector("textarea");
    dialog.querySelector("#copy-title").textContent = "Copy " + format + " manually";
    field.setAttribute("aria-label", format + " export text");
    message.textContent = "";
    field.value = text;
    dialog.showModal();
    field.focus();
    field.select();
  }
}

document.querySelector("#copy-json").addEventListener("click", () =>
  copyExport("JSON", () => JSON.stringify(buildLensJson(), null, 2)));
document.querySelector("#copy-zemax").addEventListener("click", () =>
  copyExport("Zemax", buildZemaxText));

function buildZemaxText() {
  const design = buildLensJson();
  const lines = [
    "MODE SEQ",
    "NAME " + design.name,
    "UNIT MM",
    "GCAT SCHOTT",
    "ENPD " + design.entrancePupilDiameter,
    "WAVM 1 0.5876 1",
    "PWAV 1",
    "FTYP 0",
    "YFLN 0 " + design.fieldAngleDeg,
    "FWGN 1 1",
  ];
  for (const [index, surface] of design.surfaces.entries()) {
    lines.push(
      "SURF " + index,
      "  TYPE STANDARD",
      "  CURV " + (surface.R === 0 ? 0 : 1 / surface.R),
      "  DISZ " + (index === 0 ? "INFINITY" : surface.t),
      "  DIAM " + surface.ap_optical,
    );
    if (surface.type !== "OBJ" && surface.type !== "IMS") {
      lines.push("  CLAP 0 " + surface.ap_optical + " 0");
    }
    if (surface.stop) lines.push("  STOP");
    if (surface.glass === "GENERIC GLASS") {
      lines.push("  COMM Generic glass (approximate constant index)",
        "  GLAS ___BLANK 0 0 " + surface.nd + " " + surface.vd);
    } else if (surface.glass !== "AIR" && !Object.hasOwn(glasses, surface.glass)) {
      lines.push("  COMM Original glass: " + surface.glass.replace(/[\r\n]/g, " "),
        "  GLAS ___BLANK 0 0 " + surface.nd + " " + surface.vd);
    } else if (surface.glass !== "AIR") {
      // The original Lens Builder lists the optically equivalent N-BK7HT.
      const catalogName = surface.glass === "N-BK7" ? "N-BK7HT" : surface.glass;
      if (catalogName !== surface.glass) lines.push("  COMM Original glass: " + surface.glass);
      lines.push("  GLAS " + catalogName + " 0 0 " + surface.nd + " " + surface.vd);
    }
  }
  return [...lines, ""].join("\r\n");
}

document.querySelector("#export-zemax").addEventListener("click", () => {
  const message = document.querySelector("#export-status");
  let text;
  try {
    text = buildZemaxText();
  } catch (error) {
    message.textContent = error.message;
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "lens-builder-slider.zmx";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  message.textContent = "Zemax file ready.";
});

function readZemax(text) {
  const rows = [];
  let row;
  let unit = 1;
  let angle;
  for (const line of text.split(/\r?\n/)) {
    const [key, ...args] = line.trim().split(/\s+/);
    const value = Number(args[0]);
    switch (key.toUpperCase()) {
      case "MODE":
        if (args[0]?.toUpperCase() !== "SEQ") throw new Error("Use a sequential Zemax file.");
        break;
      case "UNIT":
        unit = { MM: 1, CM: 10, IN: 25.4, M: 1000 }[args[0]?.toUpperCase()];
        if (!unit) throw new Error("Unsupported Zemax length unit.");
        break;
      case "YFLN":
        angle = Math.max(...args.map(value => Math.abs(Number(value))));
        break;
      case "FTYP":
        if (value !== 0) throw new Error("Only angular Zemax fields are supported.");
        break;
      case "SURF":
        row = { R: 0, t: 0, glass: "AIR" };
        rows.push(row);
        break;
      case "TYPE":
        if (row && args[0]?.toUpperCase() !== "STANDARD") throw new Error("Only STANDARD surfaces are supported.");
        break;
      case "CONI":
        if (row && value !== 0) throw new Error("Aspheric surfaces are unsupported.");
        break;
      case "CURV":
        if (row) row.R = value === 0 ? 0 : 1 / value;
        break;
      case "DISZ":
        if (row) row.t = value;
        break;
      case "DIAM":
        if (row) row.ap = value;
        break;
      case "CLAP":
        if (row) {
          if (args.length > 1 && value !== 0) throw new Error("Annular apertures are unsupported.");
          row.clearAperture = Number(args[1] ?? args[0]);
        }
        break;
      case "GLAS":
        if (row) Object.assign(row, { glass: args[0], nd: Number(args[3]), vd: Number(args[4]) });
        break;
      case "STOP":
        if (row) row.stop = true;
        break;
    }
  }
  if (rows.length < 3) throw new Error("No sequential lens surfaces found.");
  rows[0].t = 0;
  return {
    fieldAngleDeg: angle,
    surfaces: rows.map((surface, index) => ({
      ...surface, type: index === 0 ? "OBJ" : index === rows.length - 1 ? "IMS" : String(index),
      R: surface.R * unit, t: surface.t * unit, ap: (surface.clearAperture ?? surface.ap) * unit,
    })),
  };
}

function readLensDesign(design) {
  const rows = design?.surfaces;
  if (!Array.isArray(rows) || rows[0]?.type !== "OBJ" || rows.at(-1)?.type !== "IMS") {
    throw new Error("Expected a surface list from OBJ to IMS.");
  }
  const lenses = [];
  const gaps = [];
  let front;
  let stop;
  let x = 0;
  let firstX;
  let lastRear = 0;
  for (const row of rows.slice(1, -1)) {
    const { R, t } = row;
    const ap = row.ap_optical ?? row.ap;
    const rawGlass = String(row.glass || "AIR").trim().toUpperCase();
    const isGeneric = rawGlass === "GENERIC GLASS" ||
      (rawGlass === "___BLANK" && row.nd === glasses["Generic glass"].nd && row.vd === glasses["Generic glass"].vd);
    const glass = rawGlass === "N-BK7HT" ? "N-BK7" : isGeneric ? "Generic glass" : rawGlass;
    if (![R, t, ap].every(Number.isFinite) || t < 0 || ap <= 0 ||
        (R !== 0 && Math.abs(R) < 1) || Number(row.conic ?? 0) !== 0 ||
        Object.values(row.aspheric ?? {}).some(value => Number(value) !== 0) ||
        (row.surfaceType && !["STANDARD", "SPHERICAL", "PLANE"].includes(row.surfaceType.toUpperCase()))) {
      throw new Error("Expected valid spherical surfaces with radii of at least 1 mm or planar surfaces.");
    }
    if (front) {
      const thickness = x - front.x;
      const diameter = 2 * Math.min(front.ap, ap);
      if (thickness <= 0 || diameter < minDiameter || diameter > maxDiameter) {
        throw new Error("Lens thickness or diameter is outside the supported range.");
      }
      lenses.push({
        id: lenses.length + 1, glass: front.glass, customGlass: front.customGlass,
        front: front.R ? 1000 / front.R : 0, back: R ? 1000 / R : 0, thickness: Math.max(1, thickness), diameter,
      });
      lastRear = x;
      front = undefined;
    }
    if (row.stop || row.type === "STOP") {
      if (stop || R !== 0 || glass !== "AIR") throw new Error("Use one separate flat iris surface.");
      stop = { index: lenses.length, x, aperture: 2 * ap };
    }
    if (glass !== "AIR") {
      let customGlass;
      if (!Object.hasOwn(glasses, glass)) {
        const nd = row.nd ?? row.glass_nd;
        const vd = row.vd ?? row.glass_vd;
        if (!Number.isFinite(nd) || nd <= 1 || !Number.isFinite(vd) || vd <= 0) {
          throw new Error("Missing refractive index or Abbe number for " + glass + ".");
        }
        customGlass = { nd, vd };
      }
      if (lenses.length) gaps.push({ width: x - lastRear });
      firstX ??= x;
      front = { x, R, ap, glass, customGlass };
    }
    x += t;
  }
  if (front || !lenses.length || !Number.isFinite(x) || x <= lastRear) throw new Error("Expected complete lens elements and a sensor behind them.");

  const items = [...lenses];
  items.splice(stop?.index ?? 0, 0, irisItem);
  let irisOffset;
  let rearGap = 0.1;
  if (stop?.index === 0) irisOffset = stop.x - firstX;
  if (stop && stop.index > 0 && stop.index < lenses.length) {
    const rearX = lenses.slice(0, stop.index).reduce((sum, lens) => sum + lens.thickness, firstX) +
      gaps.slice(0, stop.index - 1).reduce((sum, gap) => sum + gap.width, 0);
    irisOffset = stop.x - rearX;
  }
  if (stop?.index === lenses.length) {
    const last = lenses.at(-1);
    const r = radius(last.back);
    const semi = Math.min(last.diameter / 2, Math.abs(r) || Infinity, Math.abs(radius(last.front)) || Infinity);
    rearGap = stop.x - lastRear - Math.max(0, sag(r, semi));
    if (rearGap < -1e-8) throw new Error("The iris intersects the last lens.");
    rearGap = Math.max(0, rearGap);
  }
  const image = rows.at(-1);
  const matches = ([width, height]) => design.sensor
    ? width === design.sensor.width && height === design.sensor.height
    : Math.abs(height / 2 - (image.ap_optical ?? image.ap)) < 0.001;
  const preset = Object.hasOwn(formats, design.sensor?.name) ? design.sensor.name
    : matches(formats[sensor.value]) ? sensor.value
    : Object.entries(formats).find(([, size]) => matches(size))?.[0] ?? sensor.value;
  const fieldAngles = design.zemax?.fields?.map(field => Math.abs(field.angleDeg)).filter(Number.isFinite) ?? [];
  const angle = Number.isFinite(design.fieldAngleDeg) ? Math.abs(design.fieldAngleDeg)
    : fieldAngles.length ? Math.max(...fieldAngles) : settings.angle;

  return {
    items, gaps, irisOffset, rearGap, preset,
    aperture: stop?.aperture ?? Math.min(24, lenses[0].diameter),
    sensorDistance: x - lastRear,
    angle,
  };
}

const pasteDialog = document.querySelector("#paste-dialog");
const pasteField = pasteDialog.querySelector("textarea");
const pasteStatus = pasteDialog.querySelector("[role=status]");
pasteDialog.querySelector("#cancel-paste").addEventListener("click", () => pasteDialog.close());
for (const [id, label, parse] of [["#paste-json", "JSON", JSON.parse], ["#paste-zemax", "Zemax", readZemax]]) {
  document.querySelector(id).addEventListener("click", () => {
    pasteDialog.querySelector("h2").textContent = "Paste " + label;
    pasteField.value = "";
    pasteStatus.textContent = "";
    pasteDialog.querySelector("form").onsubmit = event => {
      event.preventDefault();
      let imported;
      try {
        imported = readLensDesign(parse(pasteField.value));
      } catch (error) {
        pasteStatus.textContent = error.message;
        return;
      }
      assembly.splice(0, assembly.length, ...imported.items);
      airGaps.splice(0, airGaps.length, ...imported.gaps);
      irisItem.offset = imported.irisOffset;
      rearIrisGap.width = imported.rearGap;
      nextElementId = assembly.length;
      settings.aperture = imported.aperture;
      settings.angle = imported.angle;
      settings.sensorDistance = imported.sensorDistance;
      sensor.value = imported.preset;
      syncAngle();
      syncDistance();
      renderAssembly();
      updateDesign();
      pasteDialog.close();
      document.querySelector("#export-status").textContent = label + " imported.";
    };
    pasteDialog.showModal();
    pasteField.focus();
  });
}

function hit(point, direction, surface) {
  const [x, y] = point;
  const [dx, dy] = direction;
  const { x: vertex, r } = surface;
  if (!r) {
    const t = (vertex - x) / dx;
    return t >= -1e-8 ? [vertex, y + t * dy] : null;
  }
  const offset = x - vertex;
  const b = (offset - r) * dx + y * dy;
  const c = offset * (offset - 2 * r) + y * y;
  const discriminant = b * b - c;
  if (discriminant < 0) return null;
  const root = Math.sqrt(discriminant);
  for (const t of [-b - root, -b + root]) {
    const px = x + t * dx;
    if (t >= -1e-8 && (px - vertex - r) * r <= 0) return [px, y + t * dy];
  }
  return null;
}

function hitRim([x, y], [dx, dy], { rim, height }) {
  if (!rim || height <= 0) return null;
  if (Math.abs(dy) < 1e-12) {
    if (Math.abs(Math.abs(y) - height) > overlapTolerance || x > rim.to) return null;
    return [Math.max(x, rim.from), Math.sign(y) * height];
  }
  const firstEdge = dy > 0 ? -height : height;
  for (const edge of [firstEdge, -firstEdge]) {
    const t = (edge - y) / dy;
    const at = x + t * dx;
    if (t >= 0 && at >= rim.from && at <= rim.to) return [at, edge];
  }
  return null;
}

function trace(profile, stop, y, angle, start, end, onHit) {
  let direction = [Math.cos(angle), Math.sin(angle)];
  let point = [start, y + start * Math.tan(angle)];
  let n = 1;
  const path = [point];
  for (let index = 0; index < profile.length; index++) {
    const surface = profile[index];
    const next = hit(point, direction, surface);
    const insideFace = next && Math.abs(next[1]) <= surface.height + overlapTolerance;
    const rim = hitRim(point, direction, surface);
    if (rim && (!insideFace || rim[0] <= next[0] + overlapTolerance)) {
      if (rim[0] > end) break;
      path.push(rim);
      onHit?.(surface.elementId, Math.abs(rim[1]));
      return path;
    }
    if (!next || (surface !== stop && !insideFace)) {
      // A ray that misses the entire finite element is clipped at its aperture station.
      if (surface.rim && surface.x > point[0] && surface.x < end) {
        path.push([surface.x, point[1] + (surface.x - point[0]) * direction[1] / direction[0]]);
      }
      return path;
    }
    if (next[0] > end) break;
    path.push(next);
    if (surface === stop) {
      if (Math.abs(next[1]) > settings.aperture / 2 + 1e-8) return path;
      point = next;
      continue;
    }
    onHit?.(surface.elementId, Math.abs(next[1]));
    const ny = surface.r ? -next[1] / surface.r : 0;
    const nx = Math.sqrt(Math.max(0, 1 - ny * ny));
    const following = profile[index + 1];
    let nextIndex = surface.n;
    // At a shared interface, refract directly from glass into glass.
    if (surface.n === 1 && following && following.n !== 1 && surface.x === following.x &&
        (surface.r === following.r || Math.abs(next[1]) <= 1e-8) &&
        Math.abs(next[1]) <= following.height + 1e-8) {
      onHit?.(following.elementId, Math.abs(next[1]));
      nextIndex = following.n;
      index++;
    }
    const tangent = (direction[1] * nx - direction[0] * ny) * n / nextIndex;
    if (Math.abs(tangent) >= 1) return path;
    const normal = Math.sqrt(1 - tangent * tangent);
    direction = [normal * nx - tangent * ny, normal * ny + tangent * nx];
    if (direction[0] <= 0) return path;
    point = next;
    n = nextIndex;
  }
  path.push([end, point[1] + (end - point[0]) * direction[1] / direction[0]]);
  return path;
}

function lensOverlap(rear, front) {
  const edge = Math.min(rear.height, front.height);
  return rear.x + sag(rear.r, edge) - (front.x + sag(front.r, edge));
}

function irisOverlap(rear, front, irisX) {
  const opening = settings.aperture / 2;
  const before = rear && rear.height > opening
    ? rear.x + Math.max(sag(rear.r, opening), sag(rear.r, rear.height)) - irisX : 0;
  const after = front && front.height > opening
    ? irisX - (front.x + Math.min(sag(front.r, opening), sag(front.r, front.height))) : 0;
  return { before, after };
}

function clearAirGapOverlaps() {
  let profile = surfaces();
  const irisIndex = assembly.indexOf(irisItem);
  const stopIndex = irisIndex * 2;
  const rear = profile[stopIndex - 1];
  const front = profile[stopIndex];
  const irisX = irisPlane(profile, stopIndex);
  let widened = false;
  const extraClearance = overlap => overlap > overlapTolerance ? overlap + 1e-6 : 0;

  if (front) {
    const gap = airGaps[irisIndex - 1];
    // If the default iris cannot fit, start from the gap midpoint and clear each side.
    const x = irisX ?? (rear.x + front.x) / 2;
    const { before, after } = irisOverlap(rear, front, x);
    const addBefore = extraClearance(before);
    const addAfter = extraClearance(after);
    if (gap && (addBefore || addAfter || irisX === null)) {
      irisItem.offset = x - rear.x + addBefore;
      gap.width += addBefore + addAfter;
      widened = true;
      profile = surfaces();
    } else if (!gap && addAfter) {
      irisItem.offset = x - addAfter;
      widened = true;
    }
  }

  for (let index = 0; index < airGaps.length; index++) {
    const extra = extraClearance(lensOverlap(profile[2 * index + 1], profile[2 * index + 2]));
    if (extra) {
      airGaps[index].width += extra;
      widened = true;
    }
  }
  return widened;
}

function rayLayout(profile) {
  const stopIndex = 2 * assembly.indexOf(irisItem);
  const irisX = irisPlane(profile, stopIndex);
  const stop = { x: irisX, r: 0, n: 1, height: settings.aperture / 2 };
  const rayProfile = [...profile];
  rayProfile.splice(stopIndex, 0, stop);
  const beforeStop = rayProfile.slice(0, stopIndex + 1);
  const pupilScale = irisX === null ? NaN : propagate(beforeStop).height;
  const pupilDiameter = irisX === null ? NaN : 2 * propagate(rayProfile).inputLimit;
  const end = profile.at(-1).x + settings.sensorDistance;
  const irisBeyondSensor = irisX !== null && irisX > end;
  const diagramEnd = irisBeyondSensor ? irisX : end;
  const first = profile[0];
  const frontEdge = Math.min(first.x, first.x + sag(first.r, first.height));
  const start = Math.min(-Math.max(14, (diagramEnd + 14) * 0.16), (irisX ?? 0) - 5, frontEdge - 5);
  const overlaps = [];
  for (let i = 1; i < profile.length - 1; i += 2) {
    const rear = profile[i];
    const front = profile[i + 1];
    if (lensOverlap(rear, front) > overlapTolerance) {
      overlaps.push("Elements " + ((i + 1) / 2) + " and " + ((i + 3) / 2) + " overlap. Reduce a diameter or increase the air gap.");
    }
  }
  if (irisX !== null) {
    const rear = profile[stopIndex - 1];
    const front = profile[stopIndex];
    const { before, after } = irisOverlap(rear, front, irisX);
    const rearCrosses = before > overlapTolerance;
    const frontCrosses = after > overlapTolerance;
    if (rearCrosses || frontCrosses) {
      const elements = [rearCrosses && stopIndex / 2, frontCrosses && stopIndex / 2 + 1].filter(Boolean);
      overlaps.push((elements.length === 1 ? "Element " : "Elements ") + elements.join(" and ") +
        " intersect" + (elements.length === 1 ? "s" : "") + " the iris. Reduce the diameter or adjust the iris gap.");
    }
  }
  const canTrace = overlaps.length === 0 && irisX !== null && !irisBeyondSensor && pupilDiameter > 0;
  return { stopIndex, irisX, stop, rayProfile, beforeStop, pupilScale, pupilDiameter,
    end, diagramEnd, start, irisBeyondSensor, overlaps, canTrace };
}

function bundleStep(layout) {
  return layout.pupilDiameter * 0.99 / 4;
}

function centerRayFocus(profile, layout) {
  if (layout.irisX === null || layout.overlaps.length || !(layout.pupilDiameter > 0)) return null;
  const rear = profile.at(-1);
  const glassEnd = rear.x + Math.max(0, sag(rear.r, rear.height));
  const clearEnd = Math.max(glassEnd, layout.irisX);
  const sampleX = clearEnd + 1;
  // The other inner on-axis ray is its mirror about the optical axis.
  const path = trace(layout.rayProfile, layout.stop, bundleStep(layout), 0, layout.start, sampleX);
  const [x, y] = path.at(-1);
  if (path.length < 2 || x !== sampleX) return null;
  const [previousX, previousY] = path.at(-2);
  const slope = (y - previousY) / (x - previousX);
  if (Math.abs(slope) < 1e-12) return null;
  const focusX = x - y / slope;
  const distance = focusX - rear.x;
  return focusX > clearEnd && distance >= 3 && distance <= 250 ? distance : null;
}

function traceBundles(layout, onPath, onHit) {
  const { beforeStop, pupilScale, rayProfile, stop, start, end } = layout;
  const angle = settings.angle * Math.PI / 180;
  for (const [incidence, color] of [[0, "#76ddf1"], [angle, "#ffba79"]]) {
    const shift = propagate(beforeStop, 0, Math.tan(incidence)).height;
    const center = Math.abs(pupilScale) > 1e-8 ? -shift / pupilScale : 0;
    for (let i = -2; i <= 2; i++) {
      const y = center + i * bundleStep(layout);
      const points = trace(rayProfile, stop, y, incidence, start, end, onHit);
      onPath?.(points, color);
    }
  }
}

document.querySelector("#auto-edge").addEventListener("click", () => {
  const message = document.querySelector("#export-status");
  const widenedBeforeTrace = clearAirGapOverlaps();
  const layout = rayLayout(surfaces());
  if (!layout.canTrace) {
    if (widenedBeforeTrace) renderAssembly();
    updateDesign();
    message.textContent = (widenedBeforeTrace ? "Air gaps widened. " : "") +
      "Auto-edge needs a traceable design. Check the message below the diagram.";
    return;
  }
  const radii = new Map();
  traceBundles(layout, null, (id, y) => radii.set(id, Math.max(radii.get(id) ?? 0, y)));
  for (const element of assembly) {
    if (!radii.has(element.id)) continue;
    const diameter = Math.round(4 * (radii.get(element.id) + 0.5)) / 2;
    element.diameter = Math.min(maxDiameter, Math.max(minDiameter, diameter));
  }
  const widenedAfterFit = clearAirGapOverlaps();
  renderAssembly();
  updateDesign();
  const fitted = radii.size === 0 ? "No rays reached the lenses."
    : "Auto-edge fitted " + radii.size + " of " + (assembly.length - 1) + " lens elements.";
  message.textContent = (widenedBeforeTrace || widenedAfterFit ? "Air gaps widened. " : "") + fitted;
});

function draw() {
  const profile = surfaces();
  const layout = rayLayout(profile);
  const { stopIndex, irisX, pupilDiameter, irisBeyondSensor, overlaps, end, diagramEnd, start } = layout;
  const geometryInvalid = overlaps.length > 0;
  const last = profile.at(-1).x;
  const { focalLength, focus } = paraxial(profile);
  refocus.disabled = centerRayFocus(profile, layout) === null;
  refocus.title = refocus.disabled ? "The inner on-axis rays have no reachable focus." : "Focus the inner on-axis rays";
  focal.textContent = !geometryInvalid && Number.isFinite(focalLength) ? mm(focalLength) : "—";
  tstop.textContent = layout.canTrace && focalLength > 0 && Number.isFinite(focalLength)
    ? "T" + format.format(focalLength / (pupilDiameter * Math.sqrt(transmission)))
    : "—";
  status.textContent = geometryInvalid ? overlaps.join(" ")
    : irisX === null ? "The air gap is too narrow for the iris."
    : irisBeyondSensor ? "The iris is behind the sensor. Reduce the air gap or move the sensor back."
    : pupilDiameter === 0 ? "A lens has no usable diameter. Increase its center thickness or flatten a surface."
    : focalLength <= 0 || focus <= last ? "No real focus behind the lens." : "";
  status.hidden = !status.textContent;
  const [sensorWidth, sensorHeight] = formats[sensor.value];
  canvas.setAttribute("aria-label", "Lens cross-section with on-axis rays and off-axis rays at " +
    settings.angle + " degrees. Sensor " + sensorSize(sensorWidth, sensorHeight) + ".");

  const { width, height } = canvas.getBoundingClientRect();
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

  const lensHeight = Math.max(...profile.map(surface => surface.height));
  const opening = settings.aperture / 2;
  const irisHeight = Math.max(opening, profile[stopIndex - 1]?.height ?? 0, profile[stopIndex]?.height ?? 0) + 2;
  const diagramHeight = 2 * Math.max(sensorHeight / 2, lensHeight, irisX === null ? 0 : irisHeight) + 12;
  const scale = Math.min((width - 36) / (diagramEnd - start + 5), (height - 26) / diagramHeight);
  const origin = (width - (diagramEnd + start) * scale) / 2;
  const px = x => origin + x * scale;
  const py = y => height / 2 - y * scale;

  function path(points, color, fill) {
    ctx.beginPath();
    points.forEach(([x, y], i) => {
      if (i === 0) ctx.moveTo(px(x), py(y));
      else ctx.lineTo(px(x), py(y));
    });
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  ctx.setLineDash([5, 5]);
  path([[start, 0], [diagramEnd + 4, 0]], "#53616e");
  ctx.setLineDash([]);
  for (let i = 0; i < profile.length; i += 2) {
    const left = profile[i];
    const right = profile[i + 1];
    const note = diameterNotes.get(left.elementId);
    note.hidden = !left.diameterLimit;
    note.textContent = note.hidden ? "" : "Effective diameter: " + inputFormat.format(2 * left.height) + " mm (limited by " + left.diameterLimit + ")";
    const face = surface => Array.from({ length: 41 }, (_, j) => {
      const y = surface.height * (j / 20 - 1);
      return [surface.x + sag(surface.r, y), y];
    });
    // At both ends of the faces, the outline follows the straight rim.
    path([...face(left), ...face(right).reverse()], "#7794a7", "#233b4d");
    for (const y of [-left.height, left.height]) {
      path([[left.rim.from, y], [left.rim.to, y]], "#9cb6c6");
    }
  }
  if (layout.canTrace) traceBundles(layout, path);
  ctx.lineWidth = 3;
  if (irisX !== null) {
    for (const side of [-1, 1]) {
      path([[irisX, side * opening], [irisX, side * irisHeight]], "#adcfac");
    }
  }
  path([[end, -sensorHeight / 2], [end, sensorHeight / 2]], "#d3bbff");
}

sensor.addEventListener("change", updateDesign);
new ResizeObserver(draw).observe(canvas);
draw();
