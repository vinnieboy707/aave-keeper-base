// PURPOSE: No swallowed promise module or file in aave-keeper-base.
"use strict";
// Local strict-preset rule: a .catch handler that discards the rejection
// without passing a handled fallback is a swallowed promise.
function literalSwallow(node) {
  if (!node) return false;
  if (node.type === "Identifier" && node.name === "undefined") return true;
  if (node.type === "Literal" && (node.value === null || node.value === false || node.value === undefined)) return true;
  if (node.type === "UnaryExpression" && node.operator === "void") return true;
  return false;
}

module.exports = {
  meta: {
    type: "problem",
    docs: { description: "disallow a .catch handler that discards the rejection" },
    schema: [],
    messages: { swallowed: "this .catch swallows the rejection; handle it, log it, rethrow it, or state why in a comment" }
  },
  create(context) {
    const source = context.getSourceCode();
    return {
      CallExpression(node) {
        if (!node.callee || node.callee.type !== "MemberExpression" || node.callee.computed) return;
        if (!node.callee.property || node.callee.property.type !== "Identifier" || node.callee.property.name !== "catch") return;
        const handler = node.arguments[0];
        if (!handler || (handler.type !== "ArrowFunctionExpression" && handler.type !== "FunctionExpression")) return;
        let swallowed = false;
        const isBlock = handler.body.type === "BlockStatement";
        const bodyText = source.getText(handler.body).slice(1, -1).trim();
        if (isBlock && handler.body.body.length === 0) swallowed = bodyText === "";
        else if (isBlock && handler.body.body.length === 1 && handler.body.body[0].type === "ReturnStatement") swallowed = literalSwallow(handler.body.body[0].argument);
        else if (!isBlock) swallowed = literalSwallow(handler.body);
        if (!swallowed) return;
        // An awaited, returned or assigned fallback is a handled degradation; a bare one is swallowed.
        let parent = node.parent;
        let consumed = false;
        while (parent) {
          if (["AwaitExpression", "ReturnStatement", "VariableDeclarator", "AssignmentExpression", "Property", "ArrayExpression", "CallExpression"].includes(parent.type)) {
            if (parent.type === "ExpressionStatement") break;
            consumed = true;
          }
          if (parent.type === "ExpressionStatement" || parent.type === "Program") break;
          parent = parent.parent;
        }
        if (!consumed) context.report({ node: handler, messageId: "swallowed" });
      }
    };
  }
};
