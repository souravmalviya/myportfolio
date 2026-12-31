// Writes ../figure.webp, the figure without its glasses and the glasses below it, and ../turned.webp, the five other views.
import sharp from 'sharp';

await sharp({ create: { width: 840, height: 928, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([
    { input: 'out/bare-F.png', left: 0, top: 0 },
    { input: 'out/glass.png', left: 0, top: 816 },
  ])
  .webp({ quality: 88, alphaQuality: 92, effort: 6, smartSubsample: true })
  .toFile('../figure.webp');
await sharp('out/atlas.png').webp({ quality: 84, effort: 6, smartSubsample: true }).toFile('../turned.webp');
