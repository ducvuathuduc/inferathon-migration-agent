export function indexFacts(facts) {
  const index = new Map();
  for (const edge of facts.relations) {
    for (const [direction, from, to] of [
      ["out", edge.from, edge.to], ["in", edge.to, edge.from],
    ]) {
      const kind = edge.kind + "/" + direction;
      if (!index.has(kind)) index.set(kind, new Map());
      const byModule = index.get(kind);
      if (!byModule.has(from)) byModule.set(from, []);
      byModule.get(from).push(to);
    }
  }
  return index;
}

export function reachable(index, { id, kind, direction, depth }) {
  const byModule = index.get(kind + "/" + direction);
  const seen = new Set([id]);
  let next = [id];
  for (let hop = 0; hop < depth && next.length; hop++) {
    const current = next;
    next = [];
    for (const one of current) {
      for (const neighbor of byModule?.get(one) ?? []) {
        if (seen.has(neighbor)) continue;
        seen.add(neighbor);
        next.push(neighbor);
      }
    }
  }
  seen.delete(id);
  return [...seen].sort();
}
