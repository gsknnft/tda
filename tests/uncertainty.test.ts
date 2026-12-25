import { expect, test } from "vitest";
import {
  bars, bettiAt, bottleneck, graphPersistence, graphPersistenceBounds,
  handleRequest, persistenceMask, type IntervalEdge,
} from "../src/index.js";

test("optional edges bracket connectivity without implying finite error", () => {
  const edges: IntervalEdge[] = [[0,1,2,3],[1,2,4,Infinity]];
  const bounds = graphPersistenceBounds(3,edges);
  expect(bounds.maxWeightSpan).toBeNull();
  expect(bettiAt(bounds.optimistic.pairs,0,4)).toBe(1);
  expect(bettiAt(bounds.pessimistic.pairs,0,4)).toBe(2);
  expect(handleRequest({id:1,fn:"graphPersistenceBounds",args:[3,edges]}).response)
    .toEqual({id:1,ok:true,value:bounds});
});

test("finite endpoint bounds cover intermediate flag filtrations", () => {
  const edges: IntervalEdge[] = [[0,1,1,2],[1,2,1,3],[2,3,2,3],[0,3,2,4],[0,2,5,6]];
  const options = { triangles:"flag", representatives:true, nodeValues:[0,0,0,1] } as const;
  const {optimistic,pessimistic,maxWeightSpan} = graphPersistenceBounds(4,edges,options);
  expect(maxWeightSpan).toBe(2);
  expect(optimistic.pairs.find(p=>p.dim===1)?.cycle).toHaveLength(4);
  for (let mask=0; mask<32; mask++) {
    const actual = graphPersistence(4,edges.map(([u,v,a,b],i)=>[u,v,mask & (1<<i) ? a : b]),options);
    for (const endpoint of [optimistic,pessimistic]) for (const dim of [0,1])
      expect(bottleneck(bars(actual.pairs,dim),bars(endpoint.pairs,dim))).toBeLessThanOrEqual(2);
  }
});

test("a possible diagonal can fill an H1 loop in the optimistic flag complex", () => {
  const bounds = graphPersistenceBounds(4,[[0,1,1,1],[1,2,1,1],[2,3,1,1],[3,0,1,1],[0,2,1,Infinity]],{triangles:"flag"});
  expect(bettiAt(bounds.optimistic.pairs,1,2)).toBe(0);
  expect(bettiAt(bounds.pessimistic.pairs,1,2)).toBe(1);
});

test("a strict threshold preserves order and essential classes", () => {
  expect(persistenceMask([1,2,3,Infinity].map(death=>({birth:0,death})),1)).toEqual([false,false,true,true]);
  expect(persistenceMask([{birth:-1e308,death:1e308}],1e308)).toEqual([false]);
  expect(()=>persistenceMask([],Infinity)).toThrow();
  expect(()=>persistenceMask([{birth:0,death:NaN}],1)).toThrow();
  expect(()=>graphPersistenceBounds(2,[[0,1,2,1]])).toThrow();
  expect(()=>graphPersistenceBounds(2,[[0,1,1,NaN]])).toThrow();
});
