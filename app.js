"use strict";

const glass = 1.52;
const semiDiameter = 12;
const transmission = 0.9;
const elements = [
  { front: 20, back: -20, thickness: 8, gap: 3 },
  { front: -12, back: -25, thickness: 5 },
];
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
  "65mm Analoog (5-perf)": [52.15, 23.07],
  "ARRI ALEXA 265": [54.12, 25.58],
  "Sony VENICE 65": [53.75, 35.83],
};
const settings = { aperture: 16, angle: 12 };
const sensor = document.querySelector("#sensor");
const canvas = document.querySelector("#diagram");
const ctx = canvas.getContext("2d");
const focal = document.querySelector("#focal");
const tstop = document.querySelector("#tstop");
const status = document.querySelector("#status");
const controls = document.querySelector("#controls");
const format = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 1 });
const sensorFormat = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 });
const mm = value => format.format(value) + " mm";
const sensorSize = (width, height) =>
  sensorFormat.format(width) + " × " + sensorFormat.format(height) + " mm";
const radius = power => power === 0 ? 0 : 1000 / power;
const radiusLabel = power => power === 0 ? "vlak" : mm(radius(power));

for (const [name, [width, height]] of Object.entries(formats)) {
  sensor.add(new Option(name + " · " + sensorSize(width, height), name));
}

function panel(name) {
  const box = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = name;
  box.append(legend);
  controls.append(box);
  return box;
}

function slider(box, state, key, name, min, max, step, display = mm) {
  const label = document.createElement("label");
  const title = document.createElement("span");
  title.textContent = name;
  const value = document.createElement("output");
  const input = document.createElement("input");
  input.type = "range";
  Object.assign(input, { min, max, step, value: state[key] });
  input.setAttribute("aria-label", name);
  function showValue() {
    value.textContent = display(state[key]);
    input.setAttribute("aria-valuetext", value.textContent);
  }
  showValue();
  input.addEventListener("input", () => {
    state[key] = input.valueAsNumber;
    showValue();
    draw();
  });
  label.append(title, value, input);
  box.append(label);
}

elements.forEach((element, index) => {
  const box = panel("Element " + (index + 1));
  slider(box, element, "front", "Radius vóór", -35, 35, 1, radiusLabel);
  slider(box, element, "back", "Radius achter", -35, 35, 1, radiusLabel);
  slider(box, element, "thickness", "Dikte", 1, 18, 0.1);
  if (index < elements.length - 1) {
    slider(box, element, "gap", "Luchtspleet", 0.5, 28, 0.1);
  }
});
const rays = panel("Lichtbundels");
slider(rays, settings, "aperture", "Diafragma", 2, 24, 0.1);
slider(rays, settings, "angle", "Invalshoek", 1, 25, 1, value => value + "°");

function surfaces() {
  let x = 0;
  return elements.flatMap(element => {
    const front = { x, r: radius(element.front), n: glass };
    x += element.thickness;
    const back = { x, r: radius(element.back), n: 1 };
    x += element.gap ?? 0;
    return [front, back];
  });
}

function sag(r, y) {
  return r === 0 ? 0 : y * y / (r * (1 + Math.sqrt(1 - (y / r) ** 2)));
}

function paraxial(profile) {
  // Propagate a parallel unit-height ray using reduced angles.
  let height = 1;
  let slope = 0;
  let x = 0;
  let n = 1;
  for (const surface of profile) {
    height += (surface.x - x) * slope / n;
    if (surface.r) slope -= height * (surface.n - n) / surface.r;
    x = surface.x;
    n = surface.n;
  }
  return { focalLength: -1 / slope, focus: x - height / slope };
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

function trace(profile, y, angle, start, end) {
  let direction = [Math.cos(angle), Math.sin(angle)];
  let point = [start, y + start * Math.tan(angle)];
  let n = 1;
  const path = [point];
  for (const surface of profile) {
    const next = hit(point, direction, surface);
    if (!next || Math.abs(next[1]) > semiDiameter) return path;
    path.push(next);
    const ny = surface.r ? -next[1] / surface.r : 0;
    const nx = Math.sqrt(1 - ny * ny);
    const tangent = (direction[1] * nx - direction[0] * ny) * n / surface.n;
    if (Math.abs(tangent) >= 1) return path;
    const normal = Math.sqrt(1 - tangent * tangent);
    direction = [normal * nx - tangent * ny, normal * ny + tangent * nx];
    if (direction[0] <= 0) return path;
    point = next;
    n = surface.n;
  }
  path.push([end, point[1] + (end - point[0]) * direction[1] / direction[0]]);
  return path;
}

function draw() {
  const profile = surfaces();
  const last = profile.at(-1).x;
  const { focalLength, focus } = paraxial(profile);
  const overlaps = profile.some((surface, index) => {
    const next = profile[index + 1];
    return next && surface.x + sag(surface.r, semiDiameter) >= next.x + sag(next.r, semiDiameter);
  });
  const imagePlane = !overlaps && focalLength > 0 && focus > last + Math.max(0, sag(profile.at(-1).r, semiDiameter));
  const capped = imagePlane && focus > last + 250;
  const end = imagePlane && !capped ? focus : last + (capped ? 250 : 25);
  const start = -Math.max(14, (end + 14) * 0.16);
  focal.textContent = !overlaps && Number.isFinite(focalLength) ? mm(focalLength) : "—";
  tstop.textContent = !overlaps && focalLength > 0 && Number.isFinite(focalLength)
    ? "T" + format.format(focalLength / (settings.aperture * Math.sqrt(transmission)))
    : "—";
  status.textContent = overlaps ? "De lensoppervlakken raken of kruisen elkaar."
    : capped ? "Het scherpstelpunt ligt buiten de tekening."
    : !imagePlane ? "Geen reëel scherpstelpunt achter de lens." : "";
  status.hidden = !status.textContent;
  const [sensorWidth, sensorHeight] = formats[sensor.value];
  canvas.setAttribute("aria-label", "Lensdoorsnede met bundels op de as en onder " +
    settings.angle + " graden. Sensor " + sensorSize(sensorWidth, sensorHeight) + ".");

  const { width, height } = canvas.getBoundingClientRect();
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

  const scale = Math.min((width - 36) / (end - start + 5), (height - 26) / (sensorHeight + 12));
  const origin = (width - (end + start) * scale) / 2;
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
  path([[start, 0], [end + 4, 0]], "#53616e");
  ctx.setLineDash([]);
  for (let i = 0; i < profile.length; i += 2) {
    const left = profile[i];
    const right = profile[i + 1];
    const edge = surface => Array.from({ length: 41 }, (_, j) => {
      const y = semiDiameter * (j / 20 - 1);
      return [surface.x + sag(surface.r, y), y];
    });
    path([...edge(left), ...edge(right).reverse()], "#7794a7", "#233b4d");
  }
  if (!overlaps) {
    const angle = settings.angle * Math.PI / 180;
    for (const [incidence, color] of [[0, "#76ddf1"], [angle, "#ffba79"]]) {
      for (let i = -2; i <= 2; i++) {
        const y = i * settings.aperture / 4;
        path(trace(profile, y, incidence, start, end), color);
      }
    }
  }
  if (imagePlane && !capped) {
    ctx.lineWidth = 3;
    path([[end, -sensorHeight / 2], [end, sensorHeight / 2]], "#d3bbff");
  }
}

sensor.addEventListener("change", draw);
new ResizeObserver(draw).observe(canvas);
draw();
