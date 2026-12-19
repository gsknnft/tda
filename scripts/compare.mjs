// Optional benchmark. Copy this file to an isolated npm project (see VALIDATION.md, "Comparing with other libraries").
import * as lab from "@topolab/tda";
import * as topo from "@manohar_maharshi/topojs";
import * as published from "@gsknnft/tda";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
const local=await import(pathToFileURL(resolve(process.argv[2])).href);
await lab.load();
const output={};
const only = process.env.TDA_COMPARE_ONLY ? new RegExp(process.env.TDA_COMPARE_ONLY) : null;
let seed=12345;
function random(){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  return seed/2**32;
}
const timings=(name,methods,normalize=x=>x)=>{
  if (only && !only.test(name)) return;
  const runs=methods.map(()=>[]), checks=[];
  let reference;
  for(let i=0;i<4;i++){
    for(let k=0;k<methods.length;k++){
      const j=(k+i)%methods.length;
      const [,call]=methods[j];
      const start=performance.now();
      const value=call();
      const ms=performance.now()-start;
      if(i)runs[j].push(+ms.toFixed(3));
      else{
        const result=normalize(value);
        if(!j)reference=result;
        checks[j]=reference.length===result.length && reference.every((x,n)=>x===result[n]||(Number.isFinite(x)&&Number.isFinite(result[n])&&Math.abs(x-result[n])<=1e-8*Math.max(1,Math.abs(x))));
      }
    }
  }
  const row=Object.fromEntries(methods.map(([id],i)=>[id,{ms:runs[i],match:checks[i]}]));
  output[name]=row;
  console.log(name,...Object.entries(row).map(([id,r])=>id+"="+[...r.ms].sort((a,b)=>a-b)[1]+(r.match?"":" MISMATCH")));
  writeFileSync("comparison.json",JSON.stringify(output,null,2));
};
const engines=[["local",local],["npm",published]];
function diagram(result){
  const rows=[];
  if(result.bars){
    const b=result.bars;
    for(let i=0;i<b.length;i++)rows.push([b.dim[i],b.birth[i],b.death[i]]);
  }else if(result.pairs[0] instanceof Float64Array){
    result.pairs.forEach((a,d)=>{for(let i=0;i<a.length;i+=2)rows.push([d,a[i],a[i+1]]);});
  }else for(const p of result.pairs)rows.push([p.dim,p.birth,p.death===-1?Infinity:p.death]);
  return rows.filter(r=>r[2]>r[1]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]).flat();
}
function save(name,data){
  writeFileSync(name+".bin",data);
}
for(const [n,dim,maxDim] of [[1800,3,0],[300,2,1],[1000,2,1],[2000,3,1],[100,3,2],[200,3,2]]){
  const pts=Array.from({length:n},()=>Array.from({length:dim},random));
  const flat=Float64Array.from(pts.flat()), cloud=lab.pointCloud(pts);
  const name="rips-"+n+"-"+dim+"-"+maxDim;
  save(name,flat);
  const methods=engines.map(([id,e])=>[id,()=>e.ripsPersistence(pts,{maxDim})]);
  methods.push(["lab",()=>lab.ripsPersistence(cloud,{maxDim})]);
  if(n===300)methods.push(["topo",()=>topo.computePersistentHomology(flat,dim,Math.sqrt(dim),maxDim)]);
  timings(name,methods,diagram);
}
for(const [side,dim] of [[256,2],[512,2],[1024,2],[48,3],[128,3]]){
  const data=Float64Array.from({length:side**dim},random);
  const name="noise-"+side+"-"+dim;
  save(name,data);
  const grid={width:side,height:side,depth:side,data};
  const methods=engines.map(([id,e])=>[id,()=>dim===2?e.cubicalPersistence(grid,{connectivity:8}):e.cubicalPersistence3d(grid,{connectivity:26})]);
  if(side!==128)methods.push(["lab",()=>lab.cubicalPersistence({values:data,shape:Array(dim).fill(side)})]);
  if(side===256)methods.push(["topo",()=>topo.computeCubicalHomology(data,side,side,1)]);
  timings(name,methods,diagram);
}
for(const n of [90,270,660,1650]){
  const bars=()=>Array.from({length:n},()=>{const birth=random();return {birth,death:birth+random()*.3};});
  const a=bars(),b=bars(),flat=d=>Float64Array.from(d.flatMap(p=>[p.birth,p.death]));
  const x=flat(a),y=flat(b);
  for(const metric of ["bottleneck","wasserstein"]){
    const methods=engines.map(([id,e])=>[id,()=>e[metric](a,b)]);
    methods.push(["lab",()=>metric==="bottleneck"?lab.diagramBottleneck(x,y).distance:lab.diagramWasserstein(x,y,{order:2}).distance]);
    timings(metric+"-"+n,methods,x=>[x]);
  }
}
for(const integer of [true,false]){
  const f=n=>integer?Math.floor(n):n;
  const bars=Array.from({length:12000},()=>{const b=random()*254;return {birth:f(b),death:f(b+1+random()*(254-b))};});
  const flat=Float64Array.from(bars.flatMap(p=>[p.birth,p.death]));
  const methods=engines.map(([id,e])=>[id,()=>e.persistenceImage(bars,{birthRange:[0,255],persistenceRange:[0,255],sigma:10})]);
  methods.push(["lab",()=>lab.persistenceImage(flat,{resolution:20,bounds:{birthMin:0,birthMax:255,persMin:0,persMax:255},sigma:10}).values]);
  timings(integer?"pixels-integer":"pixels-continuous",methods);
}
