/**
 * Колышет готовую карту, как дно под водой. Всё считает видеокарта: контуры заново не строятся.
 * Сдвиг нарастает с нуля, поэтому неподвижная карта под холстом сменяется живой без скачка.
 */
const VERTEX = `
attribute vec2 spot;
varying vec2 at;
void main() { at = spot * .5 + .5; gl_Position = vec4(spot, 0., 1.); }`;

const FRAGMENT = `
precision highp float;
varying vec2 at;
uniform sampler2D map;
uniform float time;
uniform float power;
void main() {
  vec2 p = at * vec2(1.6, 1.);
  vec2 shift = vec2(
    sin(p.y * 9. + time * .55) + .6 * sin(p.x * 6. - time * .38 + p.y * 4.),
    sin(p.x * 8. - time * .47) + .6 * sin(p.y * 7. + time * .42 + p.x * 5.)
  );
  /* У краёв сдвиг гаснет, иначе там размазался бы крайний ряд точек. */
  vec2 edge = smoothstep(0., .04, at) * smoothstep(0., .04, 1. - at);
  vec3 color = texture2D(map, at + shift * edge * vec2(.0042, .0062) * power).rgb;
  float light = sin(p.x * 11. + shift.y * 1.4 + time * .5) * sin(p.y * 13. + shift.x * 1.4 - time * .4);
  gl_FragColor = vec4(color * (1. + light * .03 * power), 1.);
}`;

const FRAME = 1000 / 30;

/** Возвращает остановку. null – видеокарта недоступна, остаётся неподвижная карта. */
export function startWaves(picture: HTMLCanvasElement, still: HTMLCanvasElement): (() => void) | null {
  const canvas = document.createElement('canvas');
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.className = still.className;
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true });
  if (!gl) return null;

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  const free = (): void => gl.getExtension('WEBGL_lose_context')?.loseContext();
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    free();
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const spot = gl.getAttribLocation(program, 'spot');
  gl.enableVertexAttribArray(spot);
  gl.vertexAttribPointer(spot, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, picture);
  for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]] as const) gl.texParameteri(gl.TEXTURE_2D, name, value);
  const time = gl.getUniformLocation(program, 'time');
  const power = gl.getUniformLocation(program, 'power');

  let request = 0;
  let before = 0;
  let passed = 0;
  /* В свёрнутом и закрытом другими окне браузер сам перестаёт звать этот шаг. */
  const step = (now: number): void => {
    request = requestAnimationFrame(step);
    if (now - before < FRAME - 2) return;
    /* После паузы продолжаем с того же места. */
    passed += Math.min(100, now - before) / 1000;
    before = now;
    gl.uniform1f(time, passed);
    gl.uniform1f(power, Math.min(1, passed / 3));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!canvas.isConnected) still.after(canvas);
  };
  const stop = (): void => {
    cancelAnimationFrame(request);
    canvas.remove();
  };
  canvas.addEventListener('webglcontextlost', stop);
  request = requestAnimationFrame((now) => {
    before = now;
    step(now + FRAME);
  });
  return () => {
    stop();
    free();
  };
}
