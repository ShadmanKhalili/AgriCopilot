import React, { lazy, useState } from 'react';

/**
 * A screen loaded when it is first opened. A failed download is tried once more
 * after a moment. `React.lazy` remembers a failure for good, so "try again" on
 * the error card could never work; here the next opening asks for the file again.
 */
export function lazyWithRetry<P extends object>(factory: () => Promise<{ default: React.ComponentType<P> }>): React.ComponentType<P> {
  const fresh = (): React.LazyExoticComponent<React.ComponentType<P>> =>
    lazy(() =>
      factory()
        .catch(() => new Promise((resolve) => setTimeout(resolve, 600)).then(factory))
        .catch((error) => {
          current = fresh();
          throw error;
        })
    );
  let current = fresh();

  return function LazyScreen(props: P) {
    const [Screen] = useState(() => current);
    return React.createElement(Screen as unknown as React.ComponentType<P>, props);
  };
}
