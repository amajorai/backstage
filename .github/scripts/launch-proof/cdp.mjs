// A small Chrome DevTools Protocol client for the launch proof: commands,
// events, and two helpers that run an expression in the page.

/** Opens the DevTools socket of one target. */
export function connect(url) {
  return new Promise((ready, failed) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    const listeners = new Set();
    let nextId = 1;

    const cdp = {
      /** Sends one command and resolves with its result. */
      send(method, params = {}) {
        const id = nextId++;
        return new Promise((done, fail) => {
          pending.set(id, { done, fail, method });
          socket.send(JSON.stringify({ id, method, params }));
        });
      },
      /** Calls `listener(method, params)` for every event. */
      on(listener) {
        listeners.add(listener);
      },
      /** Resolves at the next event of that name, or rejects after `ms`. */
      once(method, ms) {
        return new Promise((done, fail) => {
          const listener = (name, params) => {
            if (name === method) {
              clearTimeout(timer);
              listeners.delete(listener);
              done(params);
            }
          };
          const timer = setTimeout(() => {
            listeners.delete(listener);
            fail(new Error(`No ${method} within ${ms} ms`));
          }, ms);
          listeners.add(listener);
        });
      },
      close() {
        socket.close();
      },
    };

    socket.onopen = () => ready(cdp);
    socket.onerror = () => failed(new Error(`Could not open the DevTools socket ${url}`));
    socket.onclose = () => {
      for (const { fail, method } of pending.values()) {
        fail(new Error(`The DevTools socket closed before ${method} was answered`));
      }
      pending.clear();
    };
    socket.onmessage = (message) => {
      const data = JSON.parse(message.data);
      if (data.id === undefined) {
        for (const listener of listeners) {
          listener(data.method, data.params);
        }
        return;
      }
      const call = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) {
        call?.fail(new Error(`${call.method}: ${data.error.message}`));
      } else {
        call?.done(data.result);
      }
    };
  });
}

/** The value of an expression in the page; a promise is awaited. */
export async function evaluate(cdp, expression) {
  const { result, exceptionDetails } = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (exceptionDetails) {
    throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  }
  return result.value;
}

/** True once the expression is truthy, false when `ms` pass first. */
export async function waitFor(cdp, expression, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await evaluate(cdp, expression).catch(() => false)) {
      return true;
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  return false;
}
