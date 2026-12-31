// PURPOSE: Agent webhook.d module or file in aave-keeper-base.
export const AGENT_WEBHOOK_PATH: string;
export const AGENT_WEBHOOK_EVENTS: readonly string[];
export function agentWebhookRoute(
  req: Request,
  env: { RELAY_KEEPER_TOKEN?: string } | Record<string, unknown>,
): Promise<Response>;
