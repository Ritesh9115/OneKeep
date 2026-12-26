// Draws Jalandhar's real streets (OpenStreetMap) into one picture for the journey.
const DARK = { land: '#1b212b', park: '#21422f', small: '#3d4757', mid: '#667385', edge: '#11151b', main: '#e39a5f', rail: '#6f7b8a', place: '#cfd6df' };
const LIGHT = { land: '#f1ece2', park: '#cfe5bf', small: '#ffffff', mid: '#ffffff', edge: '#d8cfbf', main: '#ffc48a', rail: '#b9b3a8', place: '#4c4a46' };

export function drawStreets(data, { width = 4096, bounds = data, light = false } = {}) {
  const COLOURS = light ? LIGHT : DARK;
  const { west, south, east, north } = bounds;
  const stretch = Math.cos((south + north) / 2 * Math.PI / 180);
  const height = Math.round(width * (north - south) / ((east - west) * stretch));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d', { alpha: false });
  pen.fillStyle = COLOURS.land;
  pen.fillRect(0, 0, width, height);

  const kx = width / (east - west);
  const ky = height / (north - south);
  const metre = ky / 111_000;
  const trace = (lines) => {
    pen.beginPath();
    for (const line of lines) {
      let [x, y] = line;
      pen.moveTo((data.west + x / data.scale - west) * kx, (north - data.south - y / data.scale) * ky);
      for (let i = 2; i < line.length; i += 2) {
        x += line[i];
        y += line[i + 1];
        pen.lineTo((data.west + x / data.scale - west) * kx, (north - data.south - y / data.scale) * ky);
      }
    }
  };
  pen.lineCap = pen.lineJoin = 'round';
  trace(data.lines.park);
  pen.fillStyle = COLOURS.park;
  pen.fill();
  const stroke = (lines, metres, colour, border = 0) => {
    trace(lines);
    if (border) {
      pen.strokeStyle = COLOURS.edge;
      pen.lineWidth = (metres + border) * metre;
      pen.stroke();
    }
    pen.strokeStyle = colour;
    pen.lineWidth = metres * metre;
    pen.stroke();
  };
  stroke(data.lines.small, 6, COLOURS.small);
  stroke(data.lines.rail, 4, COLOURS.rail);
  stroke(data.lines.mid, 12, COLOURS.mid, 5);
  stroke(data.lines.main, 17, COLOURS.main, 6);
  // Area names lie flat on the map, like paint on the ground.
  pen.font = `600 ${Math.round(105 * metre)}px "Instrument Sans", system-ui, sans-serif`;
  pen.textAlign = 'center';
  pen.fillStyle = COLOURS.place;
  pen.strokeStyle = light ? COLOURS.land : COLOURS.edge;
  pen.lineWidth = 26 * metre;
  for (const [name, lon, lat] of data.places || []) {
    const at = [(lon - west) * kx, (north - lat) * ky];
    pen.strokeText(name, ...at);
    pen.fillText(name, ...at);
  }
  return { canvas, bounds: { west, south, east, north } };
}
