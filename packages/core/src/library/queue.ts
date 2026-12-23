// SPDX-License-Identifier: AGPL-3.0-or-later
// Runs tasks one at a time, in the order they were asked for. A change to a
// stored record is a read followed by a write, so two at once would lose one.

export type Enqueue = <T>(task: () => Promise<T>) => Promise<T>;

export function createQueue(): Enqueue {
  let last: Promise<unknown> = Promise.resolve();
  return (task) => {
    const run = last.then(task);
    last = run.catch(() => undefined);
    return run;
  };
}
