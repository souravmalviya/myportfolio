// The head as one closed mesh: out/hull.bin
import fs from 'fs';
import v8 from 'v8';
import { sculpt, simplify } from './core.mjs';
import { head } from './shape.mjs';
let m = sculpt(head, [-132, 0, -128], [132, 396, 186], 3.4, null, { loose: 2.2 });
m = await simplify(m, 10500, 0.004, 0.35);
fs.writeFileSync('out/hull.bin', v8.serialize(m));
console.log('head:', m.idx.length / 3, 'triangles');
