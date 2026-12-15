// Only the invitation holds the unclaimed business. No email-based dashboard
// lookup can see it. The six digits are scoped to the verified owner email.
const DAY = 86400000;
const WINDOW = 10 * 60000;
const LOCK = 6 * 60000;
const permission = "vendors.flyers";
const ok = values => ({status:200, body:{ok:true,...values}});
const fail = (error,status=400) => ({status,body:{error}});
const changed = () => fail("That invitation changed. Refresh and try again.",409);
const unavailable = () => fail("Check the code and the email you used. If the code expired or was replaced, ask the Yardit team for a new one.",400);
const text = value => typeof value === "string" ? value.trim() : "";
const norm = value => text(value).toLowerCase();
const sameName = (a,b) => norm(a).replace(/\s+/g," ") === norm(b).replace(/\s+/g," ");
const validEmail = s => s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const isUsed = (row, hash) => row.digest === hash || row.retired?.includes(hash);

async function digest(email,code) {
  const bytes = new TextEncoder().encode("yardit-flyer-v1|" + email + "|" + code);
  const hash = await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
}
async function generate(email,rows) {
  // Uniform six-digit codes, no leading zero for handwritten handoffs.
  for(let attempt=0;attempt<40;attempt++){
    const raw=crypto.getRandomValues(new Uint32Array(1))[0];
    if(raw >= Math.floor(4294967296/900000)*900000)continue;
    const code=String(100000+raw%900000);
    const hash=await digest(email,code);
    if(!rows.some(r=>isUsed(r,hash)))return {code,hash};
  }
  throw Error("Code allocation unavailable");
}
function profile(input) {
  const limits={business_name:100,owner_email:254,business_category:65,phone:28,
    business_city:80,website:300,description:500};
  const out={};
  for(const [k,max] of Object.entries(limits)){
    const value=text(input?.[k]);
    if(value.length>max)return null;
    out[k]=value;
  }
  out.owner_email=norm(out.owner_email);
  if(!out.business_name||!out.business_category||!validEmail(out.owner_email))return null;
  if(out.website){
    try {
      const link=new URL(/^https?:\/\//i.test(out.website)?out.website:"https://"+out.website);
      if(link.protocol!=="https:" || !link.hostname.includes(".") || link.username || link.password)return null;
      out.website=link.href;
    }catch{return null;}
  }
  return out;
}
function summary(row,now){
  let status=row.state;
  if(status==="pending" && row.expires_at<=now)status="expired";
  if(status==="claiming" && row.lock_until<=now)status="retry";
  return {id:row.id,name:row.business_name,email:row.owner_email,status,
    expires:row.expires_at,issued:row.issued_at,claimed:row.claimed_at,revision:row.revision};
}
async function staffAccess(db,user){
  const rows=await db.AdminProfile.filter({user_id:user.id,is_active:true},"-created_date",5);
  const profile=rows.find(p=>p.user_id===user.id && p.is_active===true && norm(p.email)===norm(user.email));
  if(!profile)return null;
  if(["master","super_master"].includes(profile.role_label))return "all";
  return Array.isArray(profile.capabilities) && profile.capabilities.includes(permission) ? "own" : null;
}
async function duplicateAccount(db,email,name) {
  const owned=await db.VendorAccount.filter({owner_email:email},"-created_date",500);
  return owned.find(a=>a.is_active!==false && sameName(a.business_name,name));
}
async function issue(db,user,access,input,now){
  const table=db.VendorFlyerInvite;
  let existing=null;
  if(input.action==="replace"){
    if(!text(input.id))return changed();
    [existing]=await table.filter({id:input.id},"-created_date",1);
    if(!existing||existing.state!=="pending"||existing.revision!==input.revision||
      (access!=="all"&&existing.issued_by!==user.id))return changed();
  }
  const details=existing||profile(input.business);
  if(!details)return fail("Enter a business name, category and valid owner email. Use HTTPS for the website.");
  const email=details.owner_email;
  const [others,duplicate]=await Promise.all([
    table.filter({owner_email:email},"-created_date",500),
    duplicateAccount(db,email,details.business_name)
  ]);
  if(duplicate)return fail("That business already has a Yardit account. The owner can sign in to their dashboard.",409);
  if(!existing && others.some(row=>row.state!=="claimed"&&sameName(row.business_name,details.business_name)))
    return fail("This business already has an invitation. Replace its code from the invitations list or contact the issuing admin.",409);
  const {code,hash}=await generate(email,others);
  const fields={digest:hash,issued_at:now,expires_at:now+30*DAY,last_issued_by:user.id,
    window_start:0,failures:0,revision:(existing?.revision||0)+1};
  let row;
  if(existing){
    const result=await table.updateMany({id:existing.id,state:"pending",revision:existing.revision,digest:existing.digest},
      {$set:{...fields,retired:[...(existing.retired||[]),existing.digest]}});
    if(result.updated!==1)return changed();
    row={...existing,...fields};
  }else{
    row=await table.create({...details,...fields,issued_by:user.id,state:"pending",
      ref:crypto.randomUUID().replaceAll("-","").slice(0,16),retired:[]});
  }
  return ok({invitation:summary(row,now),code:code.slice(0,3)+"-"+code.slice(3)});
}

// Each invitation keeps one stable identity across network retries. The F prefix
// keeps field numbers separate from the existing sequential VND-100001 series.
async function createBusiness(db,row,user){
  const num="VND-F"+row.ref.toUpperCase();
  const slug=(norm(row.business_name).replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,54)||"vendor")+"-"+row.ref;
  const reservations=db.VendorAccountIdentityReservation;
  const [prior,held]=await Promise.all([db.VendorAccount.filter({vendor_account_number:num}),
    reservations.filter({vendor_account_number:num})]);
  let account=prior[0];
  if(account && (account.owner_user_id!==user.id || account.vendor_slug!==slug))throw Error("Identity mismatch");
  if(!account&&await duplicateAccount(db,row.owner_email,row.business_name))return null;
  const common={vendor_account_number:num,vendor_slug:slug,owner_user_id:user.id,owner_email:user.email};
  const ids=await Promise.all(["vendor_account_number","vendor_slug"].map(async type=>{
    const old=held.find(item=>item.type===type);
    if(old && (old.owner_user_id!==user.id||old.value!==common[type]))throw Error("Reservation mismatch");
    return old || reservations.create({...common,type,value:common[type],vendor_account_id:"pending",
      business_name_at_assignment:row.business_name,status:"reserved",reserved_at:new Date().toISOString()});
  }));
  if(!account){
    account=await db.VendorAccount.create({...common,account_number:num,owner_name:user.full_name||user.email,
      business_name:row.business_name,vendor_display_name:row.business_name,legal_business_name:row.business_name,
      business_category:row.business_category,phone:row.phone||"",business_phone:row.phone||"",
      website:row.website||"",business_city:row.business_city||"",description:row.description||"",
      organization_type:"vendor",organization_user_ids:[user.id],organization_staff_emails:[user.email],
      organization_permissions:{},assigned_pin_ids:[],is_verified_vendor:false,
      vendor_origin:"other",vendor_tier:"free",subscription_status:"inactive",vendor_setup_status:"setup_required",
      current_authorized_users:1,current_vendor_pins:0,extra_users_count:0,extra_pins_count:0,
      public_contact_visibility:"hide",is_active:true});
  }
  await Promise.all(ids.map(item=>reservations.update(item.id,{vendor_account_id:account.id,status:"assigned"})));
  return account.id;
}
async function redeem(db,user,input,now){
  const email=norm(user.email);
  const code=text(input.code).replace(/[\s-]/g,"");
  if(!/^\d{6}$/.test(code))return fail("Enter the six digits on your flyer.");
  const table=db.VendorFlyerInvite;
  const rows=await table.filter({owner_email:email,state:{$in:["pending","claiming"]}},"-created_date",500);
  const eligible=rows.filter(r=>r.owner_email===email&&((r.state==="pending"&&r.expires_at>now)||
    (r.state==="claiming"&&r.claimed_by===user.id)));
  if(!eligible.length)return unavailable();
  const anchor=eligible.find(r=>r.state==="pending")||eligible[0];
  if(anchor.window_start+WINDOW>now && anchor.failures>=8)
    return fail("Too many tries. Wait 10 minutes and try again. Your code is still valid.",429);
  const hash=await digest(email,code);
  const matches=eligible.filter(r=>r.digest===hash);
  if(matches.length!==1){
    const reset=anchor.window_start+WINDOW<=now;
    await table.updateMany({id:anchor.id,revision:anchor.revision,window_start:anchor.window_start},
      reset?{$set:{window_start:now,failures:1}}:{$inc:{failures:1}});
    return unavailable();
  }
  const row=matches[0];
  if(row.state==="claiming"&&row.lock_until>now)return fail("Your claim is processing. Check your vendor dashboard shortly.",409);
  if(row.expires_at<=now){
    const made=await db.VendorAccount.filter({vendor_account_number:"VND-F"+row.ref.toUpperCase()});
    if(!made.some(account=>account.owner_user_id===user.id))return unavailable();
  }
  if(input.action==="preview")return ok({business:profile(row),id:row.id,revision:row.revision});
  if(input.id!==row.id||input.revision!==row.revision||input.confirmed!==true)return changed();
  const token=crypto.randomUUID();
  const guard=row.state==="pending"?{expires_at:{$gt:now}}:{lock_until:{$lte:now},claimed_by:user.id};
  const result=await table.updateMany({id:row.id,state:row.state,digest:hash,revision:row.revision,owner_email:email,...guard},
    {$set:{state:"claiming",claim_id:token,claimed_by:user.id,lock_until:now+LOCK}});
  if(result.updated!==1)return changed();
  const lock={id:row.id,state:"claiming",claim_id:token};
  let accountId;
  try {
    accountId=await createBusiness(db,row,user);
  }catch(error){
    // A confirmed account write may have succeeded before a timeout. Leave its
    // identity in place so the same verified owner can safely resume that claim.
    const made=await db.VendorAccount.filter({vendor_account_number:"VND-F"+row.ref.toUpperCase()});
    if(made.length===0)await table.updateMany(lock,{$set:{state:"pending",claim_id:"",claimed_by:"",lock_until:0}});
    else await table.updateMany(lock,{$set:{lock_until:0}});
    throw error;
  }
  if(!accountId){
    await table.updateMany(lock,{$set:{state:"pending",claimed_by:"",claim_id:"",lock_until:0}});
    return fail("You already have a business with this name. Open your vendor dashboard.",409);
  }
  const done=await table.updateMany(lock,{$set:{state:"claimed",account_id:accountId,claimed_at:now,
    digest:"",retired:[...(row.retired||[]),hash],claim_id:"",lock_until:0}});
  return done.updated===1?ok({accountId}):changed();
}
export async function vendorFlyer(user,input,db,now=Date.now()){
  if(!user?.id||!validEmail(norm(user.email)))return fail("Sign in with your Yardit email.",401);
  if(user.is_verified!==true||user.email_verified===false)return fail("Verify your email with Yardit, then try again.",403);
  if(["preview","claim"].includes(input?.action))return redeem(db,user,input,now);
  if(!["list","issue","replace"].includes(input?.action))return fail("Choose a flyer action.");
  const access=await staffAccess(db,user);
  if(!access)return fail("You need vendor invitation permission.",403);
  if(input.action!=="list")return issue(db,user,access,input,now);
  const skip=Number.isSafeInteger(input.offset)&&input.offset>0?input.offset:0;
  const list=await db.VendorFlyerInvite.filter(access==="all"?{}:{issued_by:user.id},"-issued_at",31,skip);
  return ok({invitations:list.slice(0,30).map(row=>summary(row,now)),more:list.length>30});
}
