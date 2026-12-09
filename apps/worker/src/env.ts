export interface Env {
  FPL_KV: KVNamespace;
  BRAIN: DurableObjectNamespace<import('./brain').Brain>;
  ASSETS: Fetcher;
  /** مؤقت للمرحلة 0 بس: حماية endpoints القياس */
  SPIKE_KEY?: string;
}
