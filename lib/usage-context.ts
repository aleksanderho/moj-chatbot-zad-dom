import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

const contexts = new AsyncLocalStorage<Request>();
export const usageRequest = () => contexts.getStore();
export function withUsageContext<T>(request: Request, action: () => T): T {
  return contexts.run(request, action);
}
