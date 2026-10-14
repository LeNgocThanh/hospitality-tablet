export function buildAuditActor(user: any) {
  if (!user) return { source: 'admin' };
  if (user.type === 'env_admin' || user.role === 'admin') {
    return {
      source: 'env_admin',
      userId: user.userId ?? user.sub ?? 'admin',
      username: user.username ?? 'admin',
      displayName: user.displayName ?? user.username ?? 'Env admin',
      role: user.role ?? 'admin',
    };
  }

  return {
    source: 'user',
    userId: user.userId ?? user.sub,
    username: user.username,
    email: user.email,
    displayName: user.displayName ?? user.username ?? user.email ?? user.userId ?? user.sub,
    role: user.role,
  };
}

export function buildAuditActorLabel(user: any) {
  const actor = buildAuditActor(user);
  if (actor.source === 'env_admin') return actor.displayName ?? 'Env admin';
  return actor.displayName ?? actor.username ?? actor.email ?? actor.userId ?? 'User';
}
