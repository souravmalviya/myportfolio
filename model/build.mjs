// node build.mjs: makes ../room.bin, ../figure.webp and ../turned.webp from front.webp and views.webp.
import fs from 'fs';
import { spawnSync } from 'child_process';

fs.mkdirSync('out/cache', { recursive: true });
for (const step of ['cut', 'hull', 'glasses', 'views', 'pictures', 'pack']) {
  console.log(step);
  if (spawnSync(process.execPath, [`${step}.mjs`], { stdio: 'inherit' }).status) process.exit(1);
}
