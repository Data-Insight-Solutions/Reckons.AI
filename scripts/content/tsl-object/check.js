/**
 * Script-tier check on generated object code, before it is run (F305.1). Plain JavaScript, because
 * the generator (Node) and the studio page (browser) must apply the same rules.
 *
 * Generated code may use TSL, kit, and plain arithmetic. Any other free name is refused, so the
 * code cannot reach the network, the page or storage. This is an allowlist on purpose: a list of
 * forbidden names is never complete. The generator also runs it in a browser with no network.
 */
import * as acorn from 'acorn';

const ALLOWED = new Set(['TSL', 'kit', 'Math', 'Array', 'Number', 'undefined', 'NaN', 'Infinity']);
/** Property names that lead from any value back to the Function constructor. */
const FORBIDDEN_MEMBERS = new Set(['constructor', '__proto__', 'prototype', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__']);
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

/** @param {string} code @returns {any} */
const parse = (code) => acorn.parse(code, { ecmaVersion: 2022, sourceType: 'module', locations: true, allowImportExportEverywhere: true });

/** Visit every node with its parent and the key it sits under. @param {any} node @param {(n: any, parent: any, key: string) => void} fn */
function walk(node, fn, parent = null, key = '') {
  fn(node, parent, key);
  for (const k of Object.keys(node)) {
    if (k === 'loc') continue;
    for (const c of Array.isArray(node[k]) ? node[k] : [node[k]]) if (c && typeof c.type === 'string') walk(c, fn, node, k);
  }
}

/** The names a pattern declares. @param {any} p @returns {string[]} */
function names(p) {
  switch (p?.type) {
    case 'Identifier': return [p.name];
    case 'ObjectPattern': return p.properties.flatMap((/** @type {any} */ q) => names(q.type === 'RestElement' ? q.argument : q.value));
    case 'ArrayPattern': return p.elements.flatMap(names);
    case 'AssignmentPattern': return names(p.left);
    case 'RestElement': return names(p.argument);
    default: return [];
  }
}

/** The longest code block of a reply, without imports or exports. @param {string} reply */
export function extractCode(reply) {
  const blocks = [...reply.matchAll(/```(?:js|javascript|ts|typescript|jsx|tsx)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  const code = blocks.sort((a, b) => b.length - a.length)[0] ?? reply.replace(/^```\w*\s*\n?/, '');
  return code.replace(/^\s*import\s.*from\s*['"]three\/tsl['"];?\s*$/gm, '').replace(/\bexport\s+(default\s+)?(?=function\s+build)/g, '').trim();
}

/**
 * A real TSL function used but not listed on the first line is a slip a script can fix, so it does
 * not cost the model a try. Added on line 1, so error line numbers stay true.
 * @param {string} code @param {(name: string) => boolean} inTSL
 */
export function addMissingTSL(code, inTSL) {
  const missing = checkSource(code).flatMap((p) => /^line \d+: ([\w$]+) is not defined/.exec(p)?.[1] ?? []).filter(inTSL);
  return missing.length ? `const { ${missing.join(', ')} } = TSL; ${code}` : code;
}

/** Every reason this code may not run; empty when it may. @param {string} code @returns {string[]} */
export function checkSource(code) {
  let tree;
  try {
    tree = parse(code);
  } catch (e) {
    return [`syntax error: ${/** @type {Error} */ (e).message}`];
  }
  const problems = new Set(), declared = new Set(), used = new Map();
  walk(tree, (n, parent, key) => {
    const at = `line ${n.loc.start.line}`;
    if (n.type === 'VariableDeclarator') names(n.id).forEach((x) => declared.add(x));
    if (FUNCTIONS.has(n.type)) {
      if (n.id) declared.add(n.id.name);
      n.params.flatMap(names).forEach((/** @type {string} */ x) => declared.add(x));
    }
    if (n.type.startsWith('Import') || n.type.startsWith('Export')) problems.add(`${at}: no imports or exports; TSL and kit already exist`);
    if (['ThisExpression', 'MetaProperty', 'ClassDeclaration', 'ClassExpression', 'WithStatement'].includes(n.type)) problems.add(`${at}: do not use this, new.target or class`);
    if (n.type === 'WhileStatement' || n.type === 'DoWhileStatement' || (n.type === 'ForStatement' && !(n.test && n.update))) problems.add(`${at}: use a for loop with a fixed count, not while`);
    if ((n.type === 'Property' || n.type === 'MethodDefinition') && n.computed) problems.add(`${at}: no computed property names`);
    const memberName = parent && ((parent.type === 'MemberExpression' && key === 'property' && !parent.computed) || (parent.type === 'Property' && key === 'key' && !parent.computed));
    if (memberName && FORBIDDEN_MEMBERS.has(n.name ?? n.value)) problems.add(`${at}: .${n.name ?? n.value} is not allowed`);
    if (n.type === 'Identifier' && !used.has(n.name)) {
      const label = parent && ['LabeledStatement', 'BreakStatement', 'ContinueStatement'].includes(parent.type);
      if (!memberName && !label) used.set(n.name, at);
    }
  });
  if (!tree.body.some((/** @type {any} */ n) => n.type === 'FunctionDeclaration' && n.id?.name === 'build')) problems.add('there is no top-level function build() { ... }');
  for (const [name, at] of used) {
    if (!declared.has(name) && !ALLOWED.has(name)) problems.add(`${at}: ${name} is not defined. If it is a TSL function, add it to the destructuring on the first line; otherwise use only TSL and kit`);
  }
  return [...problems];
}

/**
 * Force every square-bracket index to a number. Without this, `x[k]` with k = 'constructor' would
 * reach a member the check above refuses by name; a static check cannot know what k holds.
 * @param {string} code
 */
export function numericIndexes(code) {
  /** @type {{ at: number, text: string }[]} */
  const inserts = [];
  walk(parse(code), (n) => {
    if (n.type === 'MemberExpression' && n.computed && !(n.property.type === 'Literal' && typeof n.property.value === 'number')) inserts.push({ at: n.property.start, text: '+(' }, { at: n.property.end, text: ')' });
  });
  return inserts.sort((a, b) => b.at - a.at).reduce((s, i) => s.slice(0, i.at) + i.text + s.slice(i.at), code);
}
