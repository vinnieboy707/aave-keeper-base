/**
 * Secrets are set with `wrangler secret put` and are not in wrangler.jsonc,
 * so they are declared here beside the generated Env bindings.
 */
export type AppEnv = Env & {
  MARKETPLACE_KEY?: string;
  ADMIN_TOKEN?: string;
};
