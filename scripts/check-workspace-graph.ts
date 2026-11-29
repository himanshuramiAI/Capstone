// Fails when the npm workspace dependency graph contains a cycle (run via `npm run check:graph`).
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { workspaces: string[] };

interface Pkg {
  name: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

const packages = new Map<string, Pkg>();
for (const ws of rootPkg.workspaces) {
  const file = join(root, ws, 'package.json');
  if (!existsSync(file)) continue;
  const pkg = JSON.parse(readFileSync(file, 'utf8')) as Pkg;
  packages.set(pkg.name, pkg);
}

const edges = new Map<string, string[]>();
for (const [name, pkg] of packages) {
  const all = {
    ...pkg.dependencies,
    ...pkg.devDependencies,
    ...pkg.peerDependencies,
    ...pkg.optionalDependencies,
  };
  edges.set(
    name,
    Object.keys(all).filter((d) => packages.has(d)),
  );
}

const WHITE = 0;
const GREY = 1;
const BLACK = 2;
const colour = new Map<string, number>([...packages.keys()].map((n) => [n, WHITE]));
const stack: string[] = [];
let cycle: string[] | undefined;

const visit = (node: string): void => {
  if (cycle) return;
  colour.set(node, GREY);
  stack.push(node);
  for (const next of edges.get(node) ?? []) {
    if (colour.get(next) === GREY) {
      cycle = [...stack.slice(stack.indexOf(next)), next];
      return;
    }
    if (colour.get(next) === WHITE) visit(next);
    if (cycle) return;
  }
  stack.pop();
  colour.set(node, BLACK);
};

for (const name of packages.keys()) {
  if (colour.get(name) === WHITE) visit(name);
  if (cycle) break;
}

if (cycle) {
  console.error(`Workspace dependency cycle: ${cycle.join(' -> ')}`);
  process.exit(1);
}
console.log(`Workspace graph OK (${packages.size} packages, no cycles).`);
