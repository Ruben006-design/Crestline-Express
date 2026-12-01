import * as THREE from 'three';

function configureColorTexture(
  tex: THREE.CanvasTexture,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

export function createRoadAsphaltTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const width = 512;
  const height = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext('2d')!;

  // Base dark weathered mountain asphalt
  ctx.fillStyle = '#333840';
  ctx.fillRect(0, 0, width, height);

  // Subtle aggregate grain
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < data.length; i += 4) {
    const grain = (rand() - 0.5) * 26;
    data[i] = Math.max(0, Math.min(255, data[i] + grain));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + grain));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + grain));
  }
  ctx.putImageData(imgData, 0, 0);

  // Subtle darker tire track lanes
  const drawLaneWear = (xCenter: number) => {
    const grad = ctx.createLinearGradient(xCenter - 45, 0, xCenter + 45, 0);
    grad.addColorStop(0, 'rgba(18, 22, 28, 0)');
    grad.addColorStop(0.5, 'rgba(18, 22, 28, 0.22)');
    grad.addColorStop(1, 'rgba(18, 22, 28, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(xCenter - 45, 0, 90, height);
  };
  drawLaneWear(width * 0.27);
  drawLaneWear(width * 0.73);

  // Gravel/shoulder border blend on outer edges
  const leftEdge = ctx.createLinearGradient(0, 0, 32, 0);
  leftEdge.addColorStop(0, '#5a5347');
  leftEdge.addColorStop(1, 'rgba(51, 56, 64, 0)');
  ctx.fillStyle = leftEdge;
  ctx.fillRect(0, 0, 32, height);

  const rightEdge = ctx.createLinearGradient(width - 32, 0, width, 0);
  rightEdge.addColorStop(0, 'rgba(51, 56, 64, 0)');
  rightEdge.addColorStop(1, '#5a5347');
  ctx.fillStyle = rightEdge;
  ctx.fillRect(width - 32, 0, 32, height);

  // Solid crisp white edge lines
  ctx.fillStyle = '#e7e4dc';
  ctx.fillRect(36, 0, 10, height);
  ctx.fillRect(width - 46, 0, 10, height);

  // Double yellow mountain centerlines
  ctx.fillStyle = '#e6a82e';
  ctx.fillRect(width / 2 - 11, 0, 7, height);
  ctx.fillRect(width / 2 + 4, 0, 7, height);

  // Roughness canvas (linear data map)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = '#d4d4d4'; // ~0.83 roughness
  rctx.fillRect(0, 0, 256, 256);
  // Tire tracks slightly smoother
  rctx.fillStyle = '#b0b0b0';
  rctx.fillRect(48, 0, 44, 256);
  rctx.fillRect(164, 0, 44, 256);
  // Paint lines slightly glossy
  rctx.fillStyle = '#999999';
  rctx.fillRect(120, 0, 16, 256);

  const map = configureColorTexture(new THREE.CanvasTexture(colorCanvas), maxAnisotropy, 1, 1);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;
  roughnessMap.needsUpdate = true;

  return { map, roughnessMap };
}

export function createStopBayTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#313740';
  ctx.fillRect(0, 0, 256, 512);

  // Yellow dashed border
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 14;
  ctx.setLineDash([34, 20]);
  ctx.strokeRect(18, 18, 220, 476);

  // Subtle chevron stripes inside bay
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
  ctx.fillRect(26, 26, 204, 460);

  // Rotated BUS STOP road paint
  ctx.save();
  ctx.translate(128, 256);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#f8d070';
  ctx.font = '800 54px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BUS STOP', 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createMarqueeTexture(text: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#111318';
  ctx.fillRect(0, 0, 512, 96);

  // Subtle LED matrix grid
  ctx.fillStyle = '#1d222b';
  for (let x = 4; x < 512; x += 8) {
    for (let y = 4; y < 96; y += 8) {
      ctx.fillRect(x, y, 4, 4);
    }
  }

  // Amber LED lettering
  ctx.fillStyle = '#ffb020';
  ctx.font = '700 52px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 50);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createStopSignTexture(stopName: string, stopIndex: number, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  // Forest green alpine transit sign backing
  ctx.fillStyle = '#16352d';
  ctx.fillRect(0, 0, 384, 192);

  // Cream border
  ctx.strokeStyle = '#f3ead8';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 364, 172);

  // Top amber route header
  ctx.fillStyle = '#d97706';
  ctx.fillRect(14, 14, 356, 48);

  ctx.fillStyle = '#111827';
  ctx.font = '800 28px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`LINE 42  ·  STOP 0${stopIndex + 1}`, 28, 39);

  // Stop name
  ctx.fillStyle = '#f8f5ee';
  ctx.font = '700 34px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(stopName.toUpperCase(), 192, 120, 336);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createChevronSignTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, 128, 128);

  ctx.strokeStyle = '#18181b';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 116, 116);

  ctx.fillStyle = '#18181b';
  ctx.beginPath();
  ctx.moveTo(42, 24);
  ctx.lineTo(74, 24);
  ctx.lineTo(104, 64);
  ctx.lineTo(74, 104);
  ctx.lineTo(42, 104);
  ctx.lineTo(72, 64);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 256, 512);
  ctx.save();
  ctx.scale(1, 2);
  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 122);
  grad.addColorStop(0, 'rgba(6, 10, 18, 0.72)');
  grad.addColorStop(0.55, 'rgba(6, 10, 18, 0.42)');
  grad.addColorStop(1, 'rgba(6, 10, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createSkyDomeTexture(topHex: number, horizonHex: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const top = new THREE.Color(topHex);
  const horizon = new THREE.Color(horizonHex);
  const mid = top.clone().lerp(horizon, 0.55);

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, `#${top.getHexString()}`);
  grad.addColorStop(0.45, `#${mid.getHexString()}`);
  grad.addColorStop(0.62, `#${horizon.getHexString()}`);
  grad.addColorStop(1, `#${horizon.clone().multiplyScalar(0.82).getHexString()}`);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
