// Only a stored invitation or application can generate a vendor alert. Actor
// comes from auth.me(). Never accept a recipient, message or link from the UI.
const emailOf = value => typeof value === "string" ? value.trim().toLowerCase() : "";
const businessName = account => String(account.business_name || "A business").trim().slice(0, 70);
const validId = id => typeof id === "string" && /^[\w-]{1,100}$/.test(id);

async function one(model, id) {
  if (!validId(id)) return null;
  const [record] = await model.filter({id}, "-created_date", 1);
  return record;
}

async function verifiedUserId(entities, email) {
  if (!email || !email.includes("@")) return null;
  const matches = await entities.User.filter({email}, "-created_date", 2);
  const [user] = matches;
  return matches.length === 1 && user.is_verified === true && emailOf(user.email) === email ? user.id : null;
}

async function business(entities, id) {
  const account = await one(entities.VendorAccount, id);
  if (!account || account.is_active === false) return null;
  // Only legacy records without an owner ID can use a verified owner email.
  // The public contact email is never a push address.
  const owner = validId(account.owner_user_id) ? account.owner_user_id
    : await verifiedUserId(entities, emailOf(account.owner_user_id || account.owner_email));
  return owner ? {id:account.id, owner, name:businessName(account)} : null;
}

async function canManageVendors(entities, event, host, userId) {
  if (host.owner === userId) return true;
  const roles = await entities.EventCollaborator.filter({
    event_id:event.id, status:"accepted", invited_by_user_id:host.owner,
  });
  for (const role of roles) {
    if (role.created_by_id !== host.owner || !["owner","co_host","vendor_manager"].includes(role.role) ||
        role.permissions?.can_invite_vendors === false) continue;
    const account = await business(entities, role.organization_id);
    if (account?.owner === userId) return true;
  }
  return false;
}

async function accessAlert(e, userId, row) {
  if (row.status !== "pending" || row.created_by_id !== userId || row.added_by_owner_user_id !== userId) return null;
  const vendor = await business(e, row.vendor_account_id);
  const email = emailOf(row.authorized_email);
  if (vendor?.owner !== userId || !email.includes("@")) return null;
  const target = await verifiedUserId(e, email);
  return {
    target, email, type:"vendor_access_invite", title:"Vendor Dashboard Invitation",
    message:`You've been invited to access ${vendor.name} on Yardit.`,
    related_entity_type:"VendorAuthorizedUser", related_entity_id:row.id, deep_link:"/Notifications",
    metadata:{authorized_user_id:row.id, vendor_account_id:vendor.id, business_name:vendor.name},
  };
}

async function eventAlert(e, userId, source, row) {
  const event = await one(e.VendorEvent, row.event_id);
  if (!event || ["cancelled","completed"].includes(event.status)) return null;
  const [host, vendor] = await Promise.all([
    business(e, event.organizer_business_id),
    business(e, source === "collaborator" ? row.organization_id : row.vendor_business_id),
  ]);
  if (!host || !vendor || host.id === vendor.id) return null;
  const name = String(event.title || "the event").trim().slice(0, 80);
  const details = "/VendorEventDetail?id=" + encodeURIComponent(event.id);
  const dashboard = "/VendorEventDashboard?id=" + encodeURIComponent(event.id);
  const common = {related_entity_type:"VendorEvent", related_entity_id:event.id};
  if (source === "collaborator") {
    if (row.invited_by_user_id !== host.owner || row.created_by_id !== host.owner) return null;
    const metadata = {event_id:event.id, collaborator_id:row.id, organization_id:vendor.id, role:row.role};
    if (row.status === "pending" && userId === host.owner) {
      return {...common, metadata, target:vendor.owner, type:"event_collaboration_invite",
        title:"Event Collaboration Invitation", message:`${host.name} invited ${vendor.name} to collaborate on ${name}.`,
        deep_link:`/VendorDashboard?tab=events&collabInvite=${encodeURIComponent(row.id)}&eventId=${encodeURIComponent(event.id)}`};
    }
    if (userId !== vendor.owner || !["accepted","declined"].includes(row.status)) return null;
    return {...common, metadata, target:host.owner, type:"event_collaboration_" + row.status,
      title:row.status === "accepted" ? "Collaboration Invite Accepted" : "Collaboration Invite Declined",
      message:`${vendor.name} ${row.status} the collaboration invite for ${name}.`, deep_link:dashboard};
  }

  if (row.vendor_user_id !== vendor.owner &&
      await verifiedUserId(e, emailOf(row.vendor_user_id)) !== vendor.owner) return null;
  const metadata = {event_id:event.id, vendor_business_id:vendor.id,
    ...(source === "event" ? {invite_id:row.id} : {request_id:row.id})};
  if (source === "event") {
    if (!validId(row.created_by_id) || !await canManageVendors(e, event, host, row.created_by_id)) return null;
    if (row.status === "invited" && userId === row.created_by_id) {
      return {...common, metadata, target:vendor.owner, type:"vendor_event_invite",
        title:"Vendor Event Invitation", message:`${host.name} invited you to join ${name}.`, deep_link:"/Notifications"};
    }
    if (userId !== vendor.owner || !["accepted","pending_setup","declined"].includes(row.status)) return null;
    const answer = row.status === "declined" ? "declined" : "accepted";
    return {...common, metadata, target:host.owner, type:"vendor_event", title:"Vendor invitation " + answer,
      message:`${vendor.name} ${answer} your invitation to ${name}.`, deep_link:dashboard};
  }

  // Applications come from submitVendorEventJoinRequest. Legacy client-side
  // applications must have been authored by the requesting business owner.
  if (!String(row.created_by_id || "").startsWith("service_") && row.created_by_id !== vendor.owner) return null;
  if (row.status === "pending" && userId === vendor.owner) {
    return {...common, metadata, target:host.owner, type:"vendor_event", title:"New vendor request",
      message:`${vendor.name} requested to join ${name}.`, deep_link:dashboard};
  }
  if (!["approved","denied"].includes(row.status) || !await canManageVendors(e, event, host, userId)) return null;
  return {...common, metadata, target:vendor.owner, type:"vendor_event", title:"Vendor request " + row.status,
    message:`Your request to join ${name} was ${row.status}.`, deep_link:details};
}

export async function queueVendorInvitation(e, actor, source, id) {
  if (!actor?.id || !validId(id) || !["access","collaborator","event","request"].includes(source)) return false;
  const model = {access:e.VendorAuthorizedUser, collaborator:e.EventCollaborator,
    event:e.EventVendorInvite, request:e.EventVendorRequest}[source];
  const row = await one(model, id);
  if (!row) return false;
  const first = ["pending","invited"].includes(row.status);
  const field = first ? "invitation_alert_at" : "response_alert_at";
  const data = source === "access" ? await accessAlert(e, actor.id, row) : await eventAlert(e, actor.id, source, row);
  if (!data) return false;
  if (data.target === actor.id || row[field] || (source === "access" && row.invite_notification_id)) return true;

  const {target,email,...notification} = data;
  const dedupe_key = `vendor_${source}_${id}_${first ? "invitation" : "response"}`;
  const now = new Date().toISOString();
  const claim = await model.updateMany({id, status:row.status, $or:[{[field]:{$exists:false}}, {[field]:null}]},
    {$set:{[field]:now}});
  if (claim.updated !== 1) return true;
  let saved;
  try {
    const [prior] = await e.Notification.filter({dedupe_key}, "-created_date", 1);
    saved = prior || await e.Notification.create({
      ...notification, dedupe_key, read:false, is_read:false, registry_status:"active",
      ...(target ? {user_id:target, userId:target, delivery_methods:["push","bell"]}
                 : {user_email:email, delivery_methods:["bell"]}),
    });
  } catch (error) {
    await model.updateMany({id,[field]:now}, {$unset:{[field]:""}});
    throw error;
  }
  if (source === "access") await model.update(id, {invite_notification_id:saved.id});
  return true;
}

// Both the bell dropdown and the push destination use the same response path.
// A read receipt does not accept or discard an invitation.
export async function respondVendorInvitation(e, actor, notificationId, action) {
  if (!actor?.id || !["accept","decline"].includes(action)) return false;
  const notice = await one(e.Notification, notificationId);
  const target = notice?.user_id || notice?.userId;
  if (!notice || (target && target !== actor.id) ||
      (!target && (!actor.email || emailOf(notice.user_email) !== emailOf(actor.email)))) return false;
  const accepted = action === "accept";
  const now = new Date().toISOString();
  let message;
  if (notice.type === "vendor_access_invite") {
    const invite = await one(e.VendorAuthorizedUser, notice.metadata?.authorized_user_id);
    if (!invite || invite.id !== notice.related_entity_id || !actor.email ||
        emailOf(invite.authorized_email) !== emailOf(actor.email) || (actor.is_verified !== true && await verifiedUserId(e, emailOf(actor.email)) !== actor.id)) return false;
    const account = await business(e, invite.vendor_account_id);
    if (!account || account.owner !== invite.created_by_id || account.owner !== invite.added_by_owner_user_id ||
        notice.metadata?.vendor_account_id !== account.id) return false;
    const result = await e.VendorAuthorizedUser.updateMany({
      id:invite.id, status:"pending", authorized_email:invite.authorized_email, vendor_account_id:account.id,
    }, {$set:accepted ? {status:"accepted", accepted_at:now} : {status:"denied", denied_at:now}});
    if (result.updated !== 1) return false;
    message = `You ${accepted ? "accepted" : "declined"} access to ${account.name}.`;
  } else if (notice.type === "vendor_event_invite") {
    const invite = await one(e.EventVendorInvite, notice.metadata?.invite_id);
    if (!invite || invite.status !== "invited" || invite.event_id !== notice.related_entity_id ||
        invite.vendor_business_id !== notice.metadata?.vendor_business_id) return false;
    const status = accepted ? "pending_setup" : "declined";
    if (!await eventAlert(e,actor.id,"event",{...invite,status})) return false;
    const result = await e.EventVendorInvite.updateMany({
      id:invite.id, status:"invited", event_id:invite.event_id, vendor_business_id:invite.vendor_business_id,
    }, {$set:{status, updated_at:now}});
    if (result.updated !== 1) return false;
    message = `You ${accepted ? "accepted" : "declined"} this event invitation.`;
    await queueVendorInvitation(e,actor,"event",invite.id).catch(() => console.warn("Invitation reply alert unavailable"));
  } else return false;
  await e.Notification.update(notice.id, {read:true, is_read:true, message,
    metadata:{...notice.metadata, invitation_answer:action}});
  return true;
}
