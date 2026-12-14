type Status = { id: string; initial?: boolean; completed?: boolean };

export function materialStatusRoles(statuses: readonly Status[]) {
  return {
    initial: statuses.find(status => status.initial === true)?.id ?? statuses[0]?.id,
    completed: statuses.find(status => status.completed === true)?.id ?? statuses.at(-1)?.id,
  };
}

// Older lists used their first and last items as roles. Store those IDs before changing the order.
export function preserveMaterialStatusRoles<T extends Status>(next: readonly T[], previous: readonly Status[]): T[] {
  const roles = materialStatusRoles(previous);
  const initial = next.some(status => status.id === roles.initial) ? roles.initial : next[0]?.id;
  const completed = next.some(status => status.id === roles.completed) ? roles.completed : next.at(-1)?.id;
  return next.map(status => ({ ...status, initial: status.id === initial, completed: status.id === completed }));
}
