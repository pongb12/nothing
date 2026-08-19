import type { UpscaleMode, VideoShaderSettings } from "@shared/gfn";
import { videoShaderHasVisibleEffect } from "@shared/gfn";

const VERTEX_SHADER = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = vec2(pos.x, 1.0 - pos.y);
  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
}`;

function colorGradingFooter(): string {
  return `
  // Brightness
  color *= uBrightness;
  // Contrast
  color = (color - 0.5) * uContrast + 0.5;
  // Saturation
  float l = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(l), color, uSaturation);
  // Vibrance
  if (uVibrance > 0.001) {
    float maxC = max(color.r, max(color.g, color.b));
    float minC = min(color.r, min(color.g, color.b));
    float sat = maxC - minC;
    float boost = uVibrance * (1.0 - sat);
    color = mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, 1.0 + boost);
  }
  // Film grain
  if (uGrain > 0.001) {
    vec3 p3 = fract(vec3(gl_FragCoord.xy, fract(uTime) * 1024.0) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    float g = fract((p3.x + p3.y) * p3.z) - 0.5;
    float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color += g * uGrain * 0.12 * (0.3 + 0.7 * lum);
  }
  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
`;
}

function upscaleShaderSource(mode: UpscaleMode): string {
  const header = `#version 300 es
precision highp float;
uniform sampler2D uFrame;
uniform vec2 uTexelSize;
uniform float uSharpen;
uniform float uSaturation;
uniform float uContrast;
uniform float uBrightness;
uniform float uVibrance;
uniform float uGrain;
uniform float uTime;
in vec2 vUv;
out vec4 outColor;
`;

  if (mode === "native") {
    return header + `
void main() {
  vec3 color = texture(uFrame, vUv).rgb;
  // Contrast-adaptive sharpening
  if (uSharpen > 0.001) {
    vec3 n = texture(uFrame, vUv + vec2(0.0, -uTexelSize.y)).rgb;
    vec3 s = texture(uFrame, vUv + vec2(0.0,  uTexelSize.y)).rgb;
    vec3 w = texture(uFrame, vUv + vec2(-uTexelSize.x, 0.0)).rgb;
    vec3 e = texture(uFrame, vUv + vec2( uTexelSize.x, 0.0)).rgb;
    vec3 mn = min(color, min(min(n, s), min(w, e)));
    vec3 mx = max(color, max(max(n, s), max(w, e)));
    vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-5)), 0.0, 1.0));
    float peak = mix(-0.125, -0.2, uSharpen);
    color = clamp((color + (n + s + w + e) * (amp * peak)) / (1.0 + 4.0 * (amp * peak)), mn, mx);
  }
  ${colorGradingFooter()}
}`;
  }

  if (mode === "fsr") {
    return header + `
// FSR 1.0 EASU (Edge Adaptive Spatial Upsampling)
vec3 fsrEasu(vec2 uv, vec2 texel) {
  vec2 pp = uv - texel * 0.5;
  vec2 p0 = floor(pp / texel) * texel;
  vec2 f = (pp - p0) / texel;
  vec2 t = (pp + texel) / texel;
  vec2 p1 = p0 + texel;

  vec4 a = texture(uFrame, p0 + vec2(-texel.x, -texel.y));
  vec4 b = texture(uFrame, p0 + vec2(0.0, -texel.y));
  vec4 c = texture(uFrame, p0 + vec2(texel.x, -texel.y));
  vec4 d = texture(uFrame, p0 + vec2(-texel.x, 0.0));
  vec4 e = texture(uFrame, p0);
  vec4 f_T = texture(uFrame, p0 + vec2(texel.x, 0.0));
  vec4 g = texture(uFrame, p0 + vec2(-texel.x, texel.y));
  vec4 h = texture(uFrame, p0 + vec2(0.0, texel.y));
  vec4 i = texture(uFrame, p1);

  vec2 dir = vec2(
    d.x - b.x + 2.0 * (d.y - b.y) + d.z - b.z + 2.0 * (d.w - b.w) + (f_T.x - h.x) + 2.0 * (f_T.y - h.y) + (f_T.z - h.z) + 2.0 * (f_T.w - h.w),
    b.x - f_T.x + 2.0 * (b.y - f_T.y) + b.z - f_T.z + 2.0 * (b.w - f_T.w) + (h.x - d.x) + 2.0 * (h.y - d.y) + (h.z - d.z) + 2.0 * (h.w - d.w)
  );

  float len2 = dot(dir, dir);
  if (len2 > 0.0) {
    dir /= sqrt(len2);
  }

  vec2 dirPixel = dir * texel;
  vec2 uvN = uv - dirPixel;
  vec2 uvS = uv + dirPixel;

  float wN = 1.0 - abs(f.x - 0.5) * 2.0;
  float wS = 1.0 - abs(f.y - 0.5) * 2.0;
  wN = wN * wN * wN;
  wS = wS * wS * wS;

  vec3 cN = textureLod(uFrame, uvN, 0.0).rgb;
  vec3 cS = textureLod(uFrame, uvS, 0.0).rgb;

  return (cN * wN + cS * wS) / (wN + wS + 1e-6);
}

void main() {
  vec3 color = fsrEasu(vUv, uTexelSize);

  // CAS sharpen after FSR upscale
  if (uSharpen > 0.001) {
    vec3 n = texture(uFrame, vUv + vec2(0.0, -uTexelSize.y)).rgb;
    vec3 s = texture(uFrame, vUv + vec2(0.0,  uTexelSize.y)).rgb;
    vec3 w = texture(uFrame, vUv + vec2(-uTexelSize.x, 0.0)).rgb;
    vec3 e = texture(uFrame, vUv + vec2( uTexelSize.x, 0.0)).rgb;
    vec3 mn = min(color, min(min(n, s), min(w, e)));
    vec3 mx = max(color, max(max(n, s), max(w, e)));
    vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-5)), 0.0, 1.0));
    float peak = mix(-0.125, -0.2, uSharpen);
    color = clamp((color + (n + s + w + e) * (amp * peak)) / (1.0 + 4.0 * (amp * peak)), mn, mx);
  }
  ${colorGradingFooter()}
}`;
  }

  if (mode === "anime4k") {
    return header + `
// Anime4K luma-aware upscaling with denoising
vec3 anime4kUpscale(vec2 uv, vec2 texel) {
  vec2 px = uv;
  vec2 off = texel;

  vec3 c = textureLod(uFrame, px, 0.0).rgb;
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));

  vec3 n = textureLod(uFrame, px + vec2(0.0, -off.y), 0.0).rgb;
  vec3 s = textureLod(uFrame, px + vec2(0.0,  off.y), 0.0).rgb;
  vec3 w = textureLod(uFrame, px + vec2(-off.x, 0.0), 0.0).rgb;
  vec3 e = textureLod(uFrame, px + vec2( off.x, 0.0), 0.0).rgb;

  float lN = dot(n, vec3(0.2126, 0.7152, 0.0722));
  float lS = dot(s, vec3(0.2126, 0.7152, 0.0722));
  float lW = dot(w, vec3(0.2126, 0.7152, 0.0722));
  float lE = dot(e, vec3(0.2126, 0.7152, 0.0722));

  float minL = min(min(luma, min(lN, lS)), min(lW, lE));
  float maxL = max(max(luma, max(lN, lS)), max(lW, lE));
  float range = maxL - minL;

  float minC = min(min(c, min(n, s)), min(w, e));
  float maxC = max(max(c, max(n, s)), max(w, e));
  vec3 diff = maxC - minC;

  // Soft denoise: blend with neighbors in flat areas
  float blend = clamp(1.0 - range * 4.0, 0.0, 1.0);
  vec3 denoised = mix(c, (n + s + w + e) * 0.25, blend * 0.3);

  // Luma-aware sharpening: sharpen edges, protect flat regions
  float sharp = 1.0 + uSharpen * 0.3 * range;
  vec3 result = denoised + (denoised * 2.0 - n - s - w - e) * 0.125 * (sharp - 1.0);

  return result;
}

void main() {
  vec3 color = anime4kUpscale(vUv, uTexelSize);
  ${colorGradingFooter()}
}`;
  }

  return header + `
void main() {
  vec3 color = texture(uFrame, vUv).rgb;
  ${colorGradingFooter()}
}`;
}

interface ShaderUniforms {
  frame: WebGLUniformLocation | null;
  texelSize: WebGLUniformLocation | null;
  sharpen: WebGLUniformLocation | null;
  saturation: WebGLUniformLocation | null;
  contrast: WebGLUniformLocation | null;
  brightness: WebGLUniformLocation | null;
  vibrance: WebGLUniformLocation | null;
  grain: WebGLUniformLocation | null;
  time: WebGLUniformLocation | null;
}

export class VideoShaderPipeline {
  private readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private uniforms: ShaderUniforms | null = null;
  private resizeObserver: ResizeObserver | null = null;

  private settings: VideoShaderSettings;
  private currentMode: UpscaleMode;
  private active = false;
  private disposed = false;
  private contextFailed = false;
  private contextLost = false;
  private frameCallbackId: number | null = null;
  private rafId: number | null = null;
  private renderLoopGeneration = 0;
  private hasRenderedFrame = false;
  private readonly startTimeMs = performance.now();

  constructor(
    private readonly videoElement: HTMLVideoElement,
    initialSettings: VideoShaderSettings,
  ) {
    this.settings = { ...initialSettings };
    this.currentMode = initialSettings.upscaleMode || "native";
    this.canvas = document.createElement("canvas");
    this.canvas.className = "sv-shader-canvas";
    this.canvas.style.position = "absolute";
    this.canvas.style.inset = "0";
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.canvas.style.zIndex = "5";
    this.canvas.style.pointerEvents = "none";
    this.canvas.style.display = "none";
    this.canvas.addEventListener("webglcontextlost", this.onContextLost);
    this.canvas.addEventListener("webglcontextrestored", this.onContextRestored);
    videoElement.insertAdjacentElement("afterend", this.canvas);

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.syncCanvasSize());
      this.resizeObserver.observe(videoElement);
    }
    window.addEventListener?.("resize", this.syncCanvasSize);

    this.applyActivation();
  }

  public getCanvas(): HTMLCanvasElement | null {
    return this.active && this.hasRenderedFrame ? this.canvas : null;
  }

  public isActive(): boolean {
    return this.active;
  }

  public updateSettings(settings: VideoShaderSettings): void {
    const prevMode = this.currentMode;
    this.settings = { ...settings };
    this.currentMode = settings.upscaleMode || "native";
    if (prevMode !== this.currentMode && this.gl && this.program) {
      this.recompileShader();
    }
    this.applyActivation();
  }

  public dispose(): void {
    this.disposed = true;
    this.stopRenderLoop();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener?.("resize", this.syncCanvasSize);
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onContextRestored);
    if (this.gl) {
      if (this.texture) this.gl.deleteTexture(this.texture);
      if (this.program) this.gl.deleteProgram(this.program);
      this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
    this.gl = null;
    this.program = null;
    this.texture = null;
    this.uniforms = null;
    this.canvas.remove();
  }

  private recompileShader(): void {
    if (!this.gl || !this.program) return;
    const gl = this.gl;
    gl.deleteProgram(this.program);
    this.program = null;
    this.uniforms = null;

    const fsSource = upscaleShaderSource(this.currentMode);
    const compile = (type: number, source: string): WebGLShader | null => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.error("[VideoShader] Shader compile failed:", gl.getShaderInfoLog(shader));
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compile(gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) {
      this.contextFailed = true;
      return;
    }

    const program = gl.createProgram();
    if (!program) { this.contextFailed = true; return; }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error("[VideoShader] Program link failed:", gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      this.contextFailed = true;
      return;
    }

    gl.useProgram(program);
    this.uniforms = {
      frame: gl.getUniformLocation(program, "uFrame"),
      texelSize: gl.getUniformLocation(program, "uTexelSize"),
      sharpen: gl.getUniformLocation(program, "uSharpen"),
      saturation: gl.getUniformLocation(program, "uSaturation"),
      contrast: gl.getUniformLocation(program, "uContrast"),
      brightness: gl.getUniformLocation(program, "uBrightness"),
      vibrance: gl.getUniformLocation(program, "uVibrance"),
      grain: gl.getUniformLocation(program, "uGrain"),
      time: gl.getUniformLocation(program, "uTime"),
    };
    gl.uniform1i(this.uniforms.frame, 0);
    this.program = program;
  }

  private applyActivation(): void {
    const shouldRun =
      !this.disposed &&
      !this.contextFailed &&
      !this.contextLost &&
      videoShaderHasVisibleEffect(this.settings);
    if (shouldRun === this.active) {
      return;
    }
    this.active = shouldRun;
    if (shouldRun) {
      if (!this.gl && !this.initGl()) {
        this.active = false;
        return;
      }
      this.hasRenderedFrame = false;
      this.syncCanvasSize();
      this.startRenderLoop();
    } else {
      this.stopRenderLoop();
      this.canvas.style.display = "none";
      this.hasRenderedFrame = false;
    }
  }

  private initGl(): boolean {
    const gl = this.canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      desynchronized: true,
      powerPreference: "high-performance",
    });
    if (!gl) {
      console.warn("[VideoShader] WebGL2 unavailable; shader pipeline disabled");
      this.contextFailed = true;
      return false;
    }

    const fsSource = upscaleShaderSource(this.currentMode);
    const compile = (type: number, source: string): WebGLShader | null => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.error("[VideoShader] Shader compile failed:", gl.getShaderInfoLog(shader));
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compile(gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      this.contextFailed = true;
      return false;
    }

    const program = gl.createProgram();

    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      this.contextFailed = true;
      return false;
    }
:opennow-stable/src/renderer/src/platforms/gfn/videoShaderPipeline.ts
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error("[VideoShader] Program link failed:", gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      this.contextFailed = true;
      return false;
    }

    const texture = gl.createTexture();
    if (!texture) {
      gl.deleteProgram(program);
      this.contextFailed = true;
      return false;
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.useProgram(program);
    this.uniforms = {
      frame: gl.getUniformLocation(program, "uFrame"),
      texelSize: gl.getUniformLocation(program, "uTexelSize"),
      sharpen: gl.getUniformLocation(program, "uSharpen"),
      saturation: gl.getUniformLocation(program, "uSaturation"),
      contrast: gl.getUniformLocation(program, "uContrast"),
      brightness: gl.getUniformLocation(program, "uBrightness"),
      vibrance: gl.getUniformLocation(program, "uVibrance"),
      grain: gl.getUniformLocation(program, "uGrain"),
      time: gl.getUniformLocation(program, "uTime"),
    };
    gl.uniform1i(this.uniforms.frame, 0);

    this.gl = gl;
    this.program = program;
    this.texture = texture;
    this.contextFailed = false;
    return true;
  }

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    this.canvas.style.display = "none";
    this.hasRenderedFrame = false;
    this.contextLost = true;
    this.gl = null;
    this.program = null;
    this.texture = null;
    this.uniforms = null;
    this.applyActivation();
    console.warn("[VideoShader] WebGL context lost; showing unprocessed video");
  };

  private readonly onContextRestored = (): void => {
    if (this.disposed || !this.contextLost) {
      return;
    }
    this.contextLost = false;
    this.contextFailed = false;
    console.info("[VideoShader] WebGL context restored; reinitializing shader pipeline");
    this.applyActivation();
  };

  private readonly syncCanvasSize = (): void => {
    if (!this.active) return;
    const rect = this.videoElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  };

  private startRenderLoop(): void {
    this.stopRenderLoop();
    const generation = this.renderLoopGeneration;
    const video = this.videoElement;
    if (typeof video.requestVideoFrameCallback === "function") {
      const onFrame = (): void => {
        if (generation !== this.renderLoopGeneration || !this.active || this.disposed) {
          return;
        }
        this.frameCallbackId = null;
        this.renderFrame();
        if (generation !== this.renderLoopGeneration || !this.active || this.disposed) {
          return;
        }
        this.frameCallbackId = video.requestVideoFrameCallback(onFrame);
      };
      this.frameCallbackId = video.requestVideoFrameCallback(onFrame);
    } else {
      const onRaf = (): void => {
        if (generation !== this.renderLoopGeneration || !this.active || this.disposed) {
          return;
        }
        this.rafId = null;
        this.renderFrame();
        if (generation !== this.renderLoopGeneration || !this.active || this.disposed) {
          return;
        }
        this.rafId = requestAnimationFrame(onRaf);
      };
      this.rafId = requestAnimationFrame(onRaf);
    }
  }

  private stopRenderLoop(): void {
    this.renderLoopGeneration++;
    if (this.frameCallbackId !== null) {
      this.videoElement.cancelVideoFrameCallback?.(this.frameCallbackId);
      this.frameCallbackId = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private renderFrame(): void {
    const gl = this.gl;
    const video = this.videoElement;
    if (!gl || !this.program || !this.texture || !this.uniforms || gl.isContextLost()) return;

    const videoWidth = video.videoWidth;
    const videoHeight = video.videoHeight;
    if (videoWidth === 0 || videoHeight === 0 || video.readyState < 2) {
      return;
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    } catch {
      return;
    }

    const canvasWidth = this.canvas.width;
    const canvasHeight = this.canvas.height;

    const scale = Math.min(canvasWidth / videoWidth, canvasHeight / videoHeight);
    const drawWidth = Math.round(videoWidth * scale);
    const drawHeight = Math.round(videoHeight * scale);
    const offsetX = Math.floor((canvasWidth - drawWidth) / 2);
    const offsetY = Math.floor((canvasHeight - drawHeight) / 2);

    gl.viewport(0, 0, canvasWidth, canvasHeight);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.viewport(offsetX, offsetY, drawWidth, drawHeight);
    gl.useProgram(this.program);

    const s = this.settings;
    gl.uniform2f(this.uniforms.texelSize, 1 / videoWidth, 1 / videoHeight);
    gl.uniform1f(this.uniforms.sharpen, s.sharpen / 100);
    gl.uniform1f(this.uniforms.saturation, s.saturation / 100);
    gl.uniform1f(this.uniforms.contrast, s.contrast / 100);
    gl.uniform1f(this.uniforms.brightness, s.brightness / 100);
    gl.uniform1f(this.uniforms.vibrance, s.vibrance / 100);
    gl.uniform1f(this.uniforms.grain, s.filmGrain / 100);
    gl.uniform1f(this.uniforms.time, (performance.now() - this.startTimeMs) / 1000);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (!gl.isContextLost() && !this.hasRenderedFrame) {
      this.hasRenderedFrame = true;
      this.canvas.style.display = "block";
    }
  }
}