// Pair close trees within each part of campus so long rows and groves thin
// throughout their length. Leave the original planting coordinates in place.
export function spaceCampusTrees(rows, shrubType) {
  const cells = new Map();
  const kept = new Set();
  for (const row of rows) {
    if (row[5] === shrubType || row[8]) {
      kept.add(row);
      continue;
    }
    const key = `${Math.floor(row[0] / 30)}:${Math.floor(row[1] / 30)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(row);
  }
  const singles = [];
  for (const [key, cell] of cells) {
    const [x,z] = key.split(':').map(Number);
    const keepFirst = (x + z) % 2 === 0;
    const xs = cell.map(tree => tree[0]), zs = cell.map(tree => tree[1]);
    const axis = Math.max(...xs) - Math.min(...xs) >= Math.max(...zs) - Math.min(...zs) ? 0 : 1;
    cell.sort((a,b) => a[axis] - b[axis] || a[1-axis] - b[1-axis]);
    while (cell.length > 1) {
      const first = cell.pop();
      let closest = 0, distance = Infinity;
      for (const [i, tree] of cell.entries()) {
        const gap = (tree[0] - first[0]) ** 2 + (tree[1] - first[1]) ** 2;
        if (gap < distance) { closest = i; distance = gap; }
      }
      const [second] = cell.splice(closest, 1);
      kept.add(keepFirst ? first : second);
    }
    if (cell.length) singles.push(cell[0]);
  }
  singles.sort((a,b) => Math.floor(a[0]/30)-Math.floor(b[0]/30) || a[1]-b[1]);
  for (let i = 0; i < singles.length; i += 2) kept.add(singles[i]);
  return rows.filter(row => kept.has(row));
}
