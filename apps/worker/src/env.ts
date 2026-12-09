export interface Env {
  FPL_KV: KVNamespace;
  BRAIN: DurableObjectNamespace<import('./brain').Brain>;
  ASSETS: Fetcher;
}
