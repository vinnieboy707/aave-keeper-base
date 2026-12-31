// PURPOSE: No floating promise module or file in aave-keeper-base.
"use strict";
// Local strict-preset rule: unawaited promise chains and async IIFEs as bare
// statements are floating promises.
module.exports = {
  meta: {
    type: "problem",
    docs: { description: "disallow unawaited promise chains and async IIFEs as bare statements" },
    schema: [],
    messages: { floating: "this promise is not awaited or returned; await it, return it, or handle its rejection" }
  },
  create(context) {
    return {
      ExpressionStatement(node) {
        const expr = node.expression;
        if (expr.type !== "CallExpression" || !expr.callee) return;
        if (expr.callee.type === "MemberExpression" && !expr.callee.computed && expr.callee.property && expr.callee.property.type === "Identifier") {
          const name = expr.callee.property.name;
          let wired = false;
          let inner = expr;
          while (inner && inner.type === "CallExpression" && inner.callee && inner.callee.type === "MemberExpression" && !inner.callee.computed && inner.callee.property && inner.callee.property.type === "Identifier") {
            const prop = inner.callee.property.name;
            if (prop === "catch") wired = true;
            if (prop === "then" && inner.arguments.length >= 2) wired = true;
            inner = inner.callee.object;
          }
          if (wired) return;
          if (name === "then" || name === "finally") {
            context.report({ node, messageId: "floating" });
            return;
          }
          if (expr.callee.object && expr.callee.object.type === "Identifier" && expr.callee.object.name === "Promise" && ["resolve", "reject", "all", "allSettled", "race", "any"].includes(name)) {
            context.report({ node, messageId: "floating" });
          }
          return;
        }
        if (expr.callee.type === "ArrowFunctionExpression" || expr.callee.type === "FunctionExpression") {
          if (expr.callee.async) context.report({ node, messageId: "floating" });
        }
      }
    };
  }
};
