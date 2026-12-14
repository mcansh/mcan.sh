import { AsyncLocalStorage } from "node:async_hooks"

type WaitUntil = (promise: Promise<unknown>) => void

const waitUntilStorage = new AsyncLocalStorage<WaitUntil>()

export function withWaitUntil<T>(waitUntil: WaitUntil, run: () => T): T {
  return waitUntilStorage.run(waitUntil, run)
}

export function defer(promise: Promise<unknown>): void {
  let waitUntil = waitUntilStorage.getStore()
  if (waitUntil !== undefined) {
    waitUntil(promise)
    return
  }
  void promise
}
