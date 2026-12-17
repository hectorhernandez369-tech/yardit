// Only active staff may receive privileged alerts. Roles come from platform
// authentication or a server lookup, never from a request payload.
export async function isCurrentAlertAdmin(entities, id, masterOnly = false) {
  if (!id || typeof id !== 'string') return false;
  const [users, profiles] = await Promise.all([
    entities.User.filter({id}, '-created_date', 1),
    entities.AdminProfile.filter({user_id:id, is_active:true}, '-created_date', 10),
  ]);
  if (users[0]?.id !== id || !['master','super_master','admin','supervisor'].includes(users[0].role)) return false;
  return profiles.some(p => p.user_id === id && p.is_active === true && (!masterOnly || p.role_label === 'master'));
}
