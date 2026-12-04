export interface BannerPreset {
  id: string;
  label: string;
  swatchClass: string;
  bgStart: string;
  bgEnd: string;
  glowPrimary: string;
  glowSecondary: string;
  gridColor: string;
  accentHex: string;
}

export const BANNER_PRESETS: BannerPreset[] = [
  {
    id: 'cyber-grid',
    label: 'Cyber Grid',
    swatchClass: 'from-[#0B2249] via-[#133A7C] to-[#081020]',
    bgStart: '#060F24',
    bgEnd: '#0D244D',
    glowPrimary: 'rgba(45, 140, 255, 0.42)',
    glowSecondary: 'rgba(32, 227, 178, 0.25)',
    gridColor: 'rgba(125, 211, 252, 0.14)',
    accentHex: '#38BDF8',
  },
  {
    id: 'mint-liquidity',
    label: 'Mint DeFi',
    swatchClass: 'from-[#082C28] via-[#0F4941] to-[#061214]',
    bgStart: '#051918',
    bgEnd: '#0C322D',
    glowPrimary: 'rgba(32, 227, 178, 0.40)',
    glowSecondary: 'rgba(56, 189, 248, 0.22)',
    gridColor: 'rgba(94, 234, 212, 0.14)',
    accentHex: '#20E3B2',
  },
  {
    id: 'plasma-social',
    label: 'Plasma X',
    swatchClass: 'from-[#1C1654] via-[#2D217B] to-[#0A0E1E]',
    bgStart: '#0E0D2B',
    bgEnd: '#201B5A',
    glowPrimary: 'rgba(129, 140, 248, 0.42)',
    glowSecondary: 'rgba(232, 121, 249, 0.25)',
    gridColor: 'rgba(165, 180, 252, 0.14)',
    accentHex: '#818CF8',
  },
  {
    id: 'amber-forge',
    label: 'Protocol Forge',
    swatchClass: 'from-[#311F0A] via-[#251E46] to-[#090C16]',
    bgStart: '#1C1309',
    bgEnd: '#191732',
    glowPrimary: 'rgba(251, 191, 36, 0.36)',
    glowSecondary: 'rgba(56, 189, 248, 0.24)',
    gridColor: 'rgba(252, 211, 77, 0.13)',
    accentHex: '#FBBF24',
  },
];

/**
 * Generates a crisp 1200x400 Web3 JPEG Data URL locally using HTML5 Canvas
 * so preset banners load instantaneously offline and satisfy backend base64 JPEG validation.
 */
export function generateBannerPresetDataUrl(presetId: string): string {
  const preset = BANNER_PRESETS.find((p) => p.id === presetId) || BANNER_PRESETS[0];
  const width = 1200;
  const height = 400;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas for banner preset.');
  }

  // Deep diagonal Web3 background gradient
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, preset.bgStart);
  bgGrad.addColorStop(1, preset.bgEnd);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Dual ambient radial glow orbs
  const orb1 = ctx.createRadialGradient(width * 0.82, height * 0.18, 10, width * 0.82, height * 0.18, 360);
  orb1.addColorStop(0, preset.glowPrimary);
  orb1.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = orb1;
  ctx.fillRect(0, 0, width, height);

  const orb2 = ctx.createRadialGradient(width * 0.18, height * 0.86, 10, width * 0.18, height * 0.86, 320);
  orb2.addColorStop(0, preset.glowSecondary);
  orb2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = orb2;
  ctx.fillRect(0, 0, width, height);

  // Perspective dot matrix mesh
  ctx.fillStyle = preset.gridColor;
  for (let x = 24; x < width; x += 28) {
    for (let y = 24; y < height; y += 28) {
      ctx.beginPath();
      ctx.arc(x, y, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Subtle concentric rings + diagonal circuit beam
  ctx.save();
  ctx.strokeStyle = preset.gridColor;
  ctx.lineWidth = 1.5;
  for (const r of [95, 165, 240]) {
    ctx.beginPath();
    ctx.arc(width * 0.84, height * 0.52, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(width * 0.45, height);
  ctx.lineTo(width * 0.72, 0);
  ctx.stroke();
  ctx.restore();

  // Accent hex outline motif
  ctx.save();
  ctx.translate(width * 0.84, height * 0.52);
  ctx.strokeStyle = preset.accentHex;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 6;
    const px = Math.cos(angle) * 52;
    const py = Math.sin(angle) * 52;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  return canvas.toDataURL('image/jpeg', 0.86);
}
