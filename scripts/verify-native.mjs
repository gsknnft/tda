// Run beside the files created by compare.mjs and compare-native.py.
import { readFileSync,writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const tda = await import(pathToFileURL(resolve(process.argv[2])).href);
const read = path => new Float64Array(Uint8Array.from(readFileSync(path)).buffer);
const results=JSON.parse(readFileSync("native.json","utf8"));
for(const [name,result] of Object.entries(results)){
  const [kind,n,d,maxDim]=name.split("-").map((v,i)=>i?Number(v):v);
  const data=read(name+".bin"),expected=read(name+".reference");
  const grid={width:n,height:n,depth:n,data};
  const actual=kind==="rips"?tda.ripsPersistence(Array.from({length:n},(_,i)=>data.subarray(i*d,i*d+d)),{maxDim}):
    d===2?tda.cubicalPersistence(grid,{connectivity:8}):tda.cubicalPersistence3d(grid,{connectivity:26});
  const rows=actual.pairs.slice().sort((a,b)=>a.dim-b.dim||a.birth-b.birth||a.death-b.death);
  const tol=kind==="rips"?1e-6:0;
  let max=0;
  if(rows.length*3!==expected.length)max=Infinity;
  else for(let i=0;i<rows.length;i++){
    const p=rows[i],j=3*i;
    if(expected[j]!==p.dim)max=Infinity;
    if(expected[j+1]!==p.birth)max=Math.max(max,Math.abs(expected[j+1]-p.birth));
    if(expected[j+2]!==p.death)max=Math.max(max,Math.abs(expected[j+2]-p.death));
  }
  console.log(name,rows.length,"bars, maximum endpoint error",max);
  result.match=max<=tol;
  result.maxError=Number.isFinite(max)?max:"Infinity";
  if(!result.match)process.exitCode=1;
}
writeFileSync("verified.json",JSON.stringify(results,null,2));

