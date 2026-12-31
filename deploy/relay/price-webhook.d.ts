// PURPOSE: Price webhook.d module or file in aave-keeper-base.
export declare const PRICE_PATH: string;
export declare function readPriceBody(raw: unknown): {
  event?: { source: string; chain: string; block: string; readAtUtc: string; prices: { asset: string; priceRaw: string; decimals?: number }[] };
  code?: string;
  error?: string;
};
export declare function priceWebhook(req: Request, env: Record<string, unknown>): Promise<Response>;
