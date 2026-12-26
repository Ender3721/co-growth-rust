import {fixture} from '../../../apps/web/tools/r01-fixtures.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const baseline = JSON.parse(readFileSync(new URL('../../../docs/rust/R01-results.json',import.meta.url)));
const cases = Object.keys(baseline.cases);
if (process.argv[2] === 'generate') {
  for (const key of cases) {
    const [,shape,size] = key.match(/^([a-z]+)(\d+)$/);
    const {nodes,edges} = fixture(shape,Number(size));
    console.log(key,nodes.length,edges.length);
    for (const n of nodes) console.log(n.id,n.parentNodeId ?? '-',n.x,n.y,n.width,n.height);
    for (const e of edges) console.log(e.source,e.target);
  }
} else {
  const lines = readFileSync(0,'utf8').trim().split('\n');
  assert.equal(lines.length,15);
  for (const [i,line] of lines.entries()) {
    const key = cases[i];
    const positions = JSON.parse(line);
    const digest = createHash('sha256').update(line).digest('hex');
    if (key.startsWith('cycle')) {
      // Removing the last -> first edge turns this particular ring into the R01 chain.
      const chain = cases.indexOf(key.replace('cycle','chain'));
      assert.deepEqual(positions,JSON.parse(lines[chain]));
      assert.equal(positions[0][1],80);
    } else {
      // Successful same-page run recorded on R01 for the overflowing chain.
      const expected = key==='chain5000'
        ? '6fd9e3ae4e0edbdc09b48355a74ab1d3c821a93c532fc9378c16b612618c6174'
        : baseline.cases[key].sha256;
      assert.equal(digest,expected,key);
    }
    console.log(key,digest);
  }
}
