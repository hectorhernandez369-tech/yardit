export async function businesses(user, entities) {
  const email = user.email?.trim().toLowerCase();
  const owned = [{owner_user_id:user.id}];
  if (email) owned.push({owner_user_id:email}, {owner_email:email});
  const links = email ? await entities.VendorAuthorizedUser.filter({authorized_email:email}) : [];
  const assigned = links.filter(x=>["active","accepted"].includes(x.status)).map(x=>x.vendor_account_id).filter(Boolean);
  const accounts = await entities.VendorAccount.filter({$or:assigned.length ? [...owned,{id:{$in:assigned}}] : owned});
  const allowed = accounts.filter(a=>a.is_active!==false && !a.is_internal_admin_vendor &&
    !["league","team","league_team","tournament_organizer"].includes(a.organization_type) &&
    (a.owner_user_id===user.id || (email && [a.owner_user_id,a.owner_email].includes(email)) ||
      links.some(l=>l.vendor_account_id===a.id && ["active","accepted"].includes(l.status) &&
        (l.created_by_id===a.owner_user_id || (l.created_by && l.created_by===a.owner_email)))));
  const choices = allowed.map(a=>({id:a.id,name:a.business_name || a.vendor_display_name || "Vendor"}));
  return choices.length ? choices : [{id:"private-test",name:"Private test business"}];
}
async function hash(secret) {
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
}

export async function loginGrant(challenge) {
  if(typeof challenge!=="string" || !/^[a-f0-9]{64}$/.test(challenge)) return null;
  const salt=await hash(crypto.randomUUID()+crypto.randomUUID());
  return {salt,digest:await hash(challenge+salt)};
}

export async function deviceOwner(secret, entities, now) {
  if(!/^[a-f0-9-]{72}([a-f0-9]{64})?$/.test(secret)) return null;
  const digest=secret.length===72 ? await hash(secret) : await hash(await hash(secret.slice(0,72))+secret.slice(72));
  const devices=await entities.VendorWidgetDevice.filter({digest});
  if(devices.length!==1 || !(devices[0].expires>now))return null;
  const [user]=await entities.User.filter({id:devices[0].tester});
  return user?.id===devices[0].tester ? user : null;
}
