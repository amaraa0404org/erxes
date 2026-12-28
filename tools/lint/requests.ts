// What a plain Worker allows: a socket, a timer or a promise belongs to the request that made it,
// and another request that waits for it hangs. So none of them outlives its request in a module.
import { defineRule, type ESTree } from 'vite-plus/lint/plugins';

const FUNCTIONS = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
  'TSDeclareFunction',
]);

/** What runs later than its module loads: a function, and a field each object gets anew. */
const runsLater = (node: ESTree.Node) =>
  FUNCTIONS.has(node.type) || (node.type === 'PropertyDefinition' && !node.static);

/** The nearest of those around the node; null when it runs as its module loads. */
const laterAround = (node: ESTree.Node): ESTree.Node | null => {
  const { parent } = node;

  if (!parent) return null;

  return runsLater(parent) ? parent : laterAround(parent);
};

/** Whether the value lives as long as its module: made as that loads, or by a call that does. */
const isKept = (node: ESTree.Node): boolean => {
  const around = laterAround(node);

  if (!around) return true;

  // `serverState(() => new Map())`: what the module's own call makes, it keeps.
  return around.parent?.type === 'CallExpression' && isKept(around.parent);
};

const calleeName = ({ callee }: ESTree.CallExpression | ESTree.NewExpression) => {
  if (callee.type === 'Identifier') return callee.name;

  return callee.type === 'MemberExpression' && callee.property.type === 'Identifier'
    ? callee.property.name
    : null;
};

/** Whether a value of this type holds a promise: not a function, which makes a new one. */
const holdsPromise = (type: ESTree.TSType | null | undefined): boolean => {
  switch (type?.type) {
    case 'TSTypeReference':
      return (
        (type.typeName.type === 'Identifier' && type.typeName.name === 'Promise') ||
        (type.typeArguments?.params.some(holdsPromise) ?? false)
      );
    case 'TSUnionType':
    case 'TSIntersectionType':
      return type.types.some(holdsPromise);
    case 'TSArrayType':
      return holdsPromise(type.elementType);
    case 'TSTypeLiteral':
      return type.members.some(
        (member) =>
          member.type === 'TSPropertySignature' &&
          holdsPromise(member.typeAnnotation?.typeAnnotation),
      );
    default:
      return false;
  }
};

const GONE = new Set(['perHost', 'runInHost']);

/** State by host kept sockets and promises for the requests after the one that made them. */
export const noHostStateRule = defineRule({
  meta: {
    type: 'problem',
    docs: { description: 'Disallow perHost and runInHost.' },
    messages: {
      gone: '{{name}} is gone. Keep finished values with keptFor (lib/kept.ts), and what the long-running server has open with serverState (lib/serverState.ts).',
    },
  },
  createOnce(context) {
    const check = (node: ESTree.Node, name: string) => {
      if (GONE.has(name)) context.report({ node, messageId: 'gone', data: { name } });
    };

    return {
      ImportSpecifier(node) {
        if (node.imported.type === 'Identifier') check(node, node.imported.name);
      },
      Identifier(node) {
        if (node.parent.type !== 'ImportSpecifier') check(node, node.name);
      },
    };
  },
});

/** Requests connect through `getPool()`, which gives each one connections of its own. */
export const noModulePoolRule = defineRule({
  meta: {
    type: 'problem',
    docs: { description: 'Disallow a database pool that lives as long as its module.' },
    messages: {
      pool: 'On Workers a request can’t use a connection another one opened. Use withOrg, withSystem or getPool(), which open them for each request (perRequest in packages/db).',
    },
  },
  createOnce(context) {
    const check = (node: ESTree.CallExpression | ESTree.NewExpression, name: string) => {
      if (calleeName(node) === name && isKept(node)) context.report({ node, messageId: 'pool' });
    };

    return {
      NewExpression: (node) => check(node, 'Pool'),
      CallExpression: (node) => check(node, 'openPool'),
    };
  },
});

/** A read under way ends with the request that began it, and whoever else waits for it hangs. */
export const noKeptPromiseRule = defineRule({
  meta: {
    type: 'problem',
    docs: { description: 'Disallow a promise that lives as long as its module.' },
    messages: {
      promise:
        'On Workers a promise ends with the request that made it, and another request waiting for it hangs. Keep what it ended with: keptFor (lib/kept.ts).',
    },
  },
  createOnce: (context) => ({
    VariableDeclarator(node) {
      const type = node.id.typeAnnotation?.typeAnnotation;

      if (holdsPromise(type) && isKept(node)) context.report({ node, messageId: 'promise' });
    },
    NewExpression(node) {
      if (node.typeArguments?.params.some(holdsPromise) && isKept(node))
        context.report({ node, messageId: 'promise' });
    },
  }),
});

const SERVES = new Set(['handleAsNodeRequest', 'httpServerHandler']);

const isInDurableObject = (node: ESTree.Node): boolean => {
  const { parent } = node;

  if (!parent) return false;

  if (parent.type === 'ClassDeclaration' || parent.type === 'ClassExpression') {
    const { superClass } = parent;

    if (superClass?.type === 'Identifier' && superClass.name === 'DurableObject') return true;
  }

  return isInDurableObject(parent);
};

/** One Durable Object is one thread in one place: HTTP belongs to a plain Worker. */
export const noHttpObjectRule = defineRule({
  meta: {
    type: 'problem',
    docs: { description: 'Disallow a node:http app inside a Durable Object.' },
    messages: {
      object:
        'A Durable Object answers one request at a time from one place. Serve HTTP from the plain Worker (worker/serveApp.ts).',
    },
  },
  createOnce: (context) => ({
    CallExpression(node) {
      const name = calleeName(node);

      if (name && SERVES.has(name) && isInDurableObject(node))
        context.report({ node, messageId: 'object' });
    },
  }),
});
