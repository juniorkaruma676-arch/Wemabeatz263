import { json, errorJson, readJson } from '../../_shared/http.js';
import { auditD1, requireD1Admin, requireD1User, sha256Hex } from '../../_shared/d1-auth.js';
import { orderReceivedEmail, paymentApprovedEmail, orderRejectedEmail, sendEmail } from '../../lib/email.js';

const PAYMENT_METHODS = new Set(['ecocash', 'paypal', 'western_union']);
const TERMS_VERSION = '2026-12-26-v1';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = cents => '$' + (Number(cents || 0) / 100).toFixed(2);
const docCode = (prefix, year, n) => prefix + '-' + year + '-' + String(n).padStart(4, '0');
const randomSuffix = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, '0')).join('').toUpperCase();

function paymentDefaults() {
  return {
    ecocash: { enabled: true, instructions: 'Contact WEMABEATZ for current EcoCash payment details.' },
    paypal: { enabled: true, instructions: 'Contact WEMABEATZ for current PayPal payment details.' },
    western_union: { enabled: true, instructions: 'Contact WEMABEATZ for current Western Union recipient details.' }
  };
}

function cleanInstructions(value) {
  const fallback = paymentDefaults();
  const output = {};
  for (const method of PAYMENT_METHODS) {
    const entry = value && typeof value[method] === 'object' ? value[method] : {};
    output[method] = {
      enabled: entry.enabled === true,
      instructions: String(entry.instructions || fallback[method].instructions).trim().slice(0, 2000),
      display_name: String(entry.display_name || '').trim().slice(0, 120),
      recipient: String(entry.recipient || '').trim().slice(0, 160),
      account_reference: String(entry.account_reference || '').trim().slice(0, 160)
    };
  }
  return output;
}

async function getInstructions(env) {
  const row = await env.DB.prepare('SELECT value_json FROM site_settings WHERE setting_key=? LIMIT 1').bind('payment_instructions').first();
  if (!row) return cleanInstructions(paymentDefaults());
  try {
    return cleanInstructions(JSON.parse(row.value_json));
  } catch (error) {
    console.error('[WEMABEATZ] Payment instructions JSON is invalid.');
    return cleanInstructions(paymentDefaults());
  }
}

async function createOrder(request, env) {
  const user = await requireD1User(request, env);
  const body = await readJson(request, 64000);
  if (body.accepted !== true || body.terms_accepted !== true) return errorJson('Accept the WEMABEATZ Terms, Privacy Policy and licence agreement before placing the order.', 400);
  const buyerName = String(body.buyer_name || '').trim();
  const signature = String(body.buyer_signature_name || body.signature || '').trim();
  const termsVersion = String(body.terms_version || '').trim();
  if (buyerName.length < 2 || buyerName.length > 160 || signature.length < 2 || signature.length > 160) return errorJson('Enter your legal name and type your name as your digital signature.', 400);
  if (buyerName.toLowerCase() !== signature.toLowerCase()) return errorJson('Your digital signature must match your legal name.', 400);
  if (termsVersion !== TERMS_VERSION) return errorJson('The Terms and Privacy version has changed. Refresh checkout and review the current policy before placing the order.', 409);
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 50) return errorJson('Select between 1 and 50 beats.', 400);

  const profile = await env.DB.prepare(
    `SELECT u.id,u.email,u.full_name,u.display_name,u.phone,u.country,cp.billing_json
       FROM users u LEFT JOIN customer_profiles cp ON cp.user_id=u.id
      WHERE u.id=? AND u.email_verified=1 AND u.is_suspended=0 LIMIT 1`
  ).bind(user.id).first();
  if (!profile) return errorJson('Your verified customer profile could not be loaded. Sign in again and retry.', 409);
  const billing = profile.billing_json ? JSON.parse(profile.billing_json) : (user.billing || {});
  const customerSnapshot = {
    user_id:profile.id, legal_name:buyerName,
    display_name:profile.display_name || profile.full_name,
    email:profile.email, phone:profile.phone || null, country:profile.country || 'Zimbabwe'
  };
  const items = [];
  const seen = new Set();
  let total = 0;
  for (const input of body.items) {
    const beatId = String(input?.beat_id || '');
    const licenceId = String(input?.license_id || '');
    if (!beatId || !licenceId || seen.has(beatId)) return errorJson('A beat selection is invalid or repeated.', 400);
    seen.add(beatId);
    const row = await env.DB.prepare(
      `SELECT b.id AS beat_id,b.slug,b.catalogue_id,b.title,b.producer,b.featured_artist,b.genre,b.bpm,b.musical_key,
              b.tags_json,b.youtube_video_id,b.status,b.exclusive_sold,
              l.id AS license_id,l.tier_code AS license_code,l.name AS license_name,l.price_cents,l.terms_version,l.terms_text,
              l.is_quote_only,l.formats_json,l.permissions_json,l.royalties_json,l.restrictions_json
         FROM beats b JOIN beat_licence_offers l ON l.beat_id=b.id
        WHERE b.id=? AND l.id=? AND b.status='published' AND l.is_active=1 AND l.is_quote_only=0 LIMIT 1`
    ).bind(beatId,licenceId).first();
    if (!row) return errorJson('A selected beat or licence is no longer available. Refresh the Store.',409);
    if (row.license_code==='exclusive' && row.exclusive_sold) return errorJson('Exclusive rights for '+row.title+' have already been sold.',409);
    const price=Number(row.price_cents);
    if (!Number.isSafeInteger(price)||price<0) return errorJson('The selected licence has an invalid price.',409);
    if (!String(row.terms_text||'').trim()) return errorJson('The selected licence terms are not configured.',503);
    const version=await env.DB.prepare(
      'SELECT id,version_tag FROM licence_versions WHERE beat_licence_offer_id=? OR beat_license_id=? ORDER BY effective_from DESC LIMIT 1'
    ).bind(row.license_id,row.license_id).first();
    items.push({...row,price_cents:price,terms_text:String(row.terms_text),
      terms_version:String(row.terms_version||termsVersion),
      licence_version_id:version?.id||null,
      licence_version_tag:version?.version_tag||String(row.terms_version||termsVersion),
      formats_json:row.formats_json||'["mp3"]',
      permissions_json:row.permissions_json||'{}',
      royalties_json:row.royalties_json||'{}',
      restrictions_json:row.restrictions_json||'{}'});
    total+=price;
    if(!Number.isSafeInteger(total))return errorJson('The order total is outside the supported range.',400);
  }

  const packCode=String(body.bulk_pack_code||'').trim();
  let pack=null;
  if(packCode){
    pack=await env.DB.prepare('SELECT code,name,beat_count,license_code,price_cents FROM bulk_packs WHERE code=? AND is_active=1 LIMIT 1').bind(packCode).first();
    if(!pack)return errorJson('The selected bulk pack is no longer available.',409);
    if(items.length!==Number(pack.beat_count))return errorJson('Select exactly '+pack.beat_count+' beats for the '+pack.name+'.',400);
    if(items.some(item=>item.license_code!==pack.license_code))return errorJson('Every beat in this bulk pack must use the '+pack.license_code+' licence tier.',400);
    total=Number(pack.price_cents);
  }

  const id=crypto.randomUUID();
  const orderCode='WMZ-ORD-'+new Date().getUTCFullYear()+'-'+randomSuffix();
  const acceptedAt=new Date().toISOString();
  const snapshot=JSON.stringify({
    terms_version:TERMS_VERSION,accepted_at:acceptedAt,buyer_name:buyerName,buyer_signature_name:signature,
    items:items.map(item=>({
      beat_id:item.beat_id,catalogue_id:item.catalogue_id,title:item.title,producer:item.producer,
      bpm:item.bpm,musical_key:item.musical_key,genre:item.genre,tags_json:item.tags_json,
      youtube_video_id:item.youtube_video_id,licence_id:item.license_id,licence_code:item.license_code,
      licence_name:item.license_name,price_cents:item.price_cents,terms_version:item.terms_version,
      licence_version_id:item.licence_version_id,licence_version_tag:item.licence_version_tag,terms_text:item.terms_text,
      formats_json:item.formats_json,permissions_json:item.permissions_json,royalties_json:item.royalties_json,restrictions_json:item.restrictions_json
    }))
  });
  const statements=[
    env.DB.prepare(
      `INSERT INTO orders(
        id,order_code,user_id,status,total_cents,buyer_name,buyer_signature_name,terms_version,terms_accepted_at,
        terms_snapshot,bulk_pack_code,workflow_status,payment_verification_status,currency,
        customer_snapshot_json,billing_snapshot_json,document_status,updated_at
      ) VALUES(?,?,?,'pending_payment',?,?,?,?,?,?,?,'PENDING','NOT_SUBMITTED','USD',?,?,'NOT_ISSUED',?)`
    ).bind(id,orderCode,user.id,total,buyerName,signature,TERMS_VERSION,acceptedAt,snapshot,pack?.code||null,
      JSON.stringify(customerSnapshot),JSON.stringify(billing),acceptedAt),
    env.DB.prepare('UPDATE users SET terms_version=?,terms_accepted_at=?,updated_at=? WHERE id=?')
      .bind(TERMS_VERSION,acceptedAt,acceptedAt,user.id),
    env.DB.prepare(
      `INSERT INTO agreement_acceptances(id,user_id,order_id,agreement_id,agreement_version,accepted_at,acceptance_type,metadata_json)
       VALUES(?,?,?,?,?,?,'checkout',?)`
    ).bind(crypto.randomUUID(),user.id,id,'terms-and-privacy',TERMS_VERSION,acceptedAt,
      JSON.stringify({user_agent:(request.headers.get('user-agent')||'').slice(0,300)})),
    env.DB.prepare(
      `INSERT INTO electronic_signature_records(
         id,user_id,order_id,signature_type,typed_signature,signer_legal_name,signed_at,agreement_version,metadata_json
       ) VALUES(?,?,?,'typed',?,?,?,?,?)`
    ).bind(crypto.randomUUID(),user.id,id,signature,buyerName,acceptedAt,TERMS_VERSION,
      JSON.stringify({checkout_terms_version:TERMS_VERSION}))
  ];
  for(const item of items){
    const beatSnapshot=JSON.stringify({
      beat_id:item.beat_id,catalogue_id:item.catalogue_id,slug:item.slug,title:item.title,producer:item.producer,
      featured_artist:item.featured_artist,genre:item.genre,bpm:item.bpm,musical_key:item.musical_key,
      tags_json:item.tags_json,youtube_video_id:item.youtube_video_id
    });
    const licenceSnapshot=JSON.stringify({
      licence_id:item.license_id,tier:item.license_code,name:item.license_name,
      price_cents:item.price_cents,currency:'USD',version:item.terms_version,
      version_id:item.licence_version_id,version_tag:item.licence_version_tag,terms_text:item.terms_text,
      formats:JSON.parse(item.formats_json||'["mp3"]'),permissions:JSON.parse(item.permissions_json||'{}'),
      royalties:JSON.parse(item.royalties_json||'{}'),restrictions:JSON.parse(item.restrictions_json||'{}')
    });
    statements.push(env.DB.prepare(
      `INSERT INTO order_items(
        id,order_id,beat_id,beat_slug,beat_title,license_id,license_code,license_name,
        unit_price_cents,terms_version,terms_snapshot,exclusive_rights,
        beat_snapshot_json,licence_snapshot_json,customer_snapshot_json,currency,licence_offer_id
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'USD',?)`
    ).bind(crypto.randomUUID(),id,item.beat_id,item.slug,item.title,item.license_id,item.license_code,
      item.license_name,item.price_cents,item.terms_version,item.terms_text,item.license_code==='exclusive'?1:0,
      beatSnapshot,licenceSnapshot,JSON.stringify(customerSnapshot),item.license_id));
  }
  await env.DB.batch(statements);
  await auditD1(env,user.id,'order.created','order',id,{order_code:orderCode,total_cents:total,item_count:items.length,terms_version:TERMS_VERSION});
  return json({
    id,order_code:orderCode,status:'pending_payment',workflow_status:'PENDING',total_cents:total,currency:'USD',
    items:items.map(item=>({beat_id:item.beat_id,title:item.title,licence_name:item.license_name,price_cents:item.price_cents})),
    payment_instructions:await getInstructions(env)
  },201);
}

async function submitPayment(request,env,orderId) {
  const user=await requireD1User(request,env);
  if(!/^[0-9a-f-]{36}$/i.test(orderId))return errorJson('Order identifier is invalid.',400);
  const body=await readJson(request,12000);
  const method=String(body.payment_method||'').toLowerCase();
  const reference=String(body.customer_reference||body.reference||'').trim();
  const normalizedReference=reference.toLowerCase().replace(/\s+/g,'');
  if(!PAYMENT_METHODS.has(method))return errorJson('Choose EcoCash, PayPal or Western Union.',400);
  if(reference.length<3||reference.length>160)return errorJson('Enter a valid payment reference or MTCN.',400);
  const instructions=await getInstructions(env);
  if(!instructions[method].enabled)return errorJson('This payment method is currently unavailable.',409);
  const duplicate=await env.DB.prepare(
    'SELECT id,order_id FROM payment_transactions WHERE provider=? AND reference_normalized=? LIMIT 1'
  ).bind(method,normalizedReference).first();
  if(duplicate)return errorJson('That payment reference has already been submitted. Check the reference or contact support.',409);
  const order=await env.DB.prepare(
    'SELECT id,user_id,status,workflow_status,total_cents,currency FROM orders WHERE id=? AND user_id=? LIMIT 1'
  ).bind(orderId,user.id).first();
  if(!order||order.status!=='pending_payment'||order.workflow_status!=='PENDING')return errorJson('This order cannot accept another payment submission.',409);
  const proof=await env.DB.prepare(
    'SELECT id,object_key FROM media_uploads WHERE order_id=? AND user_id=? AND purpose=? AND status=? ORDER BY completed_at DESC LIMIT 1'
  ).bind(orderId,user.id,'payment-proofs','completed').first();
  if(!proof?.object_key)return errorJson('Upload your payment proof before submitting the payment reference.',400);

  const submittedAt=new Date().toISOString();
  const paymentId=crypto.randomUUID();
  const batch=await env.DB.batch([
    env.DB.prepare(
      `UPDATE orders SET payment_method=?,customer_reference=?,proof_object_key=?,status='pending_approval',
        submitted_at=?,workflow_status='PAYMENT_SUBMITTED',payment_verification_status='PENDING',updated_at=?
       WHERE id=? AND user_id=? AND status='pending_payment' AND workflow_status='PENDING'`
    ).bind(method,reference,proof.object_key,submittedAt,submittedAt,orderId,user.id),
    env.DB.prepare(
      `INSERT INTO payment_transactions(
        id,order_id,user_id,provider,reference,reference_normalized,amount_cents,currency,status,proof_object_key,submitted_at
      )
      SELECT ?,id,user_id,?,?,?,?,?,'submitted',?,?
        FROM orders WHERE id=? AND user_id=? AND workflow_status='PAYMENT_SUBMITTED' AND payment_verification_status='PENDING'`
    ).bind(paymentId,method,reference,normalizedReference,order.total_cents,order.currency||'USD',proof.object_key,submittedAt,orderId,user.id),
    env.DB.prepare('INSERT INTO inbox_messages(id,user_id,order_id,message_type,title,body) VALUES(?,?,?,\'order_pending\',?,?)')
      .bind(crypto.randomUUID(),user.id,orderId,'Payment submitted','Your payment details are waiting for administrator verification.'),
    env.DB.prepare('INSERT INTO notifications(id,user_id,title,body,target_path) VALUES(?,?,?,?,?)')
      .bind(crypto.randomUUID(),user.id,'Payment submitted','Your WEMABEATZ order is awaiting payment verification.','/account#inbox'),
    env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
      .bind(crypto.randomUUID(),user.id,'payment.submitted','order',orderId,JSON.stringify({payment_method:method,reference}))
  ]);
  if(Number(batch[0]?.meta?.changes||0)!==1||Number(batch[1]?.meta?.changes||0)!==1) {
    return errorJson('This order could not be advanced to payment submission. Refresh the account and try again.',409);
  }
  await auditD1(env,user.id,'payment.transaction_submitted','payment_transaction',paymentId,{order_id:orderId,provider:method});
  return json({success:true,status:'PAYMENT_SUBMITTED',payment_verification_status:'PENDING',order_id:orderId});
}

async function userOrders(env,user) {
  const [orders,items,inbox,notifications]=await Promise.all([
    env.DB.prepare(
      `SELECT id,order_code,status,workflow_status,payment_verification_status,payment_method,customer_reference,
              total_cents,currency,created_at,submitted_at,approved_at,rejection_reason,receipt_number,licence_number,
              document_status,customer_snapshot_json,billing_snapshot_json,terms_version,terms_accepted_at
         FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 100`
    ).bind(user.id).all(),
    env.DB.prepare(
      `SELECT i.id,i.order_id,i.beat_id,i.beat_slug,i.beat_title,i.license_code,i.license_name,i.unit_price_cents,
              i.currency,i.terms_version,i.terms_snapshot,i.beat_snapshot_json,i.licence_snapshot_json,
              i.customer_snapshot_json,
              EXISTS(SELECT 1 FROM order_item_media om WHERE om.order_item_id=i.id AND om.media_type='mp3') AS has_mp3,
              EXISTS(SELECT 1 FROM order_item_media om WHERE om.order_item_id=i.id AND om.media_type='wav') AS has_wav,
              EXISTS(SELECT 1 FROM order_item_media om WHERE om.order_item_id=i.id AND om.media_type='stems') AS has_stems
         FROM order_items i JOIN orders o ON o.id=i.order_id
        WHERE o.user_id=? ORDER BY i.rowid`
    ).bind(user.id).all(),
    env.DB.prepare('SELECT id,order_id,message_type,title,body,html_document,created_at,read_at FROM inbox_messages WHERE user_id=? ORDER BY created_at DESC LIMIT 100').bind(user.id).all(),
    env.DB.prepare('SELECT id,title,body,target_path,read_at,created_at FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100').bind(user.id).all()
  ]);
  return json({
    orders:(orders.results||[]).map(order=>({
      ...order,
      workflow_status:order.workflow_status||'PENDING',
      payment_verification_status:order.payment_verification_status||'NOT_SUBMITTED',
      customer_snapshot:JSON.parse(order.customer_snapshot_json||'{}'),
      billing_snapshot:JSON.parse(order.billing_snapshot_json||'{}'),
      paid_and_approved:order.payment_verification_status==='VERIFIED' && ['APPROVED','COMPLETED'].includes(order.workflow_status)
    })),
    order_items:(items.results||[]).map(item=>({
      ...item,
      beat_snapshot:JSON.parse(item.beat_snapshot_json||'{}'),
      licence_snapshot:JSON.parse(item.licence_snapshot_json||'{}'),
      customer_snapshot:JSON.parse(item.customer_snapshot_json||'{}'),
      has_mp3:Boolean(item.has_mp3),has_wav:Boolean(item.has_wav),has_stems:Boolean(item.has_stems)
    })),
    inbox:inbox.results||[],
    notifications:notifications.results||[]
  });
}

async function adminOrders(env,search='') {
  const q=String(search||'').trim().slice(0,120);
  const like='%'+q.replace(/[\\%_]/g,'\\$&')+'%';
  const orders=await env.DB.prepare(
    `SELECT o.id,o.order_code,o.status,o.workflow_status,o.payment_verification_status,o.document_status,
            o.payment_method,o.customer_reference,o.total_cents,o.currency,o.buyer_name,o.buyer_signature_name,
            o.proof_object_key,o.created_at,o.submitted_at,o.approved_at,o.rejection_reason,o.receipt_number,
            o.licence_number,o.investigation_flag,o.investigation_note,o.refunded_at,u.email AS buyer_email,
            u.full_name AS account_name
       FROM orders o JOIN users u ON u.id=o.user_id
      WHERE (?='' OR o.order_code LIKE ? ESCAPE '\\' OR o.receipt_number LIKE ? ESCAPE '\\'
             OR u.email LIKE ? ESCAPE '\\' OR u.full_name LIKE ? ESCAPE '\\'
             OR EXISTS(SELECT 1 FROM order_items oi WHERE oi.order_id=o.id AND oi.beat_title LIKE ? ESCAPE '\\'))
      ORDER BY CASE WHEN o.workflow_status IN ('PAYMENT_SUBMITTED','PAYMENT_VERIFIED','ADMIN_REVIEW') THEN 0 ELSE 1 END,
               o.created_at DESC LIMIT 300`
  ).bind(q,like,like,like,like,like).all();
  const items=await env.DB.prepare(
    'SELECT order_id,beat_title,license_name,unit_price_cents,license_code,terms_version FROM order_items ORDER BY rowid'
  ).all();
  const grouped=new Map();
  for(const item of items.results||[]){
    if(!grouped.has(item.order_id))grouped.set(item.order_id,[]);
    grouped.get(item.order_id).push(item);
  }
  return json({orders:(orders.results||[]).map(order=>({
    ...order,
    workflow_status:order.workflow_status||'PENDING',
    payment_verification_status:order.payment_verification_status||'NOT_SUBMITTED',
    investigation_flag:Boolean(order.investigation_flag),
    items:grouped.get(order.id)||[]
  }))});
}

async function verifyPayment(request,env,admin,id) {
  const body=await readJson(request,10000);
  const note=String(body.note||body.audit_note||'').trim();
  if(note.length<5||note.length>1200)return errorJson('Enter an audit note of 5–1,200 characters describing where the transaction was checked.',400);
  const payment=await env.DB.prepare(
    'SELECT * FROM payment_transactions WHERE order_id=? ORDER BY submitted_at DESC LIMIT 1'
  ).bind(id).first();
  const order=await env.DB.prepare(
    'SELECT id,workflow_status,payment_verification_status FROM orders WHERE id=? LIMIT 1'
  ).bind(id).first();
  if(!order||!payment)return errorJson('Order or payment transaction not found.',404);
  if(order.workflow_status!=='PAYMENT_SUBMITTED'||order.payment_verification_status!=='PENDING'||payment.status!=='submitted') {
    return errorJson('Only a newly submitted payment can be verified.',409);
  }
  const now=new Date().toISOString();
  const batch=await env.DB.batch([
    env.DB.prepare("UPDATE payment_transactions SET status='verified',verified_at=? WHERE id=? AND status='submitted'").bind(now,payment.id),
    env.DB.prepare("UPDATE orders SET payment_verification_status='VERIFIED',workflow_status='PAYMENT_VERIFIED',updated_at=? WHERE id=? AND workflow_status='PAYMENT_SUBMITTED' AND payment_verification_status='PENDING'").bind(now,id),
    env.DB.prepare(
      `INSERT INTO payment_verification_records(id,payment_transaction_id,order_id,admin_id,outcome,method,audit_note,evidence_json)
       VALUES(?,?,?,?,'verified','manual_admin',?,?)`
    ).bind(crypto.randomUUID(),payment.id,id,admin.id,note,JSON.stringify({
      provider:payment.provider,reference:payment.reference,amount_cents:payment.amount_cents,currency:payment.currency
    })),
    env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
      .bind(crypto.randomUUID(),admin.id,'payment.verified','order',id,JSON.stringify({payment_transaction_id:payment.id,note})),
    env.DB.prepare('INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)')
      .bind(crypto.randomUUID(),admin.id,'payment.verified','order',id,JSON.stringify({payment_verification_status:'VERIFIED',note,reference:payment.reference}))
  ]);
  if(Number(batch[0]?.meta?.changes||0)!==1||Number(batch[1]?.meta?.changes||0)!==1)return errorJson('The payment verification transition was already handled by another administrator.',409);
  return json({ok:true,workflow_status:'PAYMENT_VERIFIED',payment_verification_status:'VERIFIED'});
}

async function movePaymentToAdminReview(env,admin,id) {
  const now=new Date().toISOString();
  const result=await env.DB.prepare(
    "UPDATE orders SET workflow_status='ADMIN_REVIEW',updated_at=? WHERE id=? AND workflow_status='PAYMENT_VERIFIED' AND payment_verification_status='VERIFIED' AND status='pending_approval'"
  ).bind(now,id).run();
  if(Number(result.meta?.changes||0)!==1)return errorJson('Only a verified payment can move into administrator approval review.',409);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
      .bind(crypto.randomUUID(),admin.id,'payment.moved_to_admin_review','order',id,'{}'),
    env.DB.prepare('INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)')
      .bind(crypto.randomUUID(),admin.id,'payment.moved_to_admin_review','order',id,JSON.stringify({workflow_status:'ADMIN_REVIEW'}))
  ]);
  return json({ok:true,workflow_status:'ADMIN_REVIEW',payment_verification_status:'VERIFIED'});
}

async function updateOrderInvestigation(request,env,admin,id) {
  const body=await readJson(request,8000);
  const note=String(body.note||body.reason||'').trim();
  if(note.length<5||note.length>1200)return errorJson('Enter an investigation note of 5–1,200 characters.',400);
  const order=await env.DB.prepare('SELECT id,workflow_status FROM orders WHERE id=? LIMIT 1').bind(id).first();
  if(!order)return errorJson('Order not found.',404);
  if(['COMPLETED','REFUNDED','CANCELLED'].includes(order.workflow_status))return errorJson('This order is closed and cannot be flagged.',409);
  const now=new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('UPDATE orders SET investigation_flag=1,investigation_note=?,updated_at=? WHERE id=?').bind(note,now,id),
    env.DB.prepare(
      `INSERT INTO payment_verification_records(id,payment_transaction_id,order_id,admin_id,outcome,method,audit_note,evidence_json)
       SELECT ?,pt.id,?,?,'investigating','manual_admin',?, '{}'
         FROM payment_transactions pt WHERE pt.order_id=? ORDER BY pt.submitted_at DESC LIMIT 1`
    ).bind(crypto.randomUUID(),id,admin.id,note,id),
    env.DB.prepare('INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)')
      .bind(crypto.randomUUID(),admin.id,'order.flagged','order',id,JSON.stringify({investigation_note:note}))
  ]);
  return json({ok:true,investigation_flag:true});
}

async function refundOrder(request,env,admin,id) {
  const body=await readJson(request,8000);
  const reason=String(body.reason||'').trim();
  if(reason.length<5||reason.length>1200)return errorJson('Enter the external refund reference or reason (5–1,200 characters).',400);
  const payment=await env.DB.prepare(
    "SELECT id FROM payment_transactions WHERE order_id=? AND status IN ('verified','submitted') ORDER BY submitted_at DESC LIMIT 1"
  ).bind(id).first();
  const order=await env.DB.prepare('SELECT id,user_id,workflow_status FROM orders WHERE id=? LIMIT 1').bind(id).first();
  if(!order)return errorJson('Order not found.',404);
  if(!payment)return errorJson('No recorded payment transaction can be marked refunded.',409);
  if(!['APPROVED','COMPLETED'].includes(order.workflow_status))return errorJson('Only an approved or completed order can be marked refunded.',409);
  const now=new Date().toISOString();
  const batch=await env.DB.batch([
    env.DB.prepare("UPDATE orders SET workflow_status='REFUNDED',payment_verification_status='REFUNDED',refunded_at=?,refund_reason=?,updated_at=? WHERE id=? AND workflow_status IN ('APPROVED','COMPLETED')").bind(now,reason,now,id),
    env.DB.prepare("UPDATE payment_transactions SET status='refunded' WHERE order_id=? AND status IN ('verified','submitted')").bind(id),
    env.DB.prepare("INSERT INTO payment_verification_records(id,payment_transaction_id,order_id,admin_id,outcome,method,audit_note,evidence_json) VALUES(?,?,?,?,'refunded','manual_admin',?,?)")
      .bind(crypto.randomUUID(),payment.id,id,admin.id,reason,JSON.stringify({external_refund_attested:true})),
    env.DB.prepare("INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)")
      .bind(crypto.randomUUID(),admin.id,'order.refunded','order',id,JSON.stringify({reason,refunded_at:now}))
  ]);
  if(Number(batch[0]?.meta?.changes||0)!==1)return errorJson('The refund transition was already processed.',409);
  await env.DB.prepare('INSERT INTO notifications(id,user_id,title,body,target_path) VALUES(?,?,?,?,?)')
    .bind(crypto.randomUUID(),order.user_id,'Order marked refunded','Your WEMABEATZ order was marked refunded by the administrator. Contact support for details.','/account#inbox').run();
  return json({ok:true,workflow_status:'REFUNDED'});
}

async function putInstructions(request, env, admin) {
  const body = await readJson(request, 12000);
  const settings = cleanInstructions(body.payment_instructions || body);
  for (const method of PAYMENT_METHODS) {
    if (!settings[method].instructions) return errorJson('Every payment method needs instructions.', 400);
  }
  await env.DB.prepare(
    'INSERT INTO site_settings(setting_key,value_json,is_public,updated_by,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json,is_public=1,updated_by=excluded.updated_by,updated_at=excluded.updated_at'
  ).bind('payment_instructions', JSON.stringify(settings), 1, admin.id, new Date().toISOString()).run();
  await auditD1(env, admin.id, 'payment.instructions_updated', 'site_settings', 'payment_instructions');
  return json({ success: true, payment_instructions: settings });
}

function receiptHtml(order, items, number) {
  const rows = items.map(item => '<tr><td style="padding:8px;border-bottom:1px solid #ddd">' + esc(item.beat_title) +
    '</td><td style="padding:8px;border-bottom:1px solid #ddd">' + esc(item.license_name) +
    '</td><td style="padding:8px;text-align:right;border-bottom:1px solid #ddd">' + money(item.unit_price_cents) + '</td></tr>').join('');
  return '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(number) +
    '</title></head><body style="font-family:Arial;background:#f5f3ee;color:#191919;padding:24px"><main style="max-width:760px;margin:auto;background:#fff;padding:32px;border-top:8px solid #d4af37"><h1>WEMABEATZ263</h1><h2>Official Payment Receipt</h2><p>Receipt: <strong>' +
    esc(number) + '</strong><br>Order: ' + esc(order.order_code) + '<br>Buyer: ' + esc(order.buyer_name) +
    '<br>Payment: ' + esc(order.payment_method) + '<br>Reference: ' + esc(order.customer_reference) +
    '</p><table width="100%" cellspacing="0" cellpadding="0"><thead><tr><th align="left">Beat</th><th align="left">Licence</th><th align="right">Amount</th></tr></thead><tbody>' +
    rows + '</tbody></table><h2 style="text-align:right">Total: ' + money(order.total_cents) +
    '</h2><p>Thank you for purchasing from WemaBeatz263.</p></main></body></html>';
}

function agreementHtml(order, items, number) {
  const entries = items.map(item => '<section style="padding:16px 0;border-bottom:1px solid #d4af37"><h3>' +
    esc(item.beat_title) + ' — ' + esc(item.license_name) + '</h3><p>' + esc(item.terms_snapshot) + '</p></section>').join('');
  return '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(number) +
    '</title></head><body style="font-family:Arial;background:#0d0d0f;color:#f5f0e5;padding:24px"><main style="max-width:820px;margin:auto;padding:30px;border:1px solid #d4af37"><h1 style="color:#d4af37">WEMABEATZ263</h1><h2>Digital Beat Licence Agreement</h2><p>Agreement: ' +
    esc(number) + '<br>Order: ' + esc(order.order_code) + '<br>Buyer: ' + esc(order.buyer_name) +
    '<br>Digital signature: ' + esc(order.buyer_signature_name) + '<br>Accepted: ' + esc(order.created_at) +
    '</p>' + entries + '<p>This agreement records the licence terms accepted at checkout.</p></main></body></html>';
}

function agreementItemHtml(order,item,number,issuedAt) {
  return '<!doctype html><html><head><meta charset="utf-8"><title>'+esc(number)+'</title></head>'+
    '<body style="font-family:Georgia,serif;background:#f7f4ee;color:#191919;padding:28px"><main style="max-width:780px;margin:auto;background:#fff;padding:38px;border:1px solid #222">'+
    '<h1 style="font-family:Arial,sans-serif;letter-spacing:2px">WEMABEATZ</h1><p style="font-family:Arial,sans-serif">BEATS THAT HIT DIFFERENT</p>'+
    '<h2>Beat Licence &amp; Commercial Use Agreement</h2><p>Agreement: <strong>'+esc(number)+'</strong><br>Order: '+esc(order.order_code)+
    '<br>Buyer: '+esc(order.buyer_name)+'<br>Buyer email: '+esc(order.email)+'<br>Beat: '+esc(item.beat_title)+
    '<br>Licence: '+esc(item.license_name)+'<br>Licence version: '+esc(item.terms_version)+
    '<br>Fee: '+money(item.unit_price_cents)+'<br>Signed: '+esc(issuedAt)+'</p><hr>'+
    '<h3>Licence terms accepted</h3><p style="white-space:pre-wrap;line-height:1.7">'+esc(item.terms_snapshot)+'</p>'+
    '<h3>Electronic acceptance</h3><p>Buyer: '+esc(order.buyer_signature_name)+'<br>Acceptance recorded by WEMABEATZ checkout at '+esc(order.terms_accepted_at)+
    '. The agreement records the exact terms version stored with this order item.</p>'+
    '<p>Keep this agreement with the official purchase receipt. No ownership of the standalone beat is transferred unless a separate signed exclusive assignment says otherwise.</p></main></body></html>';
}

async function nextNumber(env, type, year) {
  const row = await env.DB.prepare(
    'INSERT INTO document_sequences(document_type,document_year,last_value) VALUES(?,?,1) ON CONFLICT(document_type,document_year) DO UPDATE SET last_value=document_sequences.last_value+1 RETURNING last_value'
  ).bind(type, year).first();
  const number = Number(row?.last_value);
  if (!Number.isInteger(number) || number < 1) throw new Error('Could not allocate an official document number.');
  return number;
}

async function approveOrder(env,admin,id) {
  const order=await env.DB.prepare('SELECT o.*,u.email FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=? LIMIT 1').bind(id).first();
  if(!order||order.status!=='pending_approval'||order.workflow_status!=='ADMIN_REVIEW'||
     order.payment_verification_status!=='VERIFIED'||!order.proof_object_key) {
    return errorJson('This order must have a verified payment and completed proof before approval.',409);
  }
  const result=await env.DB.prepare(
    'SELECT id,beat_id,beat_title,license_code,license_name,unit_price_cents,terms_version,terms_snapshot,exclusive_rights FROM order_items WHERE order_id=? ORDER BY rowid'
  ).bind(id).all();
  const items=result.results||[];
  if(!items.length)return errorJson('This order has no items to approve.',409);

  const mediaByBeat=new Map();
  for(const item of items){
    if(!mediaByBeat.has(item.beat_id)){
      const media=await env.DB.prepare('SELECT media_type,object_key FROM beat_media WHERE beat_id=?').bind(item.beat_id).all();
      mediaByBeat.set(item.beat_id,new Map((media.results||[]).map(entry=>[entry.media_type,entry.object_key])));
    }
    const media=mediaByBeat.get(item.beat_id);
    if(!media.has('mp3'))return errorJson('Attach an MP3 master to '+item.beat_title+' before confirming this order.',409);
    if(item.license_code==='premium'&&!media.has('wav'))return errorJson('Attach a WAV master to '+item.beat_title+' before confirming this Premium payment.',409);
    if(item.exclusive_rights){
      const beat=await env.DB.prepare('SELECT exclusive_sold FROM beats WHERE id=?').bind(item.beat_id).first();
      if(!beat||beat.exclusive_sold)return errorJson('Exclusive rights for '+item.beat_title+' are no longer available.',409);
    }
  }

  const year=new Date().getUTCFullYear();
  const receiptNumber=docCode('WMZ-RCP',year,await nextNumber(env,'receipt',year));
  const licenceNumber=docCode('WMZ-LIC',year,await nextNumber(env,'licence',year));
  const nonce=crypto.randomUUID();
  const now=new Date().toISOString();
  const receipt=receiptHtml(order,items,receiptNumber);
  const agreement=agreementHtml(order,items,licenceNumber);
  const receiptChecksum=await sha256Hex(receipt);
  const payload=JSON.stringify({
    receipt_number:receiptNumber,order_code:order.order_code,buyer_name:order.buyer_name,
    payment_method:order.payment_method,customer_reference:order.customer_reference,
    total_cents:order.total_cents,currency:order.currency||'USD',items
  });
  const statements=[
    env.DB.prepare(
      `UPDATE orders SET status='approved',workflow_status='APPROVED',payment_verification_status='VERIFIED',
        document_status='ISSUED',receipt_number=?,licence_number=?,approved_at=?,approved_by=?,approval_nonce=?,updated_at=?
       WHERE id=? AND status='pending_approval' AND workflow_status='ADMIN_REVIEW'
         AND payment_verification_status='VERIFIED' AND proof_object_key IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM order_items oi JOIN beats b ON b.id=oi.beat_id
           WHERE oi.order_id=? AND oi.exclusive_rights=1 AND b.exclusive_sold=1
         )`
    ).bind(receiptNumber,licenceNumber,now,admin.id,nonce,now,id,id),
    env.DB.prepare(
      `INSERT INTO receipts(id,order_id,receipt_number,payload_json,html_document)
       SELECT ?,id,?,?,? FROM orders WHERE id=? AND status='approved' AND approval_nonce=?`
    ).bind(crypto.randomUUID(),receiptNumber,payload,receipt,id,nonce),
    env.DB.prepare(
      `INSERT INTO license_agreements(id,order_id,order_item_id,licence_number,licence_name,terms_version,terms_snapshot,
        buyer_name,buyer_signature_name,signed_at,html_document)
       SELECT ?,o.id,NULL,?,'Digital Beat Licence Agreement',o.terms_version,o.terms_snapshot,o.buyer_name,
              o.buyer_signature_name,?,? FROM orders o WHERE o.id=? AND o.status='approved' AND o.approval_nonce=?`
    ).bind(crypto.randomUUID(),licenceNumber,now,agreement,id,nonce),
    env.DB.prepare(
      `INSERT INTO generated_receipts(
        id,order_id,user_id,receipt_number,storage_provider,checksum_sha256,status,payload_json,issued_at
       ) SELECT ?,id,user_id,?,'database_html',?,'issued',?,? FROM orders
          WHERE id=? AND status='approved' AND approval_nonce=?`
    ).bind(crypto.randomUUID(),receiptNumber,receiptChecksum,payload,now,id,nonce),
    env.DB.prepare(
      `INSERT INTO inbox_messages(id,user_id,order_id,message_type,title,body,html_document)
       SELECT ?,user_id,id,'receipt','Official payment receipt','Your payment has been verified and approved. Your receipt is ready.',?
         FROM orders WHERE id=? AND status='approved' AND approval_nonce=?`
    ).bind(crypto.randomUUID(),receipt,id,nonce),
    env.DB.prepare(
      `INSERT INTO inbox_messages(id,user_id,order_id,message_type,title,body,html_document)
       SELECT ?,user_id,id,'licence_agreement','Signed beat licence agreement','Your signed beat licence agreement is ready.',?
         FROM orders WHERE id=? AND status='approved' AND approval_nonce=?`
    ).bind(crypto.randomUUID(),agreement,id,nonce),
    env.DB.prepare(
      `INSERT INTO notifications(id,user_id,title,body,target_path)
       SELECT ?,user_id,?,'Your payment is verified and approved. Your receipt and licence agreements are ready in My Purchases.','/account#purchases'
         FROM orders WHERE id=? AND status='approved' AND approval_nonce=?`
    ).bind(crypto.randomUUID(),'Successfully purchased '+items[0].beat_title,id,nonce),
    env.DB.prepare(
      `UPDATE beats SET exclusive_sold=1,updated_at=?
       WHERE id IN (SELECT beat_id FROM order_items WHERE order_id=? AND exclusive_rights=1)
         AND EXISTS(SELECT 1 FROM orders WHERE id=? AND status='approved' AND approval_nonce=?)`
    ).bind(now,id,id,nonce),
    env.DB.prepare(
      `INSERT INTO order_item_media(order_item_id,media_type,object_key)
       SELECT oi.id,bm.media_type,bm.object_key FROM order_items oi JOIN beat_media bm ON bm.beat_id=oi.beat_id
       WHERE oi.order_id=? AND bm.media_type IN ('mp3','wav','stems')
         AND EXISTS(SELECT 1 FROM orders WHERE id=? AND status='approved' AND approval_nonce=?)`
    ).bind(id,id,nonce),
    env.DB.prepare(
      `INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json)
       SELECT ?,?, 'order.approved','order',id,? FROM orders WHERE id=? AND status='approved' AND approval_nonce=?`
    ).bind(crypto.randomUUID(),admin.id,JSON.stringify({receipt_number:receiptNumber,licence_number:licenceNumber,payment_verification_status:'VERIFIED'}),id,nonce)
  ];
  for(let index=0;index<items.length;index++){
    const item=items[index];
    const docNumber=licenceNumber+'-'+String(index+1).padStart(2,'0');
    const html=agreementItemHtml(order,item,docNumber,now);
    const checksum=await sha256Hex(html);
    const snapshot={
      order_code:order.order_code,beat_title:item.beat_title,licence_name:item.license_name,
      terms_version:item.terms_version,terms_snapshot:item.terms_snapshot,
      buyer_name:order.buyer_name,buyer_signature_name:order.buyer_signature_name,
      amount_cents:item.unit_price_cents,currency:order.currency||'USD',html_document:html
    };
    statements.push(env.DB.prepare(
      `INSERT INTO generated_licence_documents(
        id,order_id,order_item_id,user_id,document_number,agreement_version,terms_snapshot,
        storage_provider,checksum_sha256,status,payload_json,issued_at
       )
       SELECT ?,oi.order_id,oi.id,o.user_id,?,?,?,'database_html',?,'issued',?,?
         FROM order_items oi JOIN orders o ON o.id=oi.order_id
        WHERE oi.id=? AND o.status='approved' AND o.approval_nonce=?`
    ).bind(crypto.randomUUID(),docNumber,item.terms_version,item.terms_snapshot,checksum,
      JSON.stringify(snapshot),now,item.id,nonce));
    statements.push(env.DB.prepare(
      `INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json)
       SELECT ?,?,'document.licence_issued','order',o.id,? FROM orders o
        WHERE o.id=? AND o.status='approved' AND o.approval_nonce=?`
    ).bind(crypto.randomUUID(),admin.id,JSON.stringify({order_item_id:item.id,document_number:docNumber,checksum}),id,nonce));
  }
  const completionIndex=statements.length;
  statements.push(env.DB.prepare(
    "UPDATE orders SET workflow_status='COMPLETED',updated_at=? WHERE id=? AND status='approved' AND workflow_status='APPROVED' AND payment_verification_status='VERIFIED' AND approval_nonce=? AND document_status='ISSUED'"
  ).bind(now,id,nonce));
  const batch=await env.DB.batch(statements);
  if(Number(batch[0]?.meta?.changes||0)!==1 || Number(batch[completionIndex]?.meta?.changes||0)!==1) {
    return errorJson('This order was already processed or its document issue transaction did not complete.',409);
  }
  let emailSent=false;
  try{
    const mail=paymentApprovedEmail(env,{...order,receipt_number:receiptNumber,licence_number:licenceNumber,first_beat_title:items[0].beat_title});
    const delivery=await sendEmail(env,{to:order.email,...mail});
    emailSent=delivery.sent===true;
  }catch(error){
    console.error('[WEMABEATZ] Approved order email could not be delivered:',{order_id:id,status:error?.status||502});
  }
  return json({success:true,status:'APPROVED',workflow_status:'COMPLETED',receipt_number:receiptNumber,licence_number:licenceNumber,email_sent:emailSent});
}

async function rejectOrder(request,env,admin,id) {
  const body=await readJson(request,10000);
  const reason=String(body.reason||body.rejection_reason||'').trim();
  if(reason.length<5||reason.length>1200)return errorJson('Enter a rejection reason between 5 and 1,200 characters.',400);
  const payment=await env.DB.prepare('SELECT id,status FROM payment_transactions WHERE order_id=? ORDER BY submitted_at DESC LIMIT 1').bind(id).first();
  const nonce=crypto.randomUUID();
  const now=new Date().toISOString();
  const updated=await env.DB.prepare(
    "UPDATE orders SET status='rejected',workflow_status='REJECTED',payment_verification_status='REJECTED',rejection_reason=?,rejected_at=?,approved_by=?,approval_nonce=?,updated_at=? WHERE id=? AND status='pending_approval' AND workflow_status IN ('PAYMENT_SUBMITTED','PAYMENT_VERIFIED','ADMIN_REVIEW') AND payment_verification_status IN ('PENDING','VERIFIED')"
  ).bind(reason,now,admin.id,nonce,now,id).run();
  if(Number(updated.meta?.changes||0)!==1)return errorJson('This order is not awaiting payment review.',409);
  const order=await env.DB.prepare('SELECT o.id,o.order_code,o.user_id,u.email FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=?').bind(id).first();
  const statements=[
    env.DB.prepare("UPDATE payment_transactions SET status='rejected' WHERE order_id=? AND status IN ('submitted','verified')").bind(id),
    env.DB.prepare('INSERT INTO inbox_messages(id,user_id,order_id,message_type,title,body) VALUES(?,?,?,\'order_rejected\',?,?)')
      .bind(crypto.randomUUID(),order.user_id,id,'Payment submission rejected',reason),
    env.DB.prepare('INSERT INTO notifications(id,user_id,title,body,target_path) VALUES(?,?,?,?,?)')
      .bind(crypto.randomUUID(),order.user_id,'Payment needs attention',reason,'/account#inbox'),
    env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,\'order.rejected\',\'order\',?,?)')
      .bind(crypto.randomUUID(),admin.id,id,JSON.stringify({reason})),
    env.DB.prepare('INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)')
      .bind(crypto.randomUUID(),admin.id,'order.rejected','order',id,JSON.stringify({reason}))
  ];
  if(payment){
    statements.push(env.DB.prepare(
      `INSERT INTO payment_verification_records(id,payment_transaction_id,order_id,admin_id,outcome,method,audit_note,evidence_json)
       VALUES(?,?,?,?,'rejected','manual_admin',?, '{}')`
    ).bind(crypto.randomUUID(),payment.id,id,admin.id,reason));
  }
  await env.DB.batch(statements);
  let emailSent=false;
  try{
    const mail=orderRejectedEmail(env,{...order,rejection_reason:reason});
    const delivery=await sendEmail(env,{to:order.email,...mail});
    emailSent=delivery.sent===true;
  }catch(error){
    console.error('[WEMABEATZ] Rejected order email could not be delivered:',{order_id:id,status:error?.status||502});
  }
  return json({success:true,status:'REJECTED',workflow_status:'REJECTED',email_sent:emailSent});
}

export async function onRequest({ request, env }) {
  if (!env.DB) return errorJson('Cloudflare D1 commerce storage is unavailable.', 503);
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  const method = request.method.toUpperCase();
  try {
    if (path === '/api/commerce/payment-instructions' && method === 'GET') {
      await requireD1User(request, env);
      return json({ payment_instructions: await getInstructions(env) });
    }
    if (path === '/api/commerce/orders' && method === 'POST') return await createOrder(request, env);
    if (path === '/api/commerce/orders' && method === 'GET') return await userOrders(env, await requireD1User(request, env));
    const payment = path.match(/^\/api\/commerce\/orders\/([0-9a-f-]{36})\/payment$/i);
    if (payment && method === 'POST') return await submitPayment(request, env, payment[1]);
    if (path === '/api/commerce/admin/orders' && method === 'GET') {
      await requireD1Admin(request,env);
      return await adminOrders(env,new URL(request.url).searchParams.get('q')||'');
    }
    const verify = path.match(/^\/api\/commerce\/admin\/orders\/([0-9a-f-]{36})\/verify-payment$/i);
    if (verify && method === 'POST') return await verifyPayment(request,env,await requireD1Admin(request,env),verify[1]);
    const review = path.match(/^\/api\/commerce\/admin\/orders\/([0-9a-f-]{36})\/review$/i);
    if (review && method === 'POST') return await movePaymentToAdminReview(env,await requireD1Admin(request,env),review[1]);
    const investigate = path.match(/^\/api\/commerce\/admin\/orders\/([0-9a-f-]{36})\/investigate$/i);
    if (investigate && method === 'POST') return await updateOrderInvestigation(request,env,await requireD1Admin(request,env),investigate[1]);
    const refund = path.match(/^\/api\/commerce\/admin\/orders\/([0-9a-f-]{36})\/refund$/i);
    if (refund && method === 'POST') return await refundOrder(request,env,await requireD1Admin(request,env),refund[1]);
    if (path === '/api/commerce/admin/payment-instructions' && method === 'PUT') {
      const admin = await requireD1Admin(request, env);
      const body = await readJson(request, 12000);
      const settings = cleanInstructions(body.payment_instructions || body);
      for (const method of PAYMENT_METHODS) if (!settings[method].instructions) return errorJson('Every payment method needs instructions.', 400);
      await env.DB.prepare('INSERT INTO site_settings(setting_key,value_json,is_public,updated_by,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json,is_public=1,updated_by=excluded.updated_by,updated_at=excluded.updated_at')
        .bind('payment_instructions', JSON.stringify(settings), 1, admin.id, new Date().toISOString()).run();
      await auditD1(env, admin.id, 'payment.instructions_updated', 'site_settings', 'payment_instructions');
      return json({ success: true, payment_instructions: settings });
    }
    const approve = path.match(/^\/api\/commerce\/admin\/orders\/([0-9a-f-]{36})\/approve$/i);
    if (approve && method === 'POST') return await approveOrder(env, await requireD1Admin(request, env), approve[1]);
    const reject = path.match(/^\/api\/commerce\/admin\/orders\/([0-9a-f-]{36})\/reject$/i);
    if (reject && method === 'POST') return await rejectOrder(request, env, await requireD1Admin(request, env), reject[1]);
    return errorJson('Commerce endpoint not found.', 404);
  } catch (error) {
    const status = Number(error?.status) || 500;
    console.error('[WEMABEATZ] D1 commerce request failed:', { path, status });
    return errorJson(status >= 500 ? 'The secure order service is temporarily unavailable.' : error.message, status);
  }
}
