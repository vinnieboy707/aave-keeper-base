// PURPOSE: No empty catch module or file in aave-keeper-base.
"use strict";
// Local strict-preset rule: an empty catch block swallows the failure.
module.exports = {
  meta: {
    type: "problem",
    docs: { description: "disallow an empty catch block with no stated reason" },
    schema: [],
    messages: { empty: "empty catch swallows the failure; handle it, rethrow it, or state why in a comment" }
  },
  create(context) {
    const source = context.getSourceCode();
    return {
      CatchClause(node) {
        const body = source.getText(node.body).slice(1, -1).trim();
        if (body === "") context.report({ node: node.body, messageId: "empty" });
      }
    };
  }
};
