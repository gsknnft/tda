import { describe, expect, it } from "vitest";
import { mapperGraph, DistanceMatrix, handleRequest } from "../src/index.js";

describe("scalar Mapper",()=>{
  const points=[[0,0],[1,1],[1,-1],[2,1],[2,-1],[3,0]];
  const lens=Float64Array.from(points,p=>p[0]);
  const options={epsilon:1.5,intervals:3,overlap:0.4};
  it("recovers the two branches of a loop and preserves original row indices",()=>{
    const graph=mapperGraph(points,lens,options);
    expect(graph.nodes.map(n=>n.members)).toEqual([[0,1,2],[1,3],[2,4],[3,4,5]]);
    expect(graph.edges).toEqual([
      {source:0,target:1,shared:1},{source:0,target:2,shared:1},
      {source:1,target:3,shared:1},{source:2,target:3,shared:1}
    ]);
    const dm=DistanceMatrix.fromPoints(points);
    expect(mapperGraph(dm,lens,options)).toEqual(graph);
    const {response}=handleRequest({id:1,fn:"mapperGraph",args:[{tda:"DistanceMatrix",...dm.toPacked()},lens,options]});
    expect(response).toEqual({id:1,ok:true,value:graph});
  });

  it("handles ties, disjoint bins, constant lenses and empty inputs",()=>{
    expect(mapperGraph([],[],options)).toEqual({nodes:[],edges:[],cover:[]});
    const tied=mapperGraph([[0],[0],[1]],[0,0,0],{epsilon:0});
    expect(tied.nodes.map(n=>n.members)).toEqual([[0,1],[2]]);
    const disjoint=mapperGraph(points,lens,{...options,overlap:0});
    expect(disjoint.edges).toEqual([]);
    expect(disjoint.nodes.flatMap(n=>n.members).sort()).toEqual([0,1,2,3,4,5]);
    expect(disjoint.nodes[0].members).toEqual([0]);
  });

  it("counts intersections even for nonadjacent cover intervals",()=>{
    const graph=mapperGraph(points,lens,{epsilon:10,intervals:6,overlap:0.8});
    expect(graph.edges.some(e=>e.target-e.source>1)).toBe(true);
    for(const a of graph.nodes) for(const b of graph.nodes) if(a.id<b.id){
      const shared=a.members.filter(x=>b.members.includes(x)).length;
      expect(graph.edges.find(e=>e.source===a.id&&e.target===b.id)?.shared??0).toBe(shared);
    }
  });

  it("rejects invalid lenses and excessive work",()=>{
    expect(()=>mapperGraph(points,[0],options)).toThrow(/lens/);
    expect(()=>mapperGraph([[1]],[NaN],options)).toThrow(/lens/);
    for(const invalid of [{epsilon:-1},{intervals:0},{overlap:1},{maxPairs:1}])
      expect(()=>mapperGraph(points,lens,{...options,...invalid})).toThrow();
  });
});
