export type PathToken =
  | { type: "property"; key: string }
  | { type: "index"; index: number }
  | { type: "key"; key: string; value: string };

export type DataPatch = {
  path: PathToken[];
  before: unknown;
  after: unknown;
};

const clone = <T,>(value: T): T => value === undefined ? value : structuredClone(value);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const plain = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const keyedBy = (before: unknown[], after: unknown[]) => {
  const values = [...before, ...after];
  if (!values.length || !values.every(plain)) return null;
  if (values.every(value => typeof value.id === "string")) return "id";
  if (values.every(value => typeof value.employeeId === "string")) return "employeeId";
  return null;
};

export function diffData(before: unknown, after: unknown, path: PathToken[] = []): DataPatch[] {
  if (same(before, after)) return [];
  if (Array.isArray(before) && Array.isArray(after)) {
    const key = keyedBy(before, after);
    if (key) {
      const left = new Map(before.map(value => [String((value as Record<string, unknown>)[key]), value]));
      const right = new Map(after.map(value => [String((value as Record<string, unknown>)[key]), value]));
      const result: DataPatch[] = [];
      for (const value of new Set([...left.keys(), ...right.keys()])) {
        const token: PathToken = {type:"key", key, value};
        if (!left.has(value) || !right.has(value)) result.push({path:[...path, token], before:clone(left.get(value)), after:clone(right.get(value))});
        else result.push(...diffData(left.get(value), right.get(value), [...path, token]));
      }
      return result;
    }
    if (before.length === after.length && before.every(plain) && after.every(plain)) {
      return before.flatMap((value, index) => diffData(value, after[index], [...path, {type:"index", index}]));
    }
    return [{path, before:clone(before), after:clone(after)}];
  }
  if (plain(before) && plain(after)) {
    const result: DataPatch[] = [];
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      result.push(...diffData(before[key], after[key], [...path, {type:"property", key}]));
    }
    return result;
  }
  return [{path, before:clone(before), after:clone(after)}];
}

const tokenSame = (a: PathToken, b: PathToken) => JSON.stringify(a) === JSON.stringify(b);
export const pathKey = (path: PathToken[]) => JSON.stringify(path);
export const pathsOverlap = (a: PathToken[], b: PathToken[]) => {
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index += 1) if (!tokenSame(a[index], b[index])) return false;
  return true;
};

function findKeyIndex(array: unknown[], token: Extract<PathToken, {type:"key"}>) {
  return array.findIndex(item => plain(item) && String(item[token.key]) === token.value);
}

export function valueAt(root: unknown, path: PathToken[]) {
  let current = root;
  for (const token of path) {
    if (token.type === "property") current = plain(current) ? current[token.key] : undefined;
    else if (token.type === "index") current = Array.isArray(current) ? current[token.index] : undefined;
    else if (Array.isArray(current)) {
      const index = findKeyIndex(current, token);
      current = index < 0 ? undefined : current[index];
    } else current = undefined;
  }
  return clone(current);
}

function applyOne(root: unknown, patch: DataPatch) {
  if (!patch.path.length) return clone(patch.after);
  // applyPatches owns this one cloned workspace. Re-cloning the full history for
  // every changed cell can block the browser during multi-month salary saves.
  const next = root;
  let current = next;
  for (let position = 0; position < patch.path.length - 1; position += 1) {
    const token = patch.path[position];
    if (token.type === "property" && plain(current)) current = current[token.key];
    else if (token.type === "index" && Array.isArray(current)) current = current[token.index];
    else if (token.type === "key" && Array.isArray(current)) {
      let index = findKeyIndex(current, token);
      if (index < 0) {
        current.push({[token.key]:token.value});
        index = current.length - 1;
      }
      current = current[index];
    }
  }
  const leaf = patch.path.at(-1)!;
  if (leaf.type === "property" && plain(current)) {
    if (patch.after === undefined) delete current[leaf.key];
    else current[leaf.key] = clone(patch.after);
  } else if (leaf.type === "index" && Array.isArray(current)) {
    if (patch.after === undefined) current.splice(leaf.index, 1);
    else current[leaf.index] = clone(patch.after);
  } else if (leaf.type === "key" && Array.isArray(current)) {
    const index = findKeyIndex(current, leaf);
    if (patch.after === undefined) {
      if (index >= 0) current.splice(index, 1);
    } else if (index >= 0) current[index] = clone(patch.after);
    else current.push(clone(patch.after));
  }
  return next;
}

export function applyPatches<T>(root: T, patches: DataPatch[]): T {
  let result: unknown = clone(root);
  for (const patch of patches) result = applyOne(result, patch);
  return result as T;
}

export function findConflicts(local: DataPatch[], remote: DataPatch[]) {
  return local.filter(localPatch => remote.some(remotePatch => pathsOverlap(localPatch.path, remotePatch.path)));
}
